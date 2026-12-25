import { describe, expect, it } from 'vitest';
import { CASTLE_FACADE } from '../../src/world/castle/castleFacade';
import { hallFacadeGLSL, marketHallProfileGLSL, officeParterGLSL } from '../../src/world/facade';
import { profileFacadeGLSL } from '../../src/world/modernFacadeProfile';
import { surveyedCornerGLSL } from '../../src/world/surveyedCornerFronts';
import { TERMINAL_FACADE } from '../../src/world/terminalFacade';
import { facadeGlsl } from '../../src/world/ultra/facadeShader';
import { GLASS_DAY, GLASS_DAY_GLSL, GLASS_GLSL, GLASS_LIT, GLASS_MIRROR, GLASS_NIGHT_MAX, GLASS_ROOM_MAX, GLASS_VARIES, STREET_MIRROR_GLSL } from '../../src/world/windowGlass';

/** lineární hodnota → 0–255 v sRGB */
const srgb = (v: number): number => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

describe('sklo oken', () => {
  it('v noci zůstane pod reflektorem tmavé a ve dne je tmavší než omítka', () => {
    // reflektor přičte barvu plochy krát světlo (floodlight.ts, nejvýš asi 0,4)
    expect(srgb(GLASS_NIGHT_MAX * 0.4)).toBeLessThan(20);
    expect(srgb(Math.max(...GLASS_DAY) + GLASS_VARIES)).toBeLessThan(100);
  });
  it('rozsvícená místnost zůstane pod reflektorem stejně světlá jako dřív a teplá', () => {
    const [r, g, b] = GLASS_LIT;
    // dřívější sklo Hradu: 0,10–0,15 / 0,125–0,175 / 0,15–0,20, svítí jen okna s vyšším náhodným číslem
    expect(0.2126 * r + 0.7152 * g + 0.0722 * b).toBeGreaterThan(0.16);
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    expect(GLASS_GLSL).toContain('step(0.001, lit)');
    expect(facadeGlsl.branch).toContain('gRoom = shopFront > 0.5 ? 2.0 : 1.0;');
  });
  it('závěsy za neosvětleným oknem jsou slabě znát, ale okno zůstane tmavé', () => {
    expect(GLASS_ROOM_MAX).toBeGreaterThan(1.5 * GLASS_NIGHT_MAX);
    expect(srgb(GLASS_ROOM_MAX * 0.4)).toBeLessThan(30);
  });
  it('vodorovný paprsek do okna neprotne parapet ani ostění před sklem', () => {
    const src = /float ty = (.*);/.exec(facadeGlsl.branch)![1].replaceAll('c.r.', 'r.').replaceAll('dir.y', 'd').replaceAll('q.y', 'q');
    const ty = new Function('d', 'q', 'r', 'max', 'min', `return ${src}`) as (d: number, q: number, r: { y: number; z: number }, max: typeof Math.max, min: typeof Math.min) => number;
    for (const d of [-1, -1e-3, -4e-6, 0, 4e-6, 1e-3, 1]) expect(ty(d, 1.5, { y: 0.8, z: 2.4 }, Math.max, Math.min)).toBeGreaterThan(0);
  });
  it('v noci zrcadlí méně než ve dne, ale zrcadlí', () => {
    expect(GLASS_MIRROR.night).toBeLessThan(GLASS_MIRROR.day);
    expect(GLASS_MIRROR.night).toBeGreaterThan(0.05);
  });
  it('domy, Hrad i podrobná průčelí berou stejné sklo', () => {
    expect(CASTLE_FACADE.surface).toContain(GLASS_DAY_GLSL);
    expect(CASTLE_FACADE.surface).toContain('gPane = ');
    expect(facadeGlsl.reflection).toContain('glassMirror(night, g)');
    expect(facadeGlsl.overlay).toContain('paneTilt(gPane)');
  });
  it('okno od okna se liší i v halách, tržnici, kancelářích a místních profilech', () => {
    for (const code of [hallFacadeGLSL, marketHallProfileGLSL, officeParterGLSL, profileFacadeGLSL, surveyedCornerGLSL, TERMINAL_FACADE.surface]) expect(code).toContain('gPane = vec3(');
    expect(GLASS_GLSL).toContain('if (id == vec3(0.0)) return vec2(0.0);');
  });
  it('GLSL má spárované závorky a desetinná čísla', () => {
    for (const code of [GLASS_GLSL, STREET_MIRROR_GLSL]) {
      expect(code.split('{').length).toBe(code.split('}').length);
      expect(code.split('(').length).toBe(code.split(')').length);
      expect(code).not.toMatch(/undefined|NaN/);
    }
  });
});
