import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LampMap } from '../../src/world/lampLight';

// Jako v three r180: setRenderTarget sám inicializuje neznámý cíl, render
// znovu čte generateMipmaps po vykreslení. Obnova kontextu zahodí properties.
function fixture() {
  const map = new LampMap();
  const allocated = new Set<THREE.WebGLRenderTarget>();
  const calls: string[] = [];
  let target: THREE.WebGLRenderTarget | null = null;
  const renderer = {
    properties: allocated,
    autoClear: false,
    getRenderTarget: () => target,
    getClearAlpha: () => 1,
    getClearColor: () => {},
    setClearColor: () => {},
    initRenderTarget(rt: THREE.WebGLRenderTarget) {
      expect(rt.texture.generateMipmaps).toBe(false);
      allocated.add(rt);
      calls.push('alokace ' + rt.texture.name);
    },
    setRenderTarget(rt: THREE.WebGLRenderTarget | null) {
      if (rt && !allocated.has(rt)) this.initRenderTarget(rt);
      target = rt;
    },
    render() {
      expect(this.autoClear).toBe(true);
      expect(target).toMatchObject({
        width: 1024, height: 1024, depthBuffer: false,
        texture: {
          generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
          type: THREE.HalfFloatType, format: THREE.RGBAFormat,
        },
      });
      calls.push('kresba ' + target!.texture.name);
    },
  };
  const update = () => map.update(renderer as unknown as THREE.WebGLRenderer, { x: 0, z: 0 }, () => [], () => []);
  return { map, renderer, calls, update };
}

describe('mipmapy světla ulic', () => {
  it('připraví vždy jen jednu mapu a při zneplatnění ji nealokuje znovu', () => {
    const { map, renderer, calls, update } = fixture();
    for (let i = 0; i < 2; i++) {
      expect(update()).toBe(true);
      expect(calls.splice(0)).toEqual([`alokace lamp-map-${i}`, `kresba lamp-map-${i}`]);
    }
    expect(update()).toBe(false);
    map.invalidate(1);
    expect(update()).toBe(true);
    expect(update()).toBe(false);
    expect(calls).toEqual(['kresba lamp-map-1']);
    expect(renderer.getRenderTarget()).toBeNull();
    expect(renderer.autoClear).toBe(false);
  });

  it('po obnově kontextu připraví oba cíle i bez pohybu kamery', () => {
    const { renderer, calls, update } = fixture();
    update();
    update();
    renderer.properties.clear();
    calls.length = 0;
    update();
    update();
    expect(calls).toEqual(['alokace lamp-map-0', 'kresba lamp-map-0', 'alokace lamp-map-1', 'kresba lamp-map-1']);
    expect(update()).toBe(false);
  });

  it('po výjimce nezůstane vypnuté generování ani zdánlivě hotová mapa', () => {
    const { map, renderer, update } = fixture();
    const init = renderer.initRenderTarget;
    renderer.initRenderTarget = () => { throw new Error('alokace'); };
    expect(update).toThrow('alokace');
    expect(map.uniforms.uLampNear.value?.generateMipmaps).toBe(true);
    renderer.initRenderTarget = init;
    const render = renderer.render;
    renderer.render = () => { throw new Error('kresba'); };
    expect(update).toThrow('kresba');
    expect(renderer.getRenderTarget()).toBeNull();
    expect(renderer.autoClear).toBe(false);
    renderer.render = render;
    expect(update()).toBe(true);
    expect(update()).toBe(true);
    expect(update()).toBe(false);
  });
});
