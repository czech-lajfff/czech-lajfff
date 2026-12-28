import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { leanShadowMaps } from '../../src/world/leanShadow';

const renderer = (over: Partial<THREE.WebGLRenderer['shadowMap']> = {}) => ({
  shadowMap: { enabled: true, type: THREE.PCFShadowMap, autoUpdate: true, needsUpdate: false, ...over },
  capabilities: { maxTextureSize: 4096 },
  state: { buffers: { depth: { getReversed: () => false } } },
}) as unknown as THREE.WebGLRenderer;
const sun = (size = 1024) => { const l = new THREE.DirectionalLight(); l.shadow.mapSize.set(size, size); return l; };

describe('úsporné stínové mapy', () => {
  it('založí mapu s jednobajtovou barvou a stejnou hloubkou jako three.js', () => {
    const light = sun(2048);
    leanShadowMaps(renderer(), [light]);
    const map = light.shadow.map!;
    expect(map.texture.format).toBe(THREE.RedFormat);
    expect([map.width, map.height]).toEqual([2048, 2048]);
    expect(map.depthTexture).toMatchObject({ type: THREE.UnsignedIntType, compareFunction: THREE.LessEqualCompare, magFilter: THREE.LinearFilter });
    leanShadowMaps(renderer(), [light]);
    expect(light.shadow.map).toBe(map);
  });

  it('nic nezaloží, když by mapu teď nekreslil ani three.js', () => {
    const still = sun();
    still.shadow.autoUpdate = false;
    leanShadowMaps(renderer({ enabled: false }), [sun()]);
    const lights = [still, sun(8192), new THREE.PointLight()];
    leanShadowMaps(renderer(), lights);
    expect(lights.map((l) => l.shadow!.map)).toEqual([null, null, null]);
  });
});
