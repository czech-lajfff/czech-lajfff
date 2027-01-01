import { afterEach, describe, expect, it } from 'vitest';
import { Euler, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { HEAD_RAYS, HEAD_REACH, Headlights, headlightAt, headlightsOnly, headUniforms, railHead, setHeadlightShaders } from '../../src/vehicles/headlights';
import { applyLampLight, type LampMode } from '../../src/world/lampLight';
import { bind, logical, physical, readBindings } from '../../src/settings/bindings';

const far = () => HEAD_REACH, car = { x: 10, y: 1, z: 20, h: 0, length: 4.6, half: 0.65, headY: 0.65, slope: 0 };
afterEach(() => new Headlights().update(null, 0, false, 0, far));

describe('světlomety Ultra', () => {
  it('mimo Ultra se kód světlometů nepřeloží, přepnutí úrovně přeloží jen přihlášené materiály', () => {
    const [open, close] = headlightsOnly('|').split('|').map((x) => x.trim());
    const low = (src: string) => src.split(open).map((part, i) => (i ? part.slice(part.indexOf(close) + close.length) : part)).join('');
    for (const mode of ['ground', 'deck', 'wall', 'object'] as LampMode[]) {
      const m = new MeshStandardMaterial(), other = new MeshStandardMaterial();
      applyLampLight(m, mode);
      const sh = { uniforms: {}, vertexShader: '#include <common>\n#include <project_vertex>', fragmentShader: '#include <common>\n#include <emissivemap_fragment>' };
      m.onBeforeCompile(sh as never, null as never);
      expect(sh.vertexShader + sh.fragmentShader).toMatch(/headAt/);
      expect(low(sh.vertexShader) + low(sh.fragmentShader)).not.toMatch(/head(At|Beam)|[uv]Head/);
      expect(m.defines).not.toHaveProperty('HEADLIGHTS');
      const v = m.version, o = other.version;
      setHeadlightShaders(true);
      expect(m.defines).toHaveProperty('HEADLIGHTS'); expect(m.version).toBe(v + 1); expect(other.version).toBe(o);
      setHeadlightShaders(false);
      expect(m.defines).not.toHaveProperty('HEADLIGHTS'); expect(m.defines).toHaveProperty('STANDARD');
    }
  });
  it('potkávací světla osvětlí vozovku k 55 m, pak přijde hrana; vpravo svítí dál', () => {
    const road = (s: number, side = 0, high = 0) => headlightAt(s, side, -0.65, true, high);
    expect(road(10)).toBeGreaterThan(road(30)); expect(road(30)).toBeGreaterThan(road(55));
    for (const s of [10, 25]) expect(road(s)).toBeGreaterThan(0.8);
    expect(road(50)).toBeGreaterThan(0.35); expect(road(55)).toBeGreaterThan(0.25); expect(road(80)).toBeLessThan(road(55) / 4);
    expect(road(80, 6)).toBeGreaterThan(road(80, -6) * 3);
    expect(road(80, 0, 1)).toBeGreaterThan(road(80) * 4);
    // dálková: vozovka od 50 m, značka i průčelí ve výšce 4 m jsou na první pohled světlejší
    const sign = (high: number) => headlightAt(50, 3, 1.6, false, high), front = (high: number) => headlightAt(80, 7, 4, false, high);
    expect(road(50, 0, 1)).toBeGreaterThan(road(50) * 4); expect(road(10, 0, 1)).toBeLessThan(2); expect(sign(1)).toBeGreaterThan(1.5); expect(sign(0)).toBeLessThan(0.1);
    expect(front(1)).toBeGreaterThan(0.8); for (const s of [3, 5]) expect(headlightAt(s, 0, -0.1, false, 1)).toBeLessThan(0.71); expect(front(0)).toBeLessThan(0.05);
  });
  it('kolmá plocha: měřítko ve 25 a 50 m, zeď zblízka se nepřepálí, nad hranou jen slabé světlo', () => {
    const at = (s: number) => headlightAt(s, 0, -0.012 * s - 0.1, false);
    expect(at(25)).toBeGreaterThan(0.9); expect(at(25)).toBeLessThan(1.6);
    expect(at(50) / at(25)).toBeGreaterThan(0.2); expect(at(50) / at(25)).toBeLessThan(0.6);
    for (const s of [3, 5]) { expect(at(s)).toBeGreaterThan(0.4); expect(at(s)).toBeLessThan(0.71); }
    const sign = headlightAt(30, 3, 1.6, false);
    expect(sign).toBeGreaterThan(0.02); expect(sign).toBeLessThan(at(25) / 4);
  });
  it('zhasnuté nemá sílu a dálková, po rozsvícení zná všechny zdi a drží je v dosahu', () => {
    const L = new Headlights(), P = headUniforms.uHeadPos.value; let rays = 0;
    const ray = (x0: number, z0: number, x1: number, z1: number) => { rays++; expect(z1).toBeGreaterThan(z0); return x1 < x0 - 1 ? 8 : HEAD_REACH; };
    L.update(car, 1, true, 0.016, ray);
    expect(rays).toBe(HEAD_RAYS); expect(P.toArray()).toEqual([10, 1.65, 22.3, 1]); expect(headUniforms.uHeadDir.value.w).toBe(1);
    // vpravo při jízdě na jih je západ (−x): paprsky s vyšším pořadím narazí na zeď
    expect(headUniforms.uHeadRay.value[2].w).toBeCloseTo(8.7); expect(headUniforms.uHeadRay.value[0].x).toBeCloseTo(HEAD_REACH + 0.7);
    L.update(car, 1, false, 0.016, ray); expect(rays).toBe(HEAD_RAYS + 3);
    L.update(null, 1, true, 0.016, ray); expect(P.w).toBe(0); expect(headUniforms.uHeadDir.value.w).toBe(0);
  });
  it('dálková jdou přemapovat a starší nastavení s obsazeným U zůstane', () => {
    expect(readBindings(bind({}, 'KeyU', 'KeyT'))).toEqual({ KeyU: 'KeyT', KeyT: 'KeyU' });
    const b = readBindings({ KeyE: 'KeyU' });
    expect(logical(b, 'KeyU')).toBe('KeyE'); expect(logical(b, physical(b, 'KeyU'))).toBe('KeyU');
  });

  it('tramvaj svítí od čela předního článku po trati i do stoupání', () => {
    const m = new Matrix4().compose(new Vector3(5, 2, -3), new Quaternion().setFromEuler(new Euler(-0.05, 1.2, 0, 'YXZ')), new Vector3(1, 1, 1));
    const v = railHead(m, 4);
    expect([v.x, v.y, v.z, v.length]).toEqual([5, 2, -3, 8]);
    expect(v.h).toBeCloseTo(1.2, 6); expect(v.slope).toBeCloseTo(Math.tan(0.05), 6);
  });
});
