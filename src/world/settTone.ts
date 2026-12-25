import * as THREE from 'three';
import { mulberry32 } from '../core/util';

// Jedna hodnota na kámen, menší podíl odstínu společný sousedním kamenům.
// Filtr po směru pohledu průměruje řady, napříč mostem zůstávají rozlišitelné.
let tones: THREE.DataTexture | undefined;
export function settToneTexture(): THREE.DataTexture {
  if (tones) return tones;
  const size = 64, random = mulberry32(2031);
  const patches = Float32Array.from({ length: 16 * 16 }, () => random() - 0.5);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const patch = patches[Math.floor(i / (size * 4)) * 16 + Math.floor(i % size / 4)];
    const light = 128 + 168 * (random() - 0.5) + 46 * patch;
    const warm = 34 * (random() - 0.5);
    data.set([light + warm, light, light - warm, 255], i * 4);
  }
  tones = new THREE.DataTexture(data, size, size);
  tones.wrapS = tones.wrapT = THREE.RepeatWrapping;
  tones.magFilter = THREE.LinearFilter;
  tones.minFilter = THREE.LinearMipmapLinearFilter;
  tones.generateMipmaps = true;
  tones.anisotropy = 4;
  tones.needsUpdate = true;
  return tones;
}

export const settToneGlsl = `
uniform sampler2D uSettTone;
vec3 settTone(vec2 stones) {
  return texture2D(uSettTone, stones / 64.0).rgb - 0.5;
}`;
