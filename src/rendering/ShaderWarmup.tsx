// Compile every world material's shaders in the background shortly after the drive starts, so
// nothing has to compile synchronously later (a big shader compiling at the ending can freeze
// the page long enough for the browser to reset the GPU). Uses compileAsync, which compiles in
// parallel without blocking where the browser supports it. Covers plain and instanced meshes,
// with and without received shadows, which is how the world draws them.
import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import * as THREE from 'three';
import { useStore } from '../state/store';
import { getMaterials } from './materials';

let done = false;

export function ShaderWarmup() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const started = useStore((s) => s.started);
  useEffect(() => {
    if (!started || done) return;
    const id = window.setTimeout(() => {
      done = true;
      const geo = new THREE.BoxGeometry();
      const group = new THREE.Group();
      for (const m of Object.values(getMaterials())) {
        for (const receive of [true, false]) {
          const a = new THREE.Mesh(geo, m);
          a.receiveShadow = receive;
          const b = new THREE.InstancedMesh(geo, m, 1);
          b.receiveShadow = receive;
          group.add(a, b);
        }
      }
      // Programs depend on the render target bound at compile time (the composer draws into one:
      // linear output, no tone mapping), so compile with one bound when post-processing is on.
      const post = useStore.getState().config.post.enabled;
      const rt = post ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }) : null;
      const prev = gl.getRenderTarget();
      if (rt) gl.setRenderTarget(rt);
      const job = gl.compileAsync(group, camera, scene);
      gl.setRenderTarget(prev);
      job
        .catch(() => {})
        .finally(() => {
          group.traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose());
          geo.dispose();
          rt?.dispose();
        });
    }, 2500);
    return () => window.clearTimeout(id);
  }, [started, gl, scene, camera]);
  return null;
}
