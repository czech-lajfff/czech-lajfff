// Země Ultra: silnice i terén mají v běžném shaderu původní text, v Ultra se vloží všechny kusy.
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ultraMode } from '../../src/render/ultraMode';
import { roadMaterial } from '../../src/roads/RoadMeshes';
import { WALL_FACE } from '../../src/roads/roadGeometry';
import { GROUND_SURFACES, groundGlsl } from '../../src/world/ultra/groundShader';
import { ultraGround } from '../../src/world/ultra/groundPatch';
import { applyGroundWeather } from '../../src/city/Weather';

vi.mock('../../src/roads/laneSymbols', () => ({ laneSymbols: () => new THREE.Texture() }));
vi.mock('../../src/world/ultra/surfaceArrays', () => ({ loadSurfaceStack: async () => new THREE.DataArrayTexture() }));

const compile = (m: THREE.Material) => {
  const lib = THREE.ShaderLib.standard;
  const sh = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader } as unknown as Parameters<THREE.Material['onBeforeCompile']>[0];
  m.onBeforeCompile(sh, null as unknown as THREE.WebGLRenderer);
  return sh;
};
const u = { uWet: { value: 0 }, uSnowCover: { value: 0 }, uWetSky: { value: new THREE.Color() }, uWetNight: { value: 0 }, uRoof: { value: null }, uRoofAt: { value: new THREE.Vector3() }, uRoofBase: { value: new THREE.Vector2() } };

afterEach(() => ultraMode.set(false));

describe('země Ultra', () => {
  it('svislý líc opěrné zdi nemokne ani nezapadá sněhem v běžné kvalitě i v Ultra, koruna ano', async () => {
    const mat = roadMaterial(); ultraGround(mat, () => undefined, () => null); applyGroundWeather(mat, u);
    const before = compile(mat).fragmentShader, key = mat.customProgramCacheKey(), rule = (after: string) => `else if (${WALL_FACE}) ${after}`;
    expect(before).toContain(rule('roadWetClass = 0.0;')); expect(before).toContain(rule('{\n    snow = cover * 0.04;'));
    ultraMode.set(true); await ultraMode.settled(); await vi.waitFor(() => expect(mat.customProgramCacheKey()).not.toBe(key));
    const fs = compile(mat).fragmentShader;
    expect(fs).toContain(rule('roadWetClass = 0.0;')); expect(fs).toContain(rule('keep = 0.04;'));
    // u líce je záporné: velikost by korunu od líce nerozeznala; výjimka platí jen pro kamennou zeď, ne pro obrubník
    expect(WALL_FACE).toContain('vRoad.x < -0.5'); expect(WALL_FACE).toContain('(code & 8) != 0');
  });

  it('silnice: zapnutí vloží celý kód, vypnutí vrátí přesně původní shader i klíč', async () => {
    const mat = roadMaterial();
    ultraGround(mat, () => undefined, () => null);
    applyGroundWeather(mat, u);
    const before = compile(mat).fragmentShader, key = mat.customProgramCacheKey();
    expect(before).not.toMatch(/uGnd|gRough|ugPave/);
    ultraMode.set(true);
    await ultraMode.settled();
    await vi.waitFor(() => expect(mat.customProgramCacheKey()).not.toBe(key));
    const sh = compile(mat), fs = sh.fragmentShader;
    for (const k of ['common', 'road', 'rough', 'light', 'normal', 'snowCommon', 'roadSnow'] as const) expect(fs, k).toContain(groundGlsl[k]);
    expect(sh.uniforms).toHaveProperty('uGnd');
    // jediné pole místo atlasu běžných povrchů: noční terén je se stíny na hranici 16 textur
    expect(before).toContain('texture2D(uSurfaceAtlas');
    expect(fs).not.toContain('texture2D(uSurfaceAtlas');
    expect(fs.match(/uniform[^;]*sampler[^;]*uGnd[^;]*;/g)).toHaveLength(1);
    // drsnost: vlastní hodnota, potom počasí, nakonec film na kamenech
    expect(fs.indexOf('roughnessFactor = mix(roughnessFactor, 0.58, wetMask)')).toBeLessThan(fs.indexOf(groundGlsl.rough));
    ultraMode.set(false);
    expect(mat.customProgramCacheKey()).toBe(key);
    expect(compile(mat).fragmentShader).toBe(before);
  });

  it('krytí kolejnice: zblízka plná, v dálce slabší, bez výpadku mezi body', () => {
    const body = /float ugCover\(float d, float w, float aa\) \{ (.+) \}/.exec(Object.values(groundGlsl).join('\n'))![1];
    const cover = new Function('d', 'w', 'aa', 'clamp', body) as (d: number, w: number, aa: number, clamp: typeof THREE.MathUtils.clamp) => number;
    const w = 0.031, at = (d: number, aa: number) => cover(d, w, aa, THREE.MathUtils.clamp);
    expect(at(0, 0.004)).toBeCloseTo(1); expect(at(0.02, 0.004)).toBeCloseTo(1); expect(at(0.04, 0.004)).toBe(0);
    for (const aa of [0.03, 0.08, 0.156, 0.4]) for (let k = 0; k < 10; k++) {
      // sousední body dají dohromady vždy celou šířku kolejnice, ať mřížka padne kamkoli
      let sum = 0; for (let i = -30; i <= 30; i++) sum += at((i + k / 10) * aa, aa) * aa;
      expect(sum).toBeCloseTo(2 * w);
    }
  });

  it('spáry desek: podíl v pixelu dá v součtu vždy celou spáru, i když je pixel větší než deska', () => {
    const body = /float ugLines\(float x, float s, float g, float f\) \{ (.+) \}/.exec(Object.values(groundGlsl).join('\n'))![1].replace('float a', 'let a');
    const lines = new Function('x', 's', 'g', 'f', 'clamp', 'floor', body) as (x: number, s: number, g: number, f: number, clamp: typeof THREE.MathUtils.clamp, floor: typeof Math.floor) => number;
    const at = (x: number, f: number, s = 0.6, g = 0.0035) => lines(x, s, g, f, THREE.MathUtils.clamp, Math.floor);
    expect(at(0, 0.001)).toBeCloseTo(1); expect(at(0.6, 0.001)).toBeCloseTo(1); expect(at(0.3, 0.001)).toBe(0);
    for (const f of [0.003, 0.02, 0.12, 0.6, 2.4]) for (const shift of [0, 0.13, 0.31, 0.77]) {
      const n = Math.round(12 / f); let sum = 0, top = 0;
      for (let i = 0; i < n; i++) { const c = at((i + shift) * f, f); expect(c).toBeGreaterThanOrEqual(0); sum += c * f; top = Math.max(top, c); }
      expect(sum).toBeCloseTo(12 / 0.6 * 0.007); // žádná spára nevypadne
      expect(top).toBeLessThanOrEqual(Math.min(1, 0.007 / f * (1 + Math.ceil(f / 0.6))) + 1e-9); // a v dálce nesvítí plnou silou
    }
  });

  it('kusy GLSL mají vyvážené závorky a vrstvy v rozsahu pole', () => {
    for (const [name, code] of Object.entries(groundGlsl)) {
      const text = code.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const [open, close] of ['()', '{}', '[]']) expect(text.split(open).length, `${name} ${open}${close}`).toBe(text.split(close).length);
      expect(text).not.toMatch(/undefined|NaN/);
      for (const m of text.matchAll(/ug(?:A|B|Tint)\((\d+)\.0/g)) expect(Number(m[1])).toBeLessThan(GROUND_SURFACES.length);
    }
  });

  it('noční strop dlažby: světlá deska pod lampou nesplyne do bílé, tmavé kostky a vozovka zůstanou', () => {
    const body = /float ugPaveTame\(float l, float albedo\) \{ (.*) \}/.exec(groundGlsl.common)![1];
    const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
    const smoothstep = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const tame = new Function('l', 'albedo', 'mix', 'smoothstep', 'max', body) as (...a: unknown[]) => number;
    const at = (l: number, albedo: number): number => tame(l, albedo, mix, smoothstep, Math.max);
    for (const albedo of [0.31, 0.34, 0.42]) {
      expect(albedo * 2.5 * at(2.5, albedo)).toBeLessThan(0.36);
      // blíž k lampě je dlažba pořád světlejší
      for (let l = 0.2; l < 4; l += 0.2) expect((l + 0.2) * at(l + 0.2, albedo)).toBeGreaterThan(l * at(l, albedo));
      expect(at(0.3, albedo)).toBe(1);
    }
    expect(at(2.5, 0.24)).toBeGreaterThan(0.85);
    expect(at(3, 0.16)).toBe(1);
  });

  it('noční strop nátěru: přechod pod lampou není přepálený, ale zůstane světlejší než chodník i asfalt', () => {
    const body = /float ugPaintTame\(float l\) \{ (.*) \}/.exec(groundGlsl.common)![1];
    const tame = new Function('l', 'max', body) as (l: number, max: typeof Math.max) => number;
    const lit = (l: number): number => 0.79 * l * tame(l, Math.max);
    expect(lit(2.5)).toBeLessThan(0.7);
    expect(lit(2.5)).toBeGreaterThan(0.5); // chodník má nejvýš 0,36
    expect(tame(0.18, Math.max)).toBe(1);
    for (let l = 0.2; l < 4; l += 0.2) expect(lit(l + 0.2)).toBeGreaterThan(lit(l));
    // strop běží jen v noci a jen tam, kde nátěr je
    expect(groundGlsl.road).toContain('gPaint = 0.79 * cover');
    expect(groundGlsl.rough).toContain('gPaint > 0.0');
  });
});
