import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { bridgeLampUniforms, FAR_REDRAW_MS, LampMap, type LightSource, RAYS } from '../../src/world/lampLight';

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
      const size = target?.texture.name.startsWith('bridge-') ? 512 : 1024;
      expect(target).toMatchObject({
        width: size, height: size, depthBuffer: false,
        texture: {
          generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
          type: THREE.HalfFloatType, format: THREE.RGBAFormat,
        },
      });
      calls.push('kresba ' + target!.texture.name);
    },
  };
  const update = (now?: number, x = 0) => map.update(renderer as unknown as THREE.WebGLRenderer, { x, z: 0 }, () => [], () => [], now);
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
    expect(update(performance.now() + FAR_REDRAW_MS)).toBe(true);
    expect(update()).toBe(false);
    expect(calls).toEqual(['kresba lamp-map-1']);
    expect(renderer.getRenderTarget()).toBeNull();
    expect(renderer.autoClear).toBe(false);
  });

  it('vzdálenou mapu po změně světel nepřekresluje častěji než jednou za sekundu, po posunu kamery hned', () => {
    const { map, calls, update } = fixture();
    update(0);
    update(0);
    calls.length = 0;
    map.invalidate();
    expect(update(100)).toBe(true);
    expect(update(200)).toBe(false);
    expect(calls.splice(0)).toEqual(['kresba lamp-map-0']);
    expect(update(FAR_REDRAW_MS)).toBe(true);
    expect(calls.splice(0)).toEqual(['kresba lamp-map-1']);
    expect(update(FAR_REDRAW_MS + 1, 1000)).toBe(true);
    expect(update(FAR_REDRAW_MS + 2, 1000)).toBe(true);
    expect(calls).toEqual(['kresba lamp-map-0', 'kresba lamp-map-1']);
  });

  it('uvolnění zahodí i buffery vějířů a výloh, jen dokud mapy existují', () => {
    const { map, renderer, update } = fixture();
    update();
    update();
    const freed = vi.spyOn(THREE.InstancedBufferGeometry.prototype, 'dispose');
    map.release(renderer as unknown as THREE.WebGLRenderer);
    expect(freed).toHaveBeenCalledTimes(4);
    renderer.properties.clear();
    map.release(renderer as unknown as THREE.WebGLRenderer);
    expect(freed).toHaveBeenCalledTimes(4);
    freed.mockRestore();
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

it('oddělí dvě lampy nad sebou, sdílí světlo nájezdu a po odjezdu nezůstane stará mapa', () => {
  const { renderer, map, calls } = fixture();
  const lamp = (x: number, layer?: LightSource['layer']): LightSource =>
    ({ x, z: 0, h: 5, power: 1, color: [1, 1, 1], fan: new Float32Array(RAYS).fill(10), layer });
  const lights = [lamp(1), lamp(2, 'bridge'), lamp(3, 'both')];
  const draw = (x: number) => map.update(renderer as unknown as THREE.WebGLRenderer, { x, z: 0 }, () => lights, () => []);
  draw(0);
  const { fans, upper } = map['levels'][0];
  const positions = (g: THREE.InstancedBufferGeometry) =>
    Array.from({ length: g.instanceCount }, (_, i) => g.attributes.iLamp.getX(i));
  expect(positions(fans.geometry)).toEqual([1, 3]);
  expect(positions(upper.geometry)).toEqual([2, 3]);
  expect(bridgeLampUniforms.uLampNear.value?.name).toBe('bridge-lamp-map-0');
  expect(calls).toContain('kresba bridge-lamp-map-0');
  lights.length = 1;
  draw(600);
  expect(bridgeLampUniforms.uLampNear.value).toBeNull();
  lights.push(lamp(4, 'bridge'));
  draw(0);
  map.release(renderer as unknown as THREE.WebGLRenderer);
  expect(bridgeLampUniforms.uLampNear.value).toBeNull();
});
