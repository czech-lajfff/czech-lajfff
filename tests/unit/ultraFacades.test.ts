// Fasády Ultra: běžný shader domů zůstává bez nich beze změny, doplněk najde všechna místa, kam se vkládá.
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorldManifest } from '../../src/data/types';
import { ultraMode } from '../../src/render/ultraMode';
import { Buildings } from '../../src/world/Buildings';
import { SURVEYED_WALL } from '../../src/world/passageShape';
import { shopsOrNone } from '../../src/world/ultra/ultraFacades';
import { FACADE_SURFACES, SHUTTER_SLOT, facadeGlsl } from '../../src/world/ultra/facadeShader';

// textury se v testu nestahují, jde o složení shaderu
vi.mock('../../src/world/ultra/surfaceArrays', () => ({ loadSurfaceArrays: async () => ({ a: new THREE.DataArrayTexture(), b: new THREE.DataArrayTexture() }) }));

vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ids: [], codes: [] })));

const manifest = { tileSize: 500 } as WorldManifest;
const surveyedMin = (SURVEYED_WALL.plinth - SURVEYED_WALL.below).toFixed(1);
const surveyedMax = SURVEYED_WALL.plaster.toFixed(1);
type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];
const compile = (m: THREE.Material): Shader => {
  const lib = THREE.ShaderLib.standard;
  const sh = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader } as unknown as Shader;
  m.onBeforeCompile(sh, null as unknown as THREE.WebGLRenderer);
  return sh;
};

afterEach(() => ultraMode.set(false));

describe('fasády Ultra', () => {
  it('běžný materiál nemá v shaderu nic z Ultra', () => {
    const b = new Buildings(manifest), sh = compile(b.material);
    expect(sh.fragmentShader).not.toMatch(/ULTRA_|uSurfA|uWallWet|uRelief/);
    expect(sh.uniforms).not.toHaveProperty('uSurfA');
    expect(sh.vertexShader).toContain(`facadeCode >= ${surveyedMin} && facadeCode <= ${surveyedMax}`);
    expect(sh.vertexShader).toContain('if (surveyedWall) facadeCode = 0.0;');
    expect(sh.vertexShader).not.toContain('if (surveyedWall) vWal.w = aFac.w;');
    expect(b.material.customProgramCacheKey()).not.toMatch(/^ultra-fasady/);
  });

  it('materiál Ultra se složí celý a po vypnutí se vrátí běžný', async () => {
    const b = new Buildings(manifest), plain = b.material, plainFading = b.fadingMaterial;
    ultraMode.set(true);
    await ultraMode.settled();
    await vi.waitFor(() => expect(b.material).not.toBe(plain));
    // addUltraFacade při chybějící kotvě vyhodí výjimku; tady ji zachytí CI, ne hráč
    for (const m of [b.material, b.fadingMaterial]) {
      const sh = compile(m), fs = sh.fragmentShader;
      for (const [name, code] of Object.entries(facadeGlsl)) {
        // větev domů má místo značky vloženou roletu výloh, porovnává se její začátek
        expect(fs, name).toContain(name === 'branch' ? code.slice(0, 400) : code);
      }
      expect(fs).not.toContain(SHUTTER_SLOT);
      expect(sh.vertexShader).toContain('if (surveyedWall) vWal.w = aFac.w;');
      expect(fs).toContain(`vWal.w >= ${surveyedMin}`);
      expect(fs).toContain(`vWal.w <= ${surveyedMax}`);
      expect(fs).toContain(`float height = vWal.w - ${SURVEYED_WALL.plinth.toFixed(1)};`);
      expect(sh.uniforms).toMatchObject({ uSurfA: expect.anything(), uSurfB: expect.anything(), uWallWet: b.wet });
      // jediný odraz skla: běžný i lesk z mapy okolí nahrazuje facadeReflection
      expect(fs.match(/if \(glass > 0\.0 && (?:vFac\.y > 0\.0|\(uFront\(\) \|\| uVault\(\)\))\) \{/g)).toHaveLength(1);
      expect(fs).toContain('reflectedLight.indirectSpecular *= 1.0 - glass;');
      expect(fs.indexOf('reflectedLight.indirectSpecular *= 1.0 - glass;')).toBeGreaterThan(fs.indexOf('#include <lights_fragment_end>'));
      expect(m.customProgramCacheKey()).toMatch(/^ultra-fasady/);
    }
    ultraMode.set(false);
    expect(b.material).toBe(plain);
    expect(b.fadingMaterial).toBe(plainFading);
  });

  it('bez seznamu provozoven se zkusí stažení ještě jednou a fasády zůstanou', async () => {
    const fail = vi.fn(async () => ({ ok: false, status: 503 })), before = globalThis.fetch, warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', fail); vi.useFakeTimers();
    try {
      const table = shopsOrNone();
      await vi.runAllTimersAsync();
      expect((await table).size).toBe(0);
      expect(fail).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); vi.stubGlobal('fetch', before); warn.mockRestore(); }
  });

  it('ani spojení bez odpovědi nezablokuje náhradní výlohy', async () => {
    const signals: AbortSignal[] = [];
    vi.stubGlobal('fetch', vi.fn((_url, options) => {
      signals.push(options.signal);
      return new Promise(() => {});
    }));
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const table = shopsOrNone();
      await vi.runAllTimersAsync();
      expect((await table).size).toBe(0);
      expect(signals.map(s => s.aborted)).toEqual([true, true]);
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); warn.mockRestore(); }
  });

  it('kusy GLSL mají vyvážené závorky a vrstvy textur v rozsahu pole', () => {
    for (const [name, code] of Object.entries(facadeGlsl)) {
      const text = code.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const [open, close] of ['()', '{}', '[]']) {
        expect(text.split(open).length, `${name} ${open}${close}`).toBe(text.split(close).length);
      }
      expect(text).not.toMatch(/undefined|NaN/);
      for (const m of text.matchAll(/us(?:A|B|Tint|Mean)\((\d+)\.0/g)) expect(Number(m[1])).toBeLessThan(FACADE_SURFACES.length);
    }
  });
});
