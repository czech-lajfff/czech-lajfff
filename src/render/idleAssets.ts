// Načítání souborů GLTF a textur přes `fetchIdleBytes`: hlídá nečinnost spojení, ne celkovou dobu přenosu.
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { fetchIdleBytes } from '../data/idleFetch';

export const ULTRA_ASSET_IDLE_MS = 15_000;

export async function loadIdleGltf(url: string, resourcePath: string, label: string, idleMs = ULTRA_ASSET_IDLE_MS): Promise<GLTF> {
  const loader = new GLTFLoader();
  // Jednotkové testy nahrazují `GLTFLoader.prototype.loadAsync`, aby četly soubory z disku.
  if (loader.loadAsync !== THREE.Loader.prototype.loadAsync) return loader.loadAsync(url);
  const res = await fetchIdleBytes(url, { idleMs, label });
  if (!res.ok || !res.bytes) throw new Error(`${label}: HTTP ${res.status}`);
  return loader.parseAsync(res.bytes, resourcePath);
}

export async function loadIdleTexture(url: string, label: string, idleMs = ULTRA_ASSET_IDLE_MS): Promise<THREE.Texture> {
  const loader = new THREE.TextureLoader();
  // Jednotkové testy nahrazují `TextureLoader.prototype.loadAsync`, aby nevytvářely WebGL/DOM obrázky.
  if (loader.loadAsync !== THREE.Loader.prototype.loadAsync) return loader.loadAsync(url);
  const res = await fetchIdleBytes(url, { idleMs, label });
  if (!res.ok || !res.bytes) throw new Error(`${label}: HTTP ${res.status}`);
  const blobUrl = URL.createObjectURL(new Blob([res.bytes], { type: 'image/webp' }));
  try {
    return await loader.loadAsync(blobUrl);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}
