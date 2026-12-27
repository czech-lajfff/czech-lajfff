import { setImmediate } from 'node:timers/promises';
import { readFileSync } from 'node:fs';
import { Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterEach, afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BODIES, CUT, archetypeIndex } from '../../src/people/archetypes';
import { generatePerson, inHoodie, type PersonLook } from '../../src/people/generator';
import { PART, STATE } from '../../src/people/rig';
import { loadUltraBody, maskedGeometry, tankCover, trimmedGeometry, type TankCut } from '../../src/people/ultra/ultraAssets';
import { BONE } from '../../src/player/avatarPose';
import { ARMS, figureOf, look, type Posed } from '../lib/figure-view';

// Souborem prochází jediný worker. Mezi výpočty musí převzít odpovědi Vitestu.
afterEach(async () => { await setImmediate(); });

vi.mock('../../src/people/ultra/ultraAssets', async (o) => ({ ...await o<typeof import('../../src/people/ultra/ultraAssets')>(), loadUltraTexture: async () => new Texture() }));
beforeAll(() => {
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url: string) { return this.parseAsync(new Uint8Array(readFileSync(`public/${url.slice(url.indexOf('people-ultra'))}`)).buffer, ''); });
});
afterAll(() => vi.restoreAllMocks());

type Kind = 'tank' | 'tee' | 'shirt' | 'pullover' | 'zip';
/** běžec na zadaném těle: tílko, tričko, košile nebo mikina */
function runner(body: number, kind: Kind): PersonLook {
  const a = generatePerson(5, { temp: 24, month: 7 }, undefined, 'local', 'run'), palette = a.palette.slice(), short = kind === 'tank' || kind === 'tee';
  palette[PART.SLEEVE] = short ? palette[PART.SKIN] : palette[PART.TOP];
  const p: PersonLook = { ...a, body, arch: archetypeIndex(body, CUT.CASUAL), cut: CUT.CASUAL, palette, outfit: { ...a.outfit, top: 'tshirt', bottom: 'shorts' }, wear: { ...a.wear!, head: null, bag: null, scarf: null, tank: kind === 'tank', hoodie: undefined, print: undefined } };
  return kind === 'pullover' || kind === 'zip' ? inHoodie(p, kind) : p;
}
const STEP = 0.005, isCloth = (n: string) => /tee|shirt|hoodie/.test(n);
/** kolik je kolem dokola míst aspoň 2 × 2 body, kde je kůže trupu nejvýš 12 mm před látkou */
function through(parts: readonly Posed[], from: number, cut?: TankCut): number {
  let n = 0;
  for (let v = 0; v < 6; v++) {
    const s = look(parts, { turn: v * Math.PI / 3, from, to: from + 0.8, step: STEP }, isCloth, cut);
    const bad = (i: number) => s.part[i] >= 0 && parts[s.part[i]].name === 'ultra-skin' && s.arm[i] < 0.5 && s.cloth[i] > s.depth[i] - 0.012;
    for (let i = 0; i + s.cols + 1 < s.part.length; i++) if (bad(i) && bad(i + 1) && bad(i + s.cols) && bad(i + s.cols + 1)) n++;
  }
  return n;
}

/** kolik je kolem dokola míst aspoň 2 × 2 body, kde by celá kůže byla vidět, ale po vynechání zakrytých částí tam není ani ona, ani látka těsně nad ní */
function gaps(parts: readonly Posed[], whole: ArrayLike<number>, from: number, cut?: TankCut): number {
  let n = 0;
  for (let v = 0; v < 12; v++) {
    const view = { turn: v * Math.PI / 6, from, to: from + 0.8, step: STEP }, s = look(parts, view, isCloth, cut), full = look(parts.map((p) => (p.name === 'ultra-skin' ? { ...p, index: whole } : p)), view, isCloth, cut);
    const bad = (i: number) => full.part[i] >= 0 && parts[full.part[i]].name === 'ultra-skin' && s.depth[i] < full.depth[i] - 0.03;
    for (let i = 0; i + s.cols + 1 < s.part.length; i++) if (bad(i) && bad(i + 1) && bad(i + s.cols) && bad(i + s.cols + 1)) n++;
  }
  return n;
}

describe('oděv na trupu', () => {
  it.each(BODIES.map((b, i) => [b.id, i] as const))('%s: vestoje ani v žádné fázi běhu jím kůže nepronikne', async (id, body) => {
    const data = await loadUltraBody(id);
    for (const kind of ['tank', 'tee', 'shirt', 'pullover'] as const) {
      const f = await figureOf(runner(body, kind)), k = f.dims.height / 1.78, from = f.dims.hipY - 0.1 * k, cut = kind === 'tank' ? { shoulder: data.bones[BONE.L_UPPER_ARM] as [number, number, number], k, strap: BODIES[body].female ? 0.052 : 0.066 } : undefined;
      for (let phase = -1; phase < 8; phase++) {
        const parts = f.pose(phase < 0 ? STATE.STAND : STATE.RUN, phase / 8 * Math.PI * 2, (n) => n === 'ultra-skin' || isCloth(n));
        expect(parts.length, `${kind}: kůže a svršek`).toBe(2);
        expect(through(parts, from, cut), `${kind}, ${phase < 0 ? 'stoj' : `běh ${phase}/8`}`).toBe(0);
        // od pasu nahoru; u trička by měření počítalo i obrys, kde látka leží pár milimetrů pod povrchem celého těla
        if (kind === 'tank') expect(gaps(parts, data.parts.get('skin')!.index, f.dims.hipY + 0.2 * k, cut), `${kind}, díra, ${phase < 0 ? 'stoj' : `běh ${phase}/8`}`).toBe(0);
        // kontrola samotného měření: celá kůže bez vynechaných míst tílkem proráží
        if (id === 'woman' && kind === 'tank' && phase === 1) expect(through(parts.map((p) => (p.name === 'ultra-skin' ? { ...p, index: data.parts.get('skin')!.index } : p)), from, cut)).toBeGreaterThan(10);
      }
      f.figure.dispose();
    }
  }, 30000);

  it('z látky tílka nechybí žádný trojúhelník, který do výřezu zasahuje jen vrcholy', async () => {
    for (const { id, female } of BODIES) {
      const data = await loadUltraBody(id), tee = data.parts.get('tee')!, shoulder = data.bones[BONE.L_UPPER_ARM] as [number, number, number], tank = { shoulder, k: shoulder[1] / 1.459, strap: female ? 0.052 : 0.066 };
      const whole = maskedGeometry(id, 'tee', tee, 0), cut = trimmedGeometry(id, 'tee', tee, 0, Infinity, tank), p = whole.getAttribute('position'), all = whole.getIndex()!.array, kept = new Set<string>();
      for (let i = 0, k = cut.getIndex()!.array; i < k.length; i += 3) kept.add(`${k[i]},${k[i + 1]},${k[i + 2]}`);
      const bone = whole.getAttribute('skinIndex'), weight = whole.getAttribute('skinWeight');
      const arm = (i: number) => [0, 1, 2, 3].reduce((w, c) => w + (ARMS.has(bone.getComponent(i, c)) ? weight.getComponent(i, c) : 0), 0);
      let lost = 0;
      for (let i = 0; i < all.length; i += 3) {
        const v = [all[i], all[i + 1], all[i + 2]], mid = (of: (i: number) => number) => (of(v[0]) + of(v[1]) + of(v[2])) / 3;
        if (!kept.has(v.join()) && tankCover(tank, mid((j) => p.getX(j)), mid((j) => p.getY(j)), mid((j) => p.getZ(j)), mid(arm)) > 0) lost++;
      }
      expect(lost, id).toBe(0);
      expect(cut.getIndex()!.count, id).toBeLessThan(all.length - 300);
    }
  }, 30000);

  it('hrudník trička, košile i mikiny je z profilu oblý, bez ostrého hrotu', async () => {
    for (const { id } of BODIES) {
      const data = await loadUltraBody(id), shoulder = data.bones[BONE.L_UPPER_ARM][1], k = shoulder / 1.459;
      for (const name of ['tee', 'shirt']) {
        const part = data.parts.get(name)!, p = part.geometry.getAttribute('position'), rows = 40, z = new Float32Array(rows).fill(-1);
        for (let t = 0; t < part.index.length; t += 3) for (let e = 0; e < 3; e++) {
          const a = part.index[t + e], b = part.index[t + (e + 1) % 3];
          for (let q = 0; q <= 8; q++) {
            const u = q / 8, r = Math.round((shoulder - p.getY(a) * (1 - u) - p.getY(b) * u) / (0.01 * k)), x = p.getX(a) * (1 - u) + p.getX(b) * u;
            if (r >= 0 && r < rows && Math.abs(x) < 0.15 * k) z[r] = Math.max(z[r], p.getZ(a) * (1 - u) + p.getZ(b) * u);
          }
        }
        let bend = 0;
        for (let r = 8; r < 30; r++) bend = Math.max(bend, Math.atan2(z[r] - z[r - 2], 0.02 * k) - Math.atan2(z[r + 2] - z[r], 0.02 * k));
        expect(bend * 180 / Math.PI, `${id} ${name}`).toBeLessThan(25);
      }
    }
  });
});

/** kolik bodů kůže je vidět nad lemem sukně, tedy skrz ni */
function overHem(parts: readonly Posed[], from: number, to: number): number {
  const skirt = parts.findIndex((p) => p.name === 'ultra-skirt');
  let n = 0;
  for (let v = 0; v < 8; v++) {
    const s = look(parts, { turn: v * Math.PI / 4, from, to, step: STEP }, (name) => name === 'ultra-skirt');
    for (let c = 0; c < s.cols; c++) for (let r = 0, below = false; r < s.rows; r++) { const i = r * s.cols + c; if (s.part[i] === skirt) below = true; else if (below && s.part[i] >= 0 && s.arm[i] < 0.5) n++; }
  }
  return n;
}

describe('rovná sukně při chůzi', () => {
  const women = BODIES.flatMap((b, i) => (b.female ? [[b.id, i] as const] : []));
  it.each(women)('%s: stehno látkou v žádné fázi kroku nepronikne', async (_, body) => {
    const a = generatePerson(5, { temp: 16, month: 5 }, undefined, 'local');
    const f = await figureOf({ ...a, body, cut: CUT.SKIRT, arch: archetypeIndex(body, CUT.SKIRT), outfit: { ...a.outfit, bottom: 'skirt' }, wear: { ...a.wear!, head: null, bag: null, scarf: null } }), { hipY, height } = f.dims;
    for (let phase = 0; phase < 8; phase++) {
      const parts = f.pose(STATE.WALK, phase / 8 * Math.PI * 2, (n) => n === 'ultra-skin' || n === 'ultra-skirt');
      expect(parts.length).toBe(2);
      expect(overHem(parts, hipY - 0.4 * height, hipY + 0.02 * height), `krok ${phase}/8`).toBe(0);
      // kontrola samotného měření: stažená látka stehno neschová
      if (phase === 1) expect(overHem(parts.map((p) => (p.name === 'ultra-skirt' ? { ...p, at: p.at.map((v, i) => (i % 3 === 1 ? v : v * 0.8)) } : p)), hipY - 0.4 * height, hipY + 0.02 * height)).toBeGreaterThan(50);
    }
  });
  it.each(women)('%s: látka mezi nohama patří oběma stehnům, sukně se nedělí na nohavice', async (id) => {
    const g = (await loadUltraBody(id)).parts.get('skirt')!.geometry, p = g.getAttribute('position'), bone = g.getAttribute('skinIndex'), w = g.getAttribute('skinWeight');
    let n = 0;
    for (let i = 0; i < p.count; i++) {
      expect([bone.getX(i), bone.getY(i)]).toEqual([BONE.L_THIGH, BONE.R_THIGH]);
      if (Math.abs(p.getX(i)) > 0.02 || w.getX(i) + w.getY(i) < 0.5) continue;
      n++; expect(Math.min(w.getX(i), w.getY(i)) / (w.getX(i) + w.getY(i))).toBeGreaterThan(0.3);
    }
    expect(n).toBeGreaterThan(20);
  });
});
