// Povrch a sníh na mostech v Ultra: úprava sedí na skutečný materiál mostů a mimo Ultra se nepoužije.
import { readFileSync } from 'node:fs';
import { Color, MeshStandardMaterial, ShaderLib, Texture, Vector2, Vector3, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { applyGroundWeather } from '../../src/city/Weather';
import { Bridges } from '../../src/world/Bridges';
import { applyLampLight } from '../../src/world/lampLight';
import { RiverMask } from '../../src/world/river';
import { applyRoadwaySnow, applySnow } from '../../src/world/surfaceWeather';
import { Terrain } from '../../src/world/Terrain';
import { BRIDGE_FLOORS, patchBridge, patchCover } from '../../src/world/ultra/bridgeSurface';
import { kampaSnowGlsl } from '../../src/world/ultra/kampaSnow';
import { quayMaterial } from '../../src/world/ultra/quay';
import { roadSnow, snowCommon } from '../../src/world/ultra/snowShader';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync(`public/data/${file}`);
const base = decodeBase(read('world/base.bin'));
const terrain = new Terrain(decodeTerrain(read('terrain.bin')), base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const bridges = new Bridges({ ...base, bridges: [], bridgeRails: [] }, terrain).weatherMaterial;
const compile = (mat: MeshStandardMaterial) => {
  const { vertexShader, fragmentShader } = ShaderLib.standard;
  const sh = { vertexShader, fragmentShader, uniforms: {} } as unknown as WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(sh, null as unknown as WebGLRenderer);
  return sh;
};

describe('povrch a sníh na mostech v Ultra', () => {
  it('mimo Ultra nechá shader mostů beze změny', () => {
    const f = compile(bridges).fragmentShader;
    expect(f).toContain('snowTop = uSnowTop * bridgeKeep;');
    expect(f).not.toContain('#define BRIDGE_ULTRA');
    expect(f).not.toContain('bridgeTrodden');
    // dlažba Karlova mostu: po posunu řady o půl kostky už derivace skáče a spáry by svítily
    const paving = f.slice(f.indexOf('vec2 p = vBW.xz * 9.0;')).slice(0, 300);
    expect(paving).toContain('fwidth(p.x)');
    expect(paving.indexOf('fwidth(p.x)')).toBeLessThan(paving.indexOf('p.x += 0.5'));
    expect(bridges.customProgramCacheKey()).not.toContain('ultra-most');
  });

  it('v Ultra vloží povrch i sníh a nechá místo pro počasí', () => {
    const sh = compile(bridges), stack = new Texture();
    patchBridge(sh, stack);
    const f = sh.fragmentShader;
    expect(sh.uniforms.uGnd.value).toBe(stack);
    // rozježděný sníh ostatních kvalit se vypne dřív, než se použije
    expect(f.indexOf('#define BRIDGE_ULTRA')).toBeLessThan(f.indexOf('#ifndef BRIDGE_ULTRA'));
    expect(sh.uniforms.uBridgeFloor.value).toHaveLength(BRIDGE_FLOORS.length);
    // každá funkce se volá jen jednou, jinak se překlad prodlouží
    for (const call of ['ugAsphalt(vBW', 'ugPave(q']) expect(f.split(call)).toHaveLength(2);
    expect(f.indexOf('float bridgeSnow = 0.8')).toBeLessThan(f.indexOf('void main() {'));
    expect(f.indexOf('ugAsphalt(vBW')).toBeLessThan(f.indexOf('#include <roughnessmap_fragment>'));
    expect(f.indexOf('bridgeSnow = 0.02')).toBeLessThan(f.indexOf('snowTop = uSnowTop * bridgeSnow;'));
    expect(f.indexOf('uSnowTop * bridgeSnow * bridgeLying')).toBeLessThan(f.indexOf('#include <emissivemap_fragment>'));
    for (const chunk of ['color_fragment', 'roughnessmap_fragment', 'normal_fragment_maps', 'emissivemap_fragment']) expect(f.split(`#include <${chunk}>`)).toHaveLength(2);
    // druhé vložení ohlásí chybu místo zdvojeného kódu
    expect(() => patchBridge(sh, stack)).toThrow('Mosty Ultra');
  });

  it('koleje a sníh na mostku na Kampu mají stejná čísla jako v boční ulici', () => {
    const flat = (g: string) => g.replace(/vRW/g, 'p').replace(/\s+/g, ' '), road = flat(roadSnow + snowCommon), own = flat(kampaSnowGlsl);
    for (const part of ['0.36 * (ugNoise(p * 1.3 + 5.0) - 0.5) + 0.24 * (ugNoise(p * 4.1 + 2.0) - 0.5) + 0.12 * (ugNoise(p * 11.0) - 0.5)', '1.0 - smoothstep(0.07, 0.31, d)',
      '0.6 * ugNoise(p * 2.6 + 30.0) + 0.4 * ugNoise(p * 8.0 + 11.0)', '1.1 * smoothstep(0.0, 0.25, bare)', 'mix(vec3(0.192, 0.184, 0.173), vec3(0.122, 0.118, 0.112), rut)', '1.0 - 0.94 * bare',
      'cover * (1.0 - 0.56 * t) + 0.30 * (n - 0.5) * (0.3 + t)', '0.75 * (ugNoise(p * 1.9 + 14.0) * 0.6 + ugNoise(p * 7.0) * 0.4 - 0.5)', 'mix(vec3(0.66, 0.685, 0.73), vec3(0.42, 0.425, 0.435)']) {
      expect(road, part).toContain(part);
      expect(own, part).toContain(part);
    }
  });

  it('suchý povrch nepřepíše lesk mokré mostovky', () => {
    // počasí se přihlašuje až po Ultra a svůj kód vkládá hned za drsnost materiálu
    const mat = new MeshStandardMaterial(), wet = { uWet: { value: 1 }, uSnowCover: { value: 0 }, uWetSky: { value: new Color() }, uWetNight: { value: 0 }, uRoof: { value: null }, uRoofAt: { value: new Vector3() }, uRoofBase: { value: new Vector2() } };
    mat.onBeforeCompile = (sh, r) => { bridges.onBeforeCompile(sh, r); patchBridge(sh, new Texture()); };
    applyGroundWeather(mat, wet as unknown as Parameters<typeof applyGroundWeather>[1], false);
    const f = compile(mat).fragmentShader, own = f.indexOf('if (gRough >= 0.0) roughnessFactor');
    expect(f.lastIndexOf('wetSurfaceClass = bridgeWetClass')).toBeLessThan(own);
    expect(f.slice(own)).toMatch(/^if \(gRough >= 0\.0\) roughnessFactor = min\(roughnessFactor,/);
  });

  it('barvy ploch odpovídají dávce mostů a dají se od sebe odlišit', () => {
    const src = readFileSync('src/world/Bridges.ts', 'utf8') + readFileSync('src/world/palackehoModel.ts', 'utf8') + readFileSync('src/world/trojaFootbridges.ts', 'utf8');
    const tones = BRIDGE_FLOORS.map((c) => new Color(c));
    for (const [i, c] of BRIDGE_FLOORS.entries()) {
      expect(src).toContain(`'${c}'`);
      for (const o of tones.slice(i + 1)) expect(Math.max(Math.abs(o.r - tones[i].r), Math.abs(o.g - tones[i].g), Math.abs(o.b - tones[i].b))).toBeGreaterThan(0.004);
    }
  });

  it('náplavka má udusaný sníh tlumený pod lampami', () => {
    const mat = new MeshStandardMaterial({ map: new Texture() });
    applySnow(mat); applyLampLight(mat, 'deck');
    const f = compile(quayMaterial(mat, new Texture())).fragmentShader;
    expect(f).not.toContain('vec3(0.84, 0.865, 0.91)');
    expect(f.indexOf('1.6 * max(0.0, l - 0.25)')).toBeLessThan(f.indexOf('#include <emissivemap_fragment>'));
    expect(f.split('#include <emissivemap_fragment>')).toHaveLength(2);
  });
});

it('kryt Štefánikova mostu dostane v Ultra asfalt ulice a nechá místo pro počasí', () => {
  const mat = new MeshStandardMaterial({ map: new Texture(), roughness: 0.9 });
  applyRoadwaySnow(mat, { x: 0, z: 0, ux: 0, uz: 1, turn: 100 });
  applyLampLight(mat, 'deck');
  const sh = compile(mat), stack = new Texture();
  patchCover(sh, stack);
  applyGroundWeather(mat, { uWet: { value: 0 }, uSnowCover: { value: 0 }, uWetSky: { value: new Color() }, uWetNight: { value: 0 } } as never, false);
  const f = sh.fragmentShader;
  expect(sh.uniforms.uGnd.value).toBe(stack);
  expect(f.split('ugAsphalt(p')).toHaveLength(2);
  expect(f.indexOf('ugAsphalt(p')).toBeLessThan(f.indexOf('#include <roughnessmap_fragment>'));
  expect(f.indexOf('varying vec2 vSnowXZ')).toBeLessThan(f.indexOf('vec2 p = vSnowXZ'));
  for (const chunk of ['map_fragment', 'roughnessmap_fragment', 'normal_fragment_maps', 'emissivemap_fragment']) expect(f.split(`#include <${chunk}>`)).toHaveLength(2);
  expect(compile(mat).fragmentShader).toContain('float wetPuddleCoverage(vec2 worldXZ)');
});
