// Po delším vypnutí Ultra uvolní povrchy, stromy a ulice textury z karty; další zapnutí je složí nebo nahraje znovu.
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { ultraMode } from '../../src/render/ultraMode';

vi.mock('../../src/world/ultra/surfaceArrays', () => ({
  loadSurfaceStack: async () => new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1),
}));

afterEach(() => ultraMode.set(false));

it('společné pole země se uvolní až když neběží zem ani nábřeží, další načtení složí nové', async () => {
  const { groundStack, releaseGroundStack } = await import('../../src/world/ultra/ultraGround');
  const first = await groundStack();
  let gone = false;
  first.addEventListener('dispose', () => { gone = true; });
  ultraMode.set(true);
  releaseGroundStack();
  expect(gone).toBe(false);
  ultraMode.set(false);
  releaseGroundStack();
  await Promise.resolve();
  expect(gone).toBe(true);
  const again = await groundStack();
  expect(again).not.toBe(first);
});

it('textury ulice zůstanou v paměti a po uvolnění se jen znovu nahrají, nic se nestahuje', async () => {
  const loaded: THREE.Texture[] = [];
  vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockImplementation(async () => {
    const t = new THREE.Texture<HTMLImageElement>();
    loaded.push(t);
    return t;
  });
  const { ultraTexture, releaseUltraTextures } = await import('../../src/city/ultra/ultraTextures');
  const a = await ultraTexture('prkna', true, true);
  let gone = 0;
  a.addEventListener('dispose', () => { gone++; });
  ultraMode.set(true);
  releaseUltraTextures();
  expect(gone).toBe(0);
  ultraMode.set(false);
  releaseUltraTextures();
  await Promise.resolve();
  expect(gone).toBe(1);
  const b = await ultraTexture('prkna', true, true);
  expect(b).toBe(a);
  expect(loaded).toHaveLength(1);
  vi.restoreAllMocks();
});
