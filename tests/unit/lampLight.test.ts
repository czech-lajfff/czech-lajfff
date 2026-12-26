import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { applyLampLight, RAYS, lampFalloff, lampFan, lampFragmentGlsl, lampReach, validLight } from '../../src/world/lampLight';
import { ARCADE_CEILING, arcadeCeilingGLSL, PASSAGE_FIXTURE, PASSAGE_PLASTER } from '../../src/world/passageShape';
import { gasLit } from '../../src/city/lampLayout';
import { toLocal } from '../../src/geo/proj';

describe('světlo lampy na zemi', () => {
  it('slábne od paty k nule na konci dosahu, vyšší svítidlo svítí dál', () => {
    for (const h of [4.35, 7.9]) {
      const r = lampReach(h);
      expect(lampFalloff(0, h)).toBeCloseTo(1);
      for (let d = 0; d < r; d += 0.5) expect(lampFalloff(d + 0.5, h)).toBeLessThan(lampFalloff(d, h) + 1e-9);
      expect(lampFalloff(r, h)).toBe(0);
    }
    expect(lampReach(7.9)).toBeGreaterThan(lampReach(4.35));
    // rozteč kandelábrů 22 m a stožárů 32–34 m: uprostřed mezi dvěma lampami zem není černá
    expect(2 * lampFalloff(11, 4.35)).toBeGreaterThan(0.1);
    expect(2 * lampFalloff(17, 7.9)).toBeGreaterThan(0.1);
  });

  it('vějíř končí kousek za nejbližší zdí, jinde na dosahu', () => {
    // zeď v ose x = 5: paprsky na východ končí u ní, na západ ne
    const h = 5, r = lampReach(h);
    const fan = lampFan(0, 0, h, (ex, ez) => (ex > 5 ? Math.hypot(ex, ez) * (5 / ex) : Infinity));
    expect(fan).toHaveLength(RAYS);
    const at = (a: number) => fan[Math.round((a / (Math.PI * 2)) * RAYS) % RAYS];
    expect(at(Math.PI / 2)).toBeGreaterThanOrEqual(5);
    expect(at(Math.PI / 2)).toBeLessThan(7);
    expect(at(Math.PI * 1.5)).toBeCloseTo(r);
    expect(Math.max(...fan)).toBeLessThanOrEqual(r + 1e-4);
  });

  it('strop podloubí dostane jen odraz od dlažby: značka projde podmínkou stropu, ostatní plochy bez oken ne', () => {
    const lit = ([x, y, z]: readonly number[]): boolean => new Function('vFac', 'abs', `return ${arcadeCeilingGLSL}`)({ x, y, z }, Math.abs) as boolean;
    expect(lit(ARCADE_CEILING)).toBe(true);
    for (const other of [[0, -1, 0], [...PASSAGE_PLASTER, 0], [...PASSAGE_FIXTURE, 0], [0, 1.05, 0], [0, -1.05, 1]]) expect(lit(other)).toBe(false);
    // Ultra pozná holý strop podle y = −1 s tolerancí 0,1
    expect(Math.abs(ARCADE_CEILING[1] + 1)).toBeLessThan(0.1);
  });

  it('neplatné číslo mapu nezkazí: paprsek dostane plný dosah, světlo se vynechá a čtení mapy hodnotu ořízne', () => {
    const r = lampReach(5);
    expect([...lampFan(0, 0, 5, () => NaN)]).toEqual(Array(RAYS).fill(Math.fround(r)));
    const light = { x: 1, z: 2, h: 5, power: 1, color: [1, 0.7, 0.4] as const, fan: null };
    expect(validLight(light)).toBe(true);
    for (const bad of [{ x: NaN }, { power: Infinity }, { h: 0 }, { color: [1, NaN, 0] as const }]) expect(validLight({ ...light, ...bad })).toBe(false);
    expect(lampFragmentGlsl()).toContain('t = min(max(t, 0.0), 64.0);');
  });
});

describe('plynové lampy', () => {
  const gas = (lat: number, lon: number) => { const [x, z] = toLocal(lat, lon); return gasLit(x, z); };
  it('svítí na Karlově mostě, v Mostecké a v dolní Nerudově, ne v horní Nerudově a na Vinohradech', () => {
    for (const [lat, lon] of [[50.08655, 14.4112], [50.0873, 14.4062], [50.0886, 14.401], [50.0893, 14.3965]]) expect(gas(lat, lon)).toBe(true);
    for (const [lat, lon] of [[50.0886, 14.3975], [50.0875, 14.4213], [50.0782, 14.439]]) expect(gas(lat, lon)).toBe(false);
  });

  it('stlačí jen příspěvek lamp na zdi, dlažba ani mostovka útlum nedostanou', () => {
    const shader = (mode: 'wall' | 'deck' | 'ground') => {
      const mat = new THREE.MeshStandardMaterial();
      applyLampLight(mat, mode);
      const sh = { uniforms: {}, vertexShader: '#include <common>\n#include <project_vertex>', fragmentShader: '#include <common>\n#include <emissivemap_fragment>' };
      mat.onBeforeCompile(sh as never, null as never);
      return sh.fragmentShader;
    };
    expect(shader('wall')).toContain('totalEmissiveRadiance += wallLight *');
    for (const mode of ['ground', 'deck'] as const) {
      expect(shader(mode)).not.toContain('wallLight');
      expect(shader(mode)).toContain('diffuseColor.rgb * lampAt(vLampP) * (1.0 + 0.7 * uLampK.z)');
    }
  });

  it('oboustranná plocha bere světlo podle strany, na kterou se díváme (vozovka v zářezu tunelu má normály dolů)', () => {
    const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
    applyLampLight(mat, 'deck');
    const sh = { uniforms: {}, vertexShader: '#include <common>\n#include <project_vertex>', fragmentShader: '#include <common>\n#include <emissivemap_fragment>' };
    mat.onBeforeCompile(sh as never, null as never);
    expect(sh.fragmentShader).toContain('#define LAMP_UP (gl_FrontFacing ? vLampUp : -vLampUp)');
    expect(sh.fragmentShader).toContain('step(-0.3, LAMP_UP)');
  });
});
