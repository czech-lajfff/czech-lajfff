import { preparedTest } from '../lib/preparedTest';
import { tileNear } from '../lib/worldNear';
// Výška ve hře odpovídá vykreslené vozovce i tam, kde se pod ní láme hrubá mřížka terénu (#1408).
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, tileFile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { Collision } from '../../src/world/Collision';
import { BANK_CROWN, KIND } from '../../src/roads/roadGeometry';
import { RoadIndex } from '../../src/roads/workerRoads';
import { sampleHeight, surfaceHeight } from '../../src/world/heightfield';
import { RaisedRoads, raisedOf } from '../../src/world/raisedRoads';
import { indexedRoofHeight } from '../../src/world/roofIndex';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { inStreetCut, streetNear } from '../../src/world/streetCut';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRoads } from '../../tools/lib/road-files.mjs';

const face = (y: number, x = 0) => ({ faces: Float32Array.from([x, y, 0, x + 3, y, 0, x, y, 3]), index: new Int32Array() });
const GRID = { cell: 4, minX: -25000, minZ: -25000, nx: 12501 };
const indexed = async (y: number, x = 0) => {
  const { buildRoofIndex } = await import('../../src/world/roofIndex');
  const f = face(y, x);
  return { ...f, index: buildRoofIndex(f.faces, GRID) };
};

describe('zvednuté silnice', () => {
  it('platí nejvyšší plocha, na kterou tazatel dosáhne, a po odebrání dlaždice žádná', async () => {
    const roads = new RaisedRoads();
    roads.add('a', await indexed(2));
    roads.add('b', await indexed(5));
    expect(roads.at(1, 1)).toBeCloseTo(5);
    expect(roads.at(1, 1, 2)).toBeCloseTo(2); // pod vyšší plochou
    expect(roads.at(2.9, 2.9)).toBe(-Infinity);
    expect(roads.remove('b')).toBe(true);
    expect(roads.remove('b')).toBe(false);
    expect(roads.at(1, 1)).toBeCloseTo(2);
    roads.add('a', await indexed(3)); // obnovená dlaždice nahradí starou
    expect(roads.at(1, 1)).toBeCloseTo(3);
  });

  it('výška terénu běží po trojúhelnících mřížky, v ohybu se od bilineární liší', () => {
    const d = { x0: 0, z0: 0, cell: 10, nx: 2, nz: 2, heights: Float32Array.from([0, 4, 0, 0]), waterLevelAsl: 0 };
    expect(surfaceHeight(d, 5, 5)).toBeCloseTo(0);
    expect(sampleHeight(d, 5, 5)).toBeCloseTo(1);
    expect(surfaceHeight(d, 10, 0)).toBeCloseTo(4);
  });

  const DATA = 'public/data', load = () => { const t = decodeTerrain(readFileSync(`${DATA}/terrain.bin`)); fitStartTerrain(t, decodeBase(unpackWorldSync(readFileSync(`${DATA}/world/base.bin`)))); return t; };
  const before = load(), terrain = load(), index = new RoadIndex(readRoads(`${DATA}/roads.bin`)); levelStreetGround(terrain);
  /** dlaždice a koleje sousedů; stavba silnic je další krok */
  const tileInput = (tx: number, tz: number) => {
    const read = (x: number, z: number) => { const file = `${DATA}/world/${tileFile(x, z)}`; return existsSync(file) ? decodeTile(readFileSync(file)) : null; };
    return { tile: read(tx, tz)!, edge: [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => (i || j ? read(tx + i, tz + j)?.rails ?? [] : []))) };
  };
  const build = (tx: number, tz: number, { tile, edge } = tileInput(tx, tz)) => {
    const geo = index.build(tile, terrain, undefined, edge), roads = new RaisedRoads(), raised = raisedOf(geo);
    if (raised) roads.add('t', raised);
    return { geo, roads };
  };

  preparedTest('na nábřeží Edvarda Beneše je vozovka nejvýš 3 cm od výšky ve hře', 2, function* () {
    const input = tileInput(-1, -2);
    yield;
    const { geo, roads } = build(-1, -2, input);
    yield;
    let n = 0, far = 0, was = 0;
    for (const g of geo) if (g) for (let t = 0; t < g.index.length; t += 3) {
      const [a, b, c] = [g.index[t], g.index[t + 1], g.index[t + 2]], P = g.position;
      if (((g.road[a * 4 + 3] >> 8) & 15) !== KIND.carriage) continue;
      const mid = (k: number) => (P[a * 3 + k] + P[b * 3 + k] + P[c * 3 + k]) / 3, x = mid(0), z = mid(2), y = mid(1) - 0.054;
      if (streetNear(terrain.cut, x, z) < 1) continue; // ulice dál od nábřeží drží dnešní výšku
      n++;
      // plocha v křižovatce může ležet pod jinou, výš tedy výška ve hře být smí
      if (y - Math.max(sampleHeight(terrain, x, z), roads.at(x, z)) > 0.03) far++;
      if (y - sampleHeight(before, x, z) > 0.03) was++;
    }
    expect(n).toBeGreaterThan(900);
    expect(was / n).toBeGreaterThan(0.1); // jinak by test nic neověřil
    expect(far / n).toBeLessThan(0.002);
  });

  it.each([[-2464, -454], [-1426, -496], [-451, -361], [1153, 173]])('jinde ve městě se výška pro kola a chodce nemění, na kraji pěšiny ve svahu proto nevznikne schod (%i, %i)', (x, z) => {
    const tx = Math.floor(x / 500), tz = Math.floor(z / 500), input = tileInput(tx, tz), { roads } = build(tx, tz, { ...input, tile: tileNear(input.tile, x, z, 150) });
    for (let a = -6; a <= 6; a++) for (let b = -6; b <= 6; b++) {
      expect(roads.at(x + a, z + b), `${x + a};${z + b}`).toBe(-Infinity);
      expect(sampleHeight(terrain, x + a, z + b)).toBe(sampleHeight(before, x + a, z + b));
    }
  });

  preparedTest('kraj zvednuté ulice nemá v kolizích schod, který není vidět', 3, function* () {
    const { geo, roads } = build(1, -2);
    yield;
    const W = 501, X = 500, Z = -1000, drawn = new Float32Array(W * W).fill(-Infinity), crown = new Uint8Array(W * W);
    for (const g of geo) if (g) for (let t = 0; t < g.index.length; t += 3) {
      const p = new Float32Array(9);
      for (let k = 0; k < 3; k++) p.set(g.position.subarray(g.index[t + k] * 3, g.index[t + k] * 3 + 3), k * 3);
      const code = g.road[g.index[t] * 4 + 3], top = ((code >> 8) & 15) === KIND.curb && (code & 7) === BANK_CROWN;
      for (let x = Math.max(X, Math.ceil(Math.min(p[0], p[3], p[6]))); x <= Math.min(X + 500, Math.max(p[0], p[3], p[6])); x++)
        for (let z = Math.max(Z, Math.ceil(Math.min(p[2], p[5], p[8]))); z <= Math.min(Z + 500, Math.max(p[2], p[5], p[8])); z++) { const k = (z - Z) * W + x - X, h = indexedRoofHeight(p, 0, x, z); if (h === undefined) continue; drawn[k] = Math.max(drawn[k], h - 0.06); if (top) crown[k] = 1; }
    }
    yield;
    let edges = 0, hidden = 0, worst = 0;
    const at = (k: number) => { const x = X + k % W, z = Z + Math.floor(k / W), up = roads.at(x, z), ground = sampleHeight(terrain, x, z); return { crown: crown[k], cut: inStreetCut(terrain.cut!, x, z), raised: up > ground, y: Math.max(up, ground), seen: Math.max(drawn[k], surfaceHeight(terrain, x, z)) }; };
    const all = Array.from({ length: W * W }, (_, k) => at(k));
    yield;
    all.forEach((a, k) => { for (const b of [k % W < W - 1 ? all[k + 1] : null, all[k + W]]) {
      // koruna opěrné zídky je kraj srázu, kontroluje se zvlášť níž
      if (!b || a.cut || b.cut || a.crown || b.crown || a.raised === b.raised) continue;
      edges++; const over = Math.abs(a.y - b.y) - Math.abs(a.seen - b.seen);
      if (over > 0.1) hidden++;
      worst = Math.max(worst, over);
    } });
    expect(edges).toBeGreaterThan(150);
    expect(hidden).toBeLessThan(10);
    expect(worst).toBeLessThan(0.2);
  });

  it.each([[785, -994], [-270, -536]])('stopčára vedle srovnané ulice leží na nakreslené ulici (%i, %i)', (px, pz) => {
    const tx = Math.floor(px / 500), tz = Math.floor(pz / 500), input = tileInput(tx, tz), { geo } = build(tx, tz, { ...input, tile: tileNear(input.tile, px, pz) }), lines: Float32Array[] = [], roads: Float32Array[] = [];
    for (const g of geo) if (g) for (let t = 0; t < g.index.length; t += 3) {
      const kind = (g.road[g.index[t] * 4 + 3] >> 8) & 15, list = kind === KIND.stopline ? lines : kind === KIND.curb || kind === KIND.stairRail ? undefined : roads;
      if (!list) continue;
      const p = new Float32Array(9); for (let k = 0; k < 3; k++) p.set(g.position.subarray(g.index[t + k] * 3, g.index[t + k] * 3 + 3), k * 3);
      if (Math.hypot(p[0] - px, p[2] - pz) < 25) list.push(p);
    }
    let n = 0;
    for (const p of lines) {
      const [x, y, z] = [0, 1, 2].map((k) => (p[k] + p[k + 3] + p[k + 6]) / 3), under = [surfaceHeight(terrain, x, z), ...roads.map((q) => indexedRoofHeight(q, 0, x, z)).filter((h) => h !== undefined)]; // konec čáry přesahuje na zem
      n++; expect(Math.min(...under.map((h) => Math.abs(h - y))), `${x.toFixed(1)};${z.toFixed(1)}`).toBeLessThan(0.15);
    }
    expect(n, `${px};${pz}`).toBeGreaterThan(1);
  });

  preparedTest('na schodech do Letné a na koruně opěrné zídky stojí postava na nakresleném povrchu', 2, function* () {
    const input = tileInput(0, -2);
    yield;
    const { geo, roads } = build(0, -2, input), at = (x: number, z: number) => Math.max(sampleHeight(terrain, x, z), roads.at(x, z));
    yield;
    let crowns = 0, sunk = 0;
    const steps = new Map<string, number>();
    for (const g of geo) if (g) for (let t = 0; t < g.index.length; t += 3) {
      const p = new Float32Array(9), code = g.road[g.index[t] * 4 + 3], kind = (code >> 8) & 15;
      for (let k = 0; k < 3; k++) p.set(g.position.subarray(g.index[t + k] * 3, g.index[t + k] * 3 + 3), k * 3);
      if (Math.abs((p[3] - p[0]) * (p[8] - p[2]) - (p[6] - p[0]) * (p[5] - p[2])) < 0.02) continue;
      const x = (p[0] + p[3] + p[6]) / 3, z = (p[2] + p[5] + p[8]) / 3, y = (p[1] + p[4] + p[7]) / 3;
      if (kind === KIND.curb && (code & 7) === BANK_CROWN && streetNear(terrain.cut, x, z) === 1) { crowns++; if (y - at(x, z) > 0.25) sunk++; }
      for (const [a, b] of [[343.5, -883.5], [344.5, -883.5]]) { const h = indexedRoofHeight(p, 0, a, b); if (h !== undefined) steps.set(`${a};${b}`, Math.max(h, steps.get(`${a};${b}`) ?? -Infinity)); }
    }
    expect(crowns).toBeGreaterThan(300);
    expect(sunk).toBe(0);
    expect(steps.size).toBe(2);
    for (const [key, y] of steps) { const [x, z] = key.split(';').map(Number); expect(Math.abs(y - at(x, z)), key).toBeLessThan(0.13); }
  });

  for (const [x, z] of [[-527, -647], [-485.1, -657.1], [-487.6, -656.4]]) preparedTest(`lampy a mobiliář u paty opěrné zídky nestojí ve výšce její koruny (${x}, ${z})`, 2, function* () {
    const tx = Math.floor(x / 500), tz = Math.floor(z / 500), input = tileInput(tx, tz);
    yield;
    const { geo } = build(tx, tz, { ...input, tile: tileNear(input.tile, x, z) }), raised = raisedOf(geo)!;
    yield;
    const c = new Collision({ bbox: { minX: -9000, minZ: -9000, maxX: 9000, maxZ: 9000 }, heightAt: (a: number, b: number) => sampleHeight(terrain, a, b) } as never, { walls: [], deckAt: () => null } as never);
    c.setRaisedRoads('t', raised, { minX: tx * 500, minZ: tz * 500, maxX: tx * 500 + 500, maxZ: tz * 500 + 500 });
    const roads = new RaisedRoads(); roads.add('t', raised);
    expect([[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].some(([a, b]) => roads.at(x + a, z + b) > sampleHeight(terrain, x, z) + 0.4)).toBe(true); // koruna je opravdu vedle každého ze tří bodů
    expect(Math.abs(c.standAt(x, z) - sampleHeight(terrain, x, z)), `${x};${z}`).toBeLessThan(0.15); // nejvýš odstup chodníku
  });

  it('přechod u mostku na Kampu má pruhy jen na dlažbě modelu, ostatní přechody dlaždice zůstávají', () => {
    const { geo } = build(-2, 0);
    let near = 0, all = 0;
    for (const g of geo) if (g) for (let i = 0; i < g.road.length / 4; i++) {
      if (((g.road[i * 4 + 3] >> 8) & 15) !== KIND.zebra) continue;
      all++;
      if (Math.hypot(g.position[i * 3] + 939.6, g.position[i * 3 + 2] - 35.8) < 6) near++;
    }
    expect(near).toBe(0);
    // devět přechodů bez značení podle OSM se nekreslí, zbývají čtyři místa na Újezdě a v Karmelitské
    expect(all).toBeGreaterThan(30);
  });
});
