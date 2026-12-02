// Studio DOM panel: diagnostics readout, preset import/export, draft persistence, local
// GLB preview uploads and warnings. Never part of the canvas (not in captures).
import { useEffect, useRef, useState } from 'react';
import { BUILTIN_PRESETS } from '../config/presets';
import { ASSET_IDS, type AssetId } from '../config/types';
import { DEFAULT_CONFIG } from '../config/defaults';
import { cloneConfig, mergeConfig, parsePresetJson, serializeConfig } from '../config/validate';
import { diagnostics } from '../rendering/RenderDriver';
import { runtime } from '../simulation/runtime';
import { useStore } from '../state/store';
import { useGpu } from '../rendering/gpuSafety';

const DRAFT_KEY = 'inevitable:studio-draft:v1';

const panel: React.CSSProperties = {
  position: 'fixed',
  left: 12,
  bottom: 12,
  width: 360,
  maxHeight: '70vh',
  overflow: 'auto',
  background: 'rgba(12,14,16,0.88)',
  border: '1px solid #2a2f33',
  borderRadius: 6,
  padding: 10,
  fontSize: 11,
  lineHeight: 1.45,
  color: '#cfd3cc',
  zIndex: 20,
};
const btn: React.CSSProperties = { background: '#1d2226', color: '#d8dcd4', border: '1px solid #3a4046', borderRadius: 3, padding: '3px 7px', margin: '2px 4px 2px 0', cursor: 'pointer', fontSize: 11, fontFamily: 'inherit' };

function applyResult(text: string, label: string, setMsg: (m: string) => void) {
  const r = parsePresetJson(text);
  if (!r.ok || !r.config) {
    setMsg(`✗ ${label} rejected:\n${r.errors.join('\n')}`);
    return false;
  }
  useStore.getState().replaceConfig(r.config);
  setMsg(`✓ ${label} applied${r.warnings.length ? ` with ${r.warnings.length} warning(s):\n${r.warnings.join('\n')}` : ''}\nRestart to apply route/geometry changes.`);
  return true;
}

function Diagnostics() {
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const id = setInterval(() => {
      const c = runtime.controller;
      const s = useStore.getState();
      const node = c.currentNode();
      const d = diagnostics;
      const g = useGpu.getState();
      if (!ref.current) return;
      ref.current.textContent = [
        `fps ${d.fps.toFixed(0).padStart(3)}  frame ${d.frameMs.toFixed(1)} ms  steps ${d.steps}`,
        `gpu ${g.weak ? 'integrated' : 'full'}  safety ${g.level}  render scale ${g.scale.toFixed(2)}`,
        `draw calls ${d.calls}  tris ${(d.triangles / 1000).toFixed(1)}k  geo ${d.geometries}  tex ${d.textures}`,
        `segments ${s.activeNodes.length}  lamps ${d.lamps}  world ${s.worldMode}`,
        `phase ${c.phase}${s.paused ? ' (paused)' : ''}  ending ${c.endingStage}`,
        `node ${c.nodeIndex} ${node?.module ?? '-'}${node?.exit ? '→' + node.exit : ''}  d ${c.distance.toFixed(1)} / ${c.nodeLength(node).toFixed(0)} m`,
        `speed ${c.state.speed.toFixed(1)} m/s  lateral ${c.state.lateral.toFixed(2)} m  wheel ${c.state.wheel.toFixed(2)}`,
        `latch ${c.latch ?? '-'}  choices [${c.source.choices.join(', ')}]  seed ${s.config.route.seed}`,
      ].join('\n');
    }, 250);
    return () => clearInterval(id);
  }, []);
  return <pre ref={ref} style={{ margin: 0, whiteSpace: 'pre', color: '#9fb4a8' }} />;
}

export function StudioOverlay() {
  const warnings = useStore((s) => s.warnings);
  const needsRegen = useStore((s) => s.needsRegen);
  const config = useStore((s) => s.config);
  const [msg, setMsg] = useState('');
  const [paste, setPaste] = useState('');
  const [open, setOpen] = useState(true);
  const [assetId, setAssetId] = useState<AssetId>('concreteCube');
  const fileRef = useRef<HTMLInputElement>(null);
  const glbRef = useRef<HTMLInputElement>(null);

  // Restore a validated draft once, then autosave serializable config (debounced).
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) applyResult(raw, 'Saved draft', setMsg);
    } catch {
      /* storage unavailable */
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_KEY, serializeConfig(config));
      } catch {
        /* ignore */
      }
    }, 600);
    return () => clearTimeout(t);
  }, [config]);

  const exportJson = () => {
    const blob = new Blob([serializeConfig(useStore.getState().config)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${useStore.getState().config.name || 'preset'}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  if (!open)
    return (
      <button style={{ ...btn, position: 'fixed', left: 12, bottom: 12, zIndex: 20 }} onClick={() => setOpen(true)}>
        studio ▸
      </button>
    );

  return (
    <div style={panel} onKeyDown={(e) => e.stopPropagation()}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
        <b style={{ letterSpacing: 2 }}>INEVITABLE · STUDIO</b>
        <button style={btn} onClick={() => setOpen(false)}>
          hide
        </button>
      </div>
      <Diagnostics />
      {needsRegen && (
        <div style={{ color: '#e0b060', margin: '6px 0' }}>
          Route/geometry settings changed. <button style={btn} onClick={() => runtime.restart(true)}>Regenerate now</button>
        </div>
      )}
      <hr style={{ borderColor: '#2a2f33' }} />
      <div>
        <b>Presets</b> <span style={{ opacity: 0.6 }}>name:</span>{' '}
        <input
          value={config.name}
          onChange={(e) => useStore.getState().setConfigPath('name', e.target.value)}
          style={{ width: 120, background: '#111', color: '#ddd', border: '1px solid #333', fontSize: 11 }}
        />
      </div>
      <div>
        {Object.keys(BUILTIN_PRESETS).map((k) => (
          <button key={k} style={btn} onClick={() => applyResult(JSON.stringify(BUILTIN_PRESETS[k]), `Preset "${k}"`, setMsg)}>
            {k}
          </button>
        ))}
      </div>
      <div>
        <button style={btn} onClick={exportJson}>
          Export JSON
        </button>
        <button
          style={btn}
          onClick={() => navigator.clipboard.writeText(serializeConfig(useStore.getState().config)).then(() => setMsg('✓ Copied preset JSON'), () => setMsg('✗ Clipboard unavailable'))}
        >
          Copy
        </button>
        <button style={btn} onClick={() => fileRef.current?.click()}>
          Import file…
        </button>
        <button
          style={btn}
          onClick={() => {
            useStore.getState().replaceConfig(mergeConfig(cloneConfig(DEFAULT_CONFIG)).config!);
            setMsg('✓ Reset all settings to defaults');
          }}
        >
          Reset all
        </button>
        <button
          style={btn}
          onClick={() => {
            localStorage.removeItem(DRAFT_KEY);
            setMsg('✓ Draft cleared (current settings stay until reload)');
          }}
        >
          Clear draft
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          style={{ display: 'none' }}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) applyResult(await f.text(), f.name, setMsg);
            e.target.value = '';
          }}
        />
      </div>
      <textarea
        placeholder="Paste preset JSON here"
        value={paste}
        onChange={(e) => setPaste(e.target.value)}
        style={{ width: '100%', height: 50, background: '#0d0f10', color: '#ccc', border: '1px solid #333', fontSize: 10, marginTop: 4 }}
      />
      <button style={btn} onClick={() => paste && applyResult(paste, 'Pasted JSON', setMsg)}>
        Apply pasted
      </button>
      <hr style={{ borderColor: '#2a2f33' }} />
      <div>
        <b>Local GLB preview</b> <span style={{ opacity: 0.6 }}>(session only, not exported)</span>
      </div>
      <select value={assetId} onChange={(e) => setAssetId(e.target.value as AssetId)} style={{ background: '#111', color: '#ddd', fontSize: 11 }}>
        {ASSET_IDS.map((id) => (
          <option key={id}>{id}</option>
        ))}
      </select>{' '}
      <button style={btn} onClick={() => glbRef.current?.click()}>
        Load .glb…
      </button>
      <button
        style={btn}
        onClick={() => {
          const urls = { ...useStore.getState().sessionAssetUrls };
          if (urls[assetId]) URL.revokeObjectURL(urls[assetId]);
          delete urls[assetId];
          useStore.setState({ sessionAssetUrls: urls });
        }}
      >
        Clear
      </button>
      <input
        ref={glbRef}
        type="file"
        accept=".glb,.gltf,model/gltf-binary"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            const url = URL.createObjectURL(f);
            useStore.setState((s) => ({ sessionAssetUrls: { ...s.sessionAssetUrls, [assetId]: url } }));
            setMsg(`✓ ${f.name} → ${assetId} (session only; put the file in public/models and set assets.${assetId}.url to keep it)`);
          }
          e.target.value = '';
        }}
      />
      {msg && <pre style={{ whiteSpace: 'pre-wrap', color: msg.startsWith('✗') ? '#e07070' : '#9fc79f', margin: '6px 0' }}>{msg}</pre>}
      {warnings.length > 0 && (
        <>
          <hr style={{ borderColor: '#2a2f33' }} />
          <b style={{ color: '#e0b060' }}>Warnings</b>{' '}
          <button style={btn} onClick={() => useStore.getState().clearWarnings()}>
            clear
          </button>
          <pre style={{ whiteSpace: 'pre-wrap', color: '#e0b060', margin: 0 }}>{warnings.join('\n')}</pre>
        </>
      )}
    </div>
  );
}
