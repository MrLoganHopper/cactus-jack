// Load an image from public/ if it exists; null until (or unless) it does. Missing files are
// expected (art not delivered yet), so this never warns.
import { useEffect, useState } from 'react';
import * as THREE from 'three';

export function useOptionalTexture(url: string | undefined) {
  const [tex, setTex] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    setTex(null);
    if (!url) return;
    let alive = true;
    let loaded: THREE.Texture | null = null;
    new THREE.TextureLoader().load(
      url,
      (t) => {
        if (!alive) return t.dispose();
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        loaded = t;
        setTex(t);
      },
      undefined,
      () => alive && setTex(null),
    );
    return () => {
      alive = false;
      loaded?.dispose();
    };
  }, [url]);
  return tex;
}

/** Aspect (height / width) of a loaded texture's image. */
export function textureAspect(t: THREE.Texture) {
  const img = t.image as { width: number; height: number } | undefined;
  return img && img.width ? img.height / img.width : 1;
}
