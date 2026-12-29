import { setImmediate } from 'node:timers/promises';
import { readFileSync } from 'node:fs';
import { Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterEach, afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BODIES, CUT, archetypeIndex } from '../../src/people/archetypes';
import { personFeatures } from '../../src/people/features';
import { generatePerson, type PersonLook } from '../../src/people/generator';
import { PART, STATE } from '../../src/people/rig';
import { loadUltraBody, trimmedGeometry } from '../../src/people/ultra/ultraAssets';
import type { coatStrip } from '../../src/people/ultra/ultraCoat';
import { BONE } from '../../src/player/avatarPose';
import { figureOf, look } from '../lib/figure-view';

// Souborem prochází jediný worker. Mezi výpočty musí převzít odpovědi Vitestu.
afterEach(async () => { await setImmediate(); });

vi.mock('../../src/people/ultra/ultraAssets', async (o) => ({ ...await o<typeof import('../../src/people/ultra/ultraAssets')>(), loadUltraTexture: async () => new Texture() }));
beforeAll(() => {
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) { return this.parseAsync(new Uint8Array(readFileSync(`public/${url.slice(url.indexOf('people-ultra'))}`)).buffer, ''); });
});
afterAll(() => vi.restoreAllMocks());

const coats = BODIES.filter((_, i) => archetypeIndex(i, CUT.COAT) >= 0).map((b) => b.id);
describe('prodloužený šos kabátu', () => {
  it.each(coats)('%s: v pase není štěrbina ani ve stoji, ani při chůzi', async (id) => {
    const body = BODIES.findIndex((b) => b.id === id), a = generatePerson(5, { temp: 3, month: 11 }, undefined, 'local');
    const f = await figureOf({ ...a, body, cut: CUT.COAT, arch: archetypeIndex(body, CUT.COAT), outfit: { ...a.outfit, top: 'coat', bottom: 'trousers' }, wear: { ...a.wear!, head: null, bag: null, scarf: null } } as PersonLook), h = f.dims.height;
    let holes = 0;
    for (const phase of [-1, 0, 1, 2, 3, 4, 5, 6, 7]) {
      const parts = f.pose(phase < 0 ? STATE.STAND : STATE.WALK, Math.max(0, phase) / 8 * Math.PI * 2, (n) => /skin|coat|jeans|shirt/.test(n)), coat = parts.findIndex((p) => p.name === 'ultra-coat');
      // zpředu je kabát rozepnutý, proto jen z boků a zezadu
      for (const turn of [1.57, 2.36, 3.14, 3.93, 4.71]) {
        const s = look(parts, { turn, from: f.dims.hipY - 0.05 * h, to: f.dims.hipY + 0.05 * h, step: 0.003 }, () => false), is = (i: number) => s.part[i] === coat && s.arm[i] < 0.3;
        for (let c = 0; c < s.cols; c++) for (let r = 3; r < s.rows - 3; r++) { const i = r * s.cols + c; if (s.part[i] >= 0 && s.part[i] !== coat && s.arm[i] < 0.3 && [1, 2, 3].some((d) => is(i - d * s.cols)) && [1, 2, 3].some((d) => is(i + d * s.cols))) holes++; }
      }
    }
    expect(holes).toBe(0);
  }, 60000);
  it.each(coats)('%s: šev je hladký a pás z povrchu bundy nevystupuje', async (id) => {
    const { parts, bones } = await loadUltraBody(id), coat = parts.get('coat')!, strip = coat.geometry.userData.strip as NonNullable<ReturnType<typeof coatStrip>>, p = coat.geometry.getAttribute('position'), k = bones[BONE.HEAD][1] / 1.5;
    expect(strip.cols).toBeGreaterThan(20);
    const at = (r: number, c: number) => strip.at[r * strip.cols + c], wide = (r: number, c: number) => Math.hypot(p.getX(at(r, c)), p.getZ(at(r, c)) + 0.01);
    let step = 0, lip = 0;
    for (let c = 0; c < strip.cols; c++) {
      if (c) step = Math.max(step, Math.abs(p.getY(at(0, c)) - p.getY(at(0, c - 1))) / Math.max(0.01, Math.hypot(p.getX(at(0, c)) - p.getX(at(0, c - 1)), p.getZ(at(0, c)) - p.getZ(at(0, c - 1)))));
      // pod překryvem žádná řada nevystupuje proti spojnici sousedních řad
      for (let r = 2; r < 8; r++) { const y = (n: number) => p.getY(at(n, c)), t = (y(r - 1) - y(r)) / (y(r - 1) - y(r + 1)); const d = wide(r, c) - wide(r - 1, c) * (1 - t) - wide(r + 1, c) * t; lip = Math.max(lip, d); }
    }
    expect(step).toBeLessThan(0.35);
    expect(lip / k).toBeLessThan(0.006);
  });
});

describe('váhy sukně', () => {
  it.each(['woman', 'woman-bob', 'girl', 'senior-woman'])('%s: součet je 1 a první dvě kosti jsou stehna', async (id) => {
    const g = (await loadUltraBody(id)).parts.get('skirt')!.geometry, w = g.getAttribute('skinWeight'), bone = g.getAttribute('skinIndex');
    let off = 0;
    for (let i = 0; i < w.count; i++) {
      if (Math.abs(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i) - 1) > 1e-3) off++;
      if (bone.getX(i) !== BONE.L_THIGH || bone.getY(i) !== BONE.R_THIGH) off++;
    }
    expect(off).toBe(0);
  });
});

describe('ramínka tílka', () => {
  it.each(['woman', 'man', 'man-broad'])('%s: váhy látky dávají součet 1, jinak by okraj při pohybu zubatěl', async (id) => {
    const { parts, bones } = await loadUltraBody(id), shoulder = bones[BONE.L_UPPER_ARM] as [number, number, number];
    const w = trimmedGeometry(id, 'tee', parts.get('tee')!, 0, Infinity, { shoulder, k: shoulder[1] / 1.459, strap: 0.06, skin: parts.get('skin')! }).getAttribute('skinWeight');
    let worst = 0;
    for (let i = 0; i < w.count; i++) worst = Math.max(worst, Math.abs(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i) - 1));
    expect(worst).toBeLessThan(1e-3);
  });
  it.each(['woman', 'man', 'woman-bob', 'man-broad'])('%s: při běhu zůstanou u ramene přilehlá', async (id) => {
    const body = BODIES.findIndex((b) => b.id === id), a = generatePerson(5, { temp: 24, month: 7 }, undefined, 'local', 'run'), palette = a.palette.slice();
    palette[PART.SLEEVE] = palette[PART.SKIN];
    const f = await figureOf({ ...a, body, arch: archetypeIndex(body, CUT.CASUAL), cut: CUT.CASUAL, palette, outfit: { ...a.outfit, top: 'tshirt', bottom: 'shorts' }, wear: { ...a.wear!, head: null, bag: null, scarf: null, tank: true, hoodie: undefined, print: undefined } });
    const top = (await loadUltraBody(id)).bones[BONE.L_UPPER_ARM][1], k = f.dims.height / 1.78;
    let worst = 0;
    for (let phase = 0; phase < 8; phase++) {
      const parts = f.pose(STATE.RUN, phase / 8 * Math.PI * 2, (n) => /skin|tee/.test(n)), skin = parts.find((p) => p.name === 'ultra-skin')!, tee = parts.find((p) => p.name === 'ultra-tee')!;
      for (const i of new Set(Array.from(tee.index))) {
        if (tee.rest[i * 3 + 1] < top - 0.05 * k) continue;
        const x = tee.at[i * 3], y = tee.at[i * 3 + 1], z = tee.at[i * 3 + 2];
        let near = Infinity, off = 0;
        for (let j = 0; j < skin.at.length; j += 3) {
          const dx = x - skin.at[j], dy = y - skin.at[j + 1], dz = z - skin.at[j + 2];
          const far = dx ** 2 + dy ** 2 + dz ** 2;
          if (far < near) {
            near = far;
            off = Math.abs(dx * skin.normal[j] + dy * skin.normal[j + 1] + dz * skin.normal[j + 2]);
          }
        }
        worst = Math.max(worst, off);
      }
    }
    // 5 mm nad kůží, která sama o 7 mm ustoupí, a k tomu pohyb v běhu
    expect(worst / k).toBeLessThan(0.02);
  }, 60000);
});

describe('účes pod kloboukem', () => {
  it.each(['woman', 'woman-bob', 'senior-woman'])('%s: vlasy neprojdou krempou', async (id) => {
    const body = BODIES.findIndex((b) => b.id === id), a = generatePerson(5, { temp: 24, month: 7 }, undefined, 'local');
    for (const hair of ['long', 'bob'] as const) {
      const f = await figureOf({ ...a, body, arch: archetypeIndex(body, CUT.CASUAL), cut: CUT.CASUAL, wear: { ...a.wear!, bag: null, scarf: null, head: 'hat' } }, hair), parts = f.pose(STATE.STAND, 0, (n) => /skin|hair|hat/.test(n)), is = (i: number, re: RegExp) => i >= 0 && re.test(parts[i].name);
      let over = 0, hat = 0;
      for (let v = 0; v < 8; v++) {
        const s = look(parts, { turn: v * Math.PI / 4, from: f.dims.height * 0.85, to: f.dims.height * 1.08, step: 0.002 }, () => false);
        // vlasy s kloboukem pod sebou prošly krempou nahoru
        for (let c = 0; c < s.cols; c++) { let below = false; for (let r = 0; r < s.rows; r++) { const i = s.part[r * s.cols + c]; if (is(i, /hat/)) { below = true; hat++; } else if (below && is(i, /hair/)) over++; } }
      }
      expect(hat, hair).toBeGreaterThan(1000);
      expect(over, hair).toBe(0);
    }
  }, 60000);
  it('culík ani drdol neprojdou krempou klobouku a slamáku', () => {
    let seen = 0;
    for (let i = 0; i < 4000; i++) {
      const p = generatePerson(i, { temp: 27, month: 7 }, undefined, 'local');
      for (const head of ['hat', 'straw', 'cap'] as const) {
        const { hair } = personFeatures(p.arch, p.scale, p.palette, { ...p.wear!, head, costume: undefined, occasion: 'everyday' });
        if (head === 'cap') { if (hair === 'ponytail' || hair === 'bun') seen++; } else expect(['ponytail', 'bun']).not.toContain(hair);
      }
    }
    expect(seen).toBeGreaterThan(50);
  });
});
