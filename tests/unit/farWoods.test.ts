import { preparedTest } from '../lib/preparedTest';
// Les v dálce: Petřín z Karlova mostu nesmí být holý kopec, ani když jsou jeho dlaždice mimo dosah stromů.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeOverview, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { WOODS_CAP, FAR_STRIDE, farBlocks, farCount, farFree, farMatrix, farNeed, farWoodsMessage, plantFar } from '../../src/world/farWoods';
import { hash01, mulberry32, pointInRing } from '../../src/core/util';
import type { AreaRec } from '../../src/data/types';
import { KIND, TREE_KINDS, UNKNOWN } from '../../src/world/treeKinds';
import { kindAt } from '../../src/world/planting';
import { TREE_SHAPE } from '../../src/world/treeShapes';
import { inViewClearing } from '../../src/world/viewClearings';
import { sampleHeight } from '../../src/world/heightfield';
import type { FromWorker } from '../../src/world/workerProtocol';
import { markWooded } from '../../src/world/woodland';

const terrain = decodeTerrain(readFileSync('public/data/terrain.bin')), height = (x: number, z: number) => sampleHeight(terrain, x, z);
const { areas } = decodeOverview(readFileSync('public/data/world/overview.bin'));
markWooded(areas, height);
const woods = plantFar(areas, 500, height);
const bridge = { x: -650, y: 11, z: 90 }, petrin = { x: -0.95, z: 0.31 };
/** výhled kryje jen terén */
const hill = (k: number) => farFree(woods, k, bridge, (x, y, z) => {
  for (let t = 0.05; t < 0.96; t += 0.03) if (height(bridge.x + (x - bridge.x) * t, bridge.z + (z - bridge.z) * t) > bridge.y + (y - bridge.y) * t + 2) return true;
  return false;
}) === 0;

/** Osázení bez zkratek: každý bod mřížky se zkouší proti celému obrysu. Pomalé, ale snadno ověřitelné. */
function plainWoods(size: number): { trees: number[]; blocks: number[] } {
  const STEP = 18, cells = new Map<string, number[]>(), at = new Map<string, number[][]>();
  const inside = (a: AreaRec, x: number, z: number) => pointInRing(x, z, a.p) && !(a.holes ?? []).some((h) => pointInRing(x, z, h));
  for (const a of [...areas.filter((a) => a.k === 'orchard'), ...areas.filter((a) => a.k === 'forest' || a.wooded)]) {
    const xs = Array.from(a.p).filter((_, i) => !(i & 1)), zs = Array.from(a.p).filter((_, i) => i & 1);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    for (let i = Math.floor(x0 / STEP); i <= x1 / STEP; i++) for (let j = Math.floor(z0 / STEP); j <= z1 / STEP; j++) {
      if (cells.has(`${i},${j}`)) continue;
      const rnd = mulberry32(Math.floor(hash01(i * 7919 + j * 104729) * 2 ** 31) + 77);
      const x = (i + 0.15 + rnd() * 0.7) * STEP, z = (j + 0.15 + rnd() * 0.7) * STEP;
      if (!inside(a, x, z) || inViewClearing(x, z)) continue;
      const kind = a.k === 'orchard' ? KIND.ovocny : kindAt(UNKNOWN, 'wood', x, z, rnd(), rnd());
      cells.set(`${i},${j}`, [x, height(x, z), z, kind, rnd(), TREE_SHAPE[TREE_KINDS[kind]].height * (0.85 + rnd() * 0.25), (i + j) & 1]);
    }
  }
  for (const c of cells.values()) {
    const key = `${Math.floor(c[0] / size * 2)},${Math.floor(c[2] / size * 2)}`;
    at.set(key, [...(at.get(key) ?? []), c]);
  }
  const trees: number[] = [], blocks: number[] = [];
  for (const [key, list] of at) {
    const even = list.filter((c) => !c[6]);
    blocks.push(...key.split(',').map(Number), trees.length / 6, list.length, even.length || list.length);
    for (const c of [...even, ...list.filter((c) => c[6])]) trees.push(...c.slice(0, 6));
  }
  return { trees, blocks };
}

/** typ, délka a otisk bajtů každého pole: `toEqual` nad statisíci čísel trvá na vytíženém stroji sekundy */
const prints = (w: object) => Object.fromEntries(Object.entries(w).map(([name, a]) => [name, `${a.constructor.name} ${a.length} ${createHash('sha256').update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)).digest('hex')}`]));

describe('les v dálce', () => {
  it('rychlé osázení dá do bitu stejné koruny a bloky jako přímočaré', () => {
    const plain = plainWoods(500);
    expect(woods.trees.length).toBeGreaterThan(100_000);
    expect(Buffer.from(woods.trees.buffer).equals(Buffer.from(Float32Array.from(plain.trees).buffer))).toBe(true);
    expect(Array.from(woods.blocks)).toEqual(plain.blocks);
  });
  it('z Karlova mostu porostou stromy po celém svahu Petřína a vejdou se do rozpočtu', () => {
    const thin = new Set<number>(), list = farBlocks(woods, 500, bridge, petrin, () => false, 0.99, hill, thin);
    const strips = new Set<number>();
    let n = 0;
    for (const k of list) for (let i = woods.blocks[k + 2], end = i + farCount(woods, k, thin); i < end; i++, n++) {
      const x = woods.trees[i * FAR_STRIDE], z = woods.trees[i * FAR_STRIDE + 2];
      if (x > -2000 && x < -1300 && z > 0 && z < 800) strips.add(Math.floor(z / 100));
    }
    expect(strips.size).toBe(8);
    expect(n).toBeGreaterThan(500);
    expect(n).toBeLessThanOrEqual(WOODS_CAP);
  });
  it('blok za domy se nekreslí, škvíra v ulici nestačí, na mostě ano', () => {
    const k = farBlocks(woods, 500, bridge, petrin, () => false).find((b) => woods.blocks[b + 3] > 100)!;
    let calls = 0;
    expect(farFree(woods, k, bridge, () => true)).toBe(0);
    expect(farFree(woods, k, bridge, () => ++calls > 2)).toBe(2);
    expect(farFree(woods, k, bridge, () => false)).toBe(3);
    expect([farNeed([2, 1, 0, 0]), farNeed(Array(9).fill(1)), farNeed(Array(6).fill(1)), farNeed(Array(6).fill(1), 1)]).toEqual([3, 1, 3, 1]);
  });
  it('daleko stačí polovina korun a přepnutí má hysterezi', () => {
    const thin = new Set<number>();
    farBlocks(woods, 500, bridge, petrin, () => false, 1.13, () => false, thin);
    const k = [...thin].find((b) => woods.blocks[b + 3] > 50)!;
    const x = (woods.blocks[k] + 0.5) * 250, z = (woods.blocks[k + 1] + 0.5) * 250;
    const from = (d: number) => { farBlocks(woods, 500, { x: x + d, z }, { x: -1, z: 0 }, () => false, 1.13, () => false, thin); return thin.has(k); };
    expect([1000, 890, 850, 910, 950].map(from)).toEqual([true, true, false, false, true]);
    expect(woods.blocks[k + 4]).toBeLessThan(woods.blocks[k + 3] * 0.75);
  });
  it('kde se kreslí skutečné stromy, vzdálený les chybí; za zády také', () => {
    const cam = bridge, dir = { x: -1, z: 0 }, all = farBlocks(woods, 500, cam, dir, () => false);
    const near = new Set(['-3,0', '-3,1']), rest = farBlocks(woods, 500, cam, dir, (key) => near.has(key));
    const keys = (l: number[]) => l.map((k) => `${woods.blocks[k] >> 1},${woods.blocks[k + 1] >> 1}`);
    expect(keys(all)).toContain('-3,1');
    expect(keys(rest).some((key) => near.has(key))).toBe(false);
    expect(keys(all).every((key) => +key.split(',')[0] < 1)).toBe(true);
  });
  preparedTest('zpráva workeru předá všechna pole lesa bez kopie a hlavní vlákno z ní vybere bloky', 1, function* () {
    const sent = plantFar(areas, 500, height), arrays = Object.values(sent).length;
    yield;
    const [message, transfer] = farWoodsMessage(sent), got = structuredClone(message, { transfer }) satisfies FromWorker;
    expect(got.t).toBe('farWoods');
    expect(prints(got.woods)).toEqual(prints(woods));
    expect(transfer.length).toBe(arrays);
    expect([sent.trees.length, sent.blocks.length]).toEqual([0, 0]);
    expect(farBlocks(got.woods, 500, bridge, petrin, () => false).length).toBeGreaterThan(5);
  });
  it('koruna stojí na zemi a je širší než vyšší měřítko stromu', () => {
    const m = new Float32Array(16);
    for (let i = 0; i < woods.trees.length / FAR_STRIDE; i += 97) {
      farMatrix(woods.trees, i, m, 0);
      expect(m[13]).toBeCloseTo(height(m[12], m[14]), 1);
      expect(Math.hypot(m[0], m[2]) / m[5]).toBeCloseTo(1.75, 2);
    }
  });
});
