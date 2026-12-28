import { preparedTest } from '../lib/preparedTest';
import { tileNear } from '../lib/worldNear';
import { deepStrictEqual } from 'node:assert';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { sampleHeight, surfaceHeight } from '../../src/world/heightfield';
import { blendedHeight } from '../../src/world/regionHeight';
import { levelStreetGround, packLevels, plantingHeight, STREET_LEVELS, streetHeights, streetTops, unpackLevels, type StreetNode } from '../../src/world/streetLevels';
import { BufferAttribute, BufferGeometry } from 'three';
import { addCurbs } from '../../src/world/ultra/curbs';
import { BANK_CROWN, BANK_EDGE, buildRoadGround, KIND, STREET_FLOOR, type RoadTileInput } from '../../src/roads/roadGeometry';
import { raisedFaces } from '../../src/roads/raisedFaces';
import { bankPieces, BANK_CAP, inStrip } from '../../src/roads/bankWall';
import { RoadIndex } from '../../src/roads/workerRoads';
import { CUT_BLOCK, cutMask, inStreetCut, packCut, streetNear, unpackCut } from '../../src/world/streetCut';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { streetCover } from '../../tools/lib/street-cover';
import { streetGaps } from '../../tools/lib/street-gaps';
import { fitStartTerrain, fittedNodes } from '../../src/world/startTerrain';
import { decodeBase, decodeTerrain, decodeTile, tileFile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';

/** mřížka 10 m: svah stoupá napříč ulicí (osa z) o 5 m na 10 m, ulice vede podél x v z = 50 */
const slope = () => { const nx = 21, nz = 11, heights = new Float32Array(nx * nz); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) heights[j * nx + i] = (j - 5) * 5 + 20; return { x0: 0, z0: 0, cell: 10, nx, nz, heights }; };
const rect = { minX: 0, minZ: 0, maxX: 200, maxZ: 100 };
/** pod ulicí je rovina 20 m; nahoru do svahu se země zařízne, dolů zůstane */
const nodes: StreetNode[] = [4, 5, 6].flatMap((j) => Array.from({ length: 21 }, (_, i) => ({ i: j * 21 + i, y: 20, ground: j === 4 ? 15 : 20, raise: false })));
const mask: number[] = []; for (let x = 0; x <= 200; x++) for (let z = 40; z <= 60; z++) mask.push(x, z);
const levels = { upper: nodes, lower: [], under: new Set<number>(), low: new Set([9]), cut: cutMask(mask) };
const road = (id: number, t: string, z: number, w: number) => ({ id, t, w, p: Float32Array.of(20, z, 180, z) });
const input = (grid: ReturnType<typeof slope>, roads: unknown[]): RoadTileInput => ({ rect, roads, rails: [], way: () => undefined, junctions: new Map(), crossings: [], stops: [],
  height: (x: number, z: number) => surfaceHeight(grid, x, z), street: streetHeights(grid, rect, levels), grid }) as unknown as RoadTileInput;

// Skutečný terén sdílejí kontroly nábřeží i jejich okolí. Obě mřížky jsou po přípravě jen pro čtení.
function loadTerrain() {
  const grid = decodeTerrain(unpackTerrainSync(readFileSync('public/data/terrain.bin')));
  fitStartTerrain(grid, decodeBase(unpackWorldSync(readFileSync('public/data/world/base.bin'))));
  return grid;
}
const before = loadTerrain(), now = loadTerrain();
levelStreetGround(now);

describe('výška ulic na nábřeží', () => {
  it('uzly projdou zabalením na centimetr a i s velkou mezerou v indexu', () => {
    const list = [{ i: 3, y: -1.23, ground: -4.5, raise: false }, { i: 4, y: 12.34, ground: 12.34, raise: true }, { i: 200_000, y: 99.99, ground: 0, raise: false }];
    unpackLevels(packLevels(list)).forEach((n, k) => { expect(n.i).toBe(list[k].i); expect(n.y).toBeCloseTo(list[k].y, 2); expect(Math.abs(n.ground - list[k].ground)).toBeLessThan(0.011); expect(n.raise).toBe(list[k].raise); });
  });

  it('vozovka ve svahu leží napříč rovně, nad zemí ji nese zídka a kolize má stejnou výšku', () => {
    const grid = slope(); levelStreetGround(grid, levels);
    const geo = buildRoadGround(input(grid, [road(1, 'residential', 50, 12)])).filter((g) => !!g);
    let wall = 0;
    for (const g of geo) for (let k = 0; k < g.position.length / 3; k++) {
      const kind = (g.road[k * 4 + 3] >> 8) & 15, y = g.position[k * 3 + 1];
      if (kind === KIND.carriage) expect(Math.abs(y - 20.05)).toBeLessThan(0.05);
      if (kind === KIND.curb && y < 19) wall++;
    }
    expect(wall).toBeGreaterThan(4);
    // zídky se kreslí jen z přední strany: pod ulicí musí být vidět zvenku, nad ní z ulice
    let faces = 0, above = 0;
    for (const { position: P, index: I } of geo) for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3];
      if (Math.max(P[a + 1], P[b + 1], P[c + 1]) - Math.min(P[a + 1], P[b + 1], P[c + 1]) < 0.8) continue;
      if (Math.abs(P[a] - P[b]) + Math.abs(P[a] - P[c]) < 0.01) continue; // čelo volného konce
      const up = (P[a + 2] + P[b + 2] + P[c + 2]) / 3 > 50; if (up) above++; else faces++;
      expect((up ? -1 : 1) * ((P[b] - P[a]) * (P[c + 1] - P[a + 1]) - (P[b + 1] - P[a + 1]) * (P[c] - P[a])) * (P[a + 2] - 50)).toBeGreaterThan(0);
    }
    expect(faces).toBeGreaterThan(4); expect(above).toBeGreaterThan(4);
    const raised = raisedFaces(geo, grid)!;
    expect(raised.faces.length).toBeGreaterThan(0);
    for (let i = 1; i < raised.faces.length; i += 3) if (raised.faces[i] < 23) expect(raised.faces[i]).toBeCloseTo(20, 1); // výš jsou jen koruny zídek ve svahu
  });

  it('spodní cesta zůstane na zemi', () => {
    const grid = slope(); levelStreetGround(grid, levels);
    const geo = buildRoadGround(input(grid, [road(9, 'footway', 40, 2)])).filter((g) => !!g);
    for (const g of geo) for (let k = 0; k < g.position.length / 3; k++) expect(g.position[k * 3 + 1] - surfaceHeight(grid, g.position[k * 3], g.position[k * 3 + 2])).toBeLessThan(0.1);
  });

  it('země v datech nikde nepřečnívá ulici a data nesou zdroj ČÚZK', () => {
    const json = JSON.parse(readFileSync('src/data/streetLevels.json', 'utf8'));
    expect(json.source).toMatch(/ČÚZK, CC BY 4.0/);
    const terrain = now;
    // uzel, kterého se ulice dotkne jen okrajem, smí být výš; na samotné ulici ale zem nesmí prorazit povrch
    let worst = -9, count = 0;
    for (const [tx, tz] of [[-1, -2], [-2, -1], [0, -2], [-2, -2]]) {
      const street = streetHeights(terrain, { minX: tx * 500, minZ: tz * 500, maxX: tx * 500 + 500, maxZ: tz * 500 + 500 })!, tile = decodeTile(readFileSync(`public/data/world/t_${tx}_${tz}.bin`));
      for (const r of tile.roads) if (/^(nábřeží Edvarda Beneše)$/.test(r.name ?? '') && !r.bridge && !r.tunnel && r.w >= 6) for (let k = 0; k < r.p.length; k += 2) {
        const [x, z] = [r.p[k], r.p[k + 1]], y = street(r.id)?.(x, z);
        if (y === undefined || Math.floor(x / 500) !== tx || Math.floor(z / 500) !== tz) continue;
        count++; worst = Math.max(worst, surfaceHeight(terrain, x, z) - y);
      }
    }
    expect(count).toBeGreaterThan(60); expect(worst).toBeLessThan(0.05);
  });

  preparedTest('data jsou spočtená ze stejného terénu, jaký má svět; po přestavbě terrain.bin pusť tools/build-street-levels.ts', 2, function* () {
    const { terrain } = JSON.parse(readFileSync('src/data/streetLevels.json', 'utf8'));
    expect(terrain).toBe(createHash('sha256').update(readFileSync('public/data/terrain.bin')).digest('hex'));
    const raw = decodeTerrain(unpackTerrainSync(readFileSync('public/data/terrain.bin')));
    yield;
    const own = fittedNodes(raw);
    yield;
    // ústí tunelů, předpolí mostu a kolejiště si nechají svou výšku a ulice na ni navazuje
    expect(own.size).toBeGreaterThan(200);
    // mřížka země se nemění, ulice má jen vlastní uzly a zářez
    deepStrictEqual(now.heights, before.heights);
    for (const { i, y } of STREET_LEVELS.upper) if (own.has(i)) expect(Math.abs(y - now.heights[i])).toBeLessThan(0.05);
  });

  it('výška pod jednou cestou odpovídá povrchu ulice a cesta pod zdí ji nedostane', () => {
    const grid = slope(); levelStreetGround(grid, levels);
    const top = streetTops(grid, levels), street = streetHeights(grid, rect, levels)!(1)!;
    for (let x = 3; x < 200; x += 7) for (let z = 41; z < 60; z += 3) expect(top(1, x, z)).toBeCloseTo(street(x, z), 5);
    expect(top(9, 100, 50)).toBeUndefined(); expect(top(1, 100, 85)).toBeUndefined(); expect(top(1, -50, 50)).toBeUndefined();
  });

  it('chodník vybraných nábřeží je vždy v dosahu nápovědy, se kterou se chodec ptá na výšku', () => {
    const terrain = now;
    const top = streetTops(terrain);
    let count = 0, high = 0;
    for (const [tx, tz] of [[-1, -2], [-2, -1], [0, -2], [-2, -2], [-1, 3]]) {
      const street = streetHeights(terrain, { minX: tx * 500, minZ: tz * 500, maxX: tx * 500 + 500, maxZ: tz * 500 + 500 })!;
      for (const r of decodeTile(readFileSync(`public/data/world/t_${tx}_${tz}.bin`)).roads) {
        const h = !r.bridge && !r.tunnel && street(r.id);
        if (h) for (let k = 0; k < r.p.length; k += 2) {
          const [x, z] = [r.p[k], r.p[k + 1]], ground = surfaceHeight(terrain, x, z), y = h(x, z);
          if (Math.floor(x / 500) !== tx || Math.floor(z / 500) !== tz) continue;
          count++; if (y - ground > 1.7) high++;
          expect(y - Math.max(ground, top(r.id, x, z) ?? -Infinity), `${r.id} @ ${x}, ${z}`).toBeLessThan(0.05);
        }
      }
    }
    expect(count).toBeGreaterThan(300); expect(high).toBeGreaterThan(5);
  });

  it('strom na chodníku stojí na ulici, dál od ní na zemi', () => {
    const grid = slope(); levelStreetGround(grid, levels);
    const ground = (x: number, z: number) => surfaceHeight(grid, x, z), at = plantingHeight(grid, [road(1, 'residential', 50, 12)], rect, ground, levels);
    expect(at(100, 42)).toBeCloseTo(20); expect(ground(100, 42)).toBeLessThan(17); expect(at(100, 30)).toBe(ground(100, 30)); expect(ground(100, 30)).toBeCloseTo(10);
    expect(plantingHeight(grid, [road(9, 'residential', 50, 12)], rect, ground, levels)).toBe(ground);
  });

  it('mřížka úseků pod stromy dává totéž co průchod všemi úseky (lomené a křížící se ulice)', () => {
    const grid = slope(); levelStreetGround(grid, levels);
    const ground = (x: number, z: number) => surfaceHeight(grid, x, z), street = streetHeights(grid, rect, levels)!;
    let seed = 7;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const roads = Array.from({ length: 12 }, (_, i) => ({ id: 1, p: new Float32Array(Array.from({ length: 10 }, () => rnd() * 160 - 20)), w: 3 + i }));
    const at = plantingHeight(grid, roads, rect, ground, levels);
    let raised = 0;
    for (let n = 0; n < 4000; n++) {
      const x = rnd() * 200 - 40, z = rnd() * 200 - 40;
      let want = ground(x, z);
      for (const { id, p, w } of roads) for (let k = 0; k + 3 < p.length; k += 2) {
        const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], u = Math.max(0, Math.min(1, ((x - p[k]) * dx + (z - p[k + 1]) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(p[k] + dx * u - x, p[k + 1] + dz * u - z) < w / 2 + 2.5) { want = Math.max(want, street(id)!(x, z)); break; }
      }
      if (want !== ground(x, z)) raised++;
      expect(at(x, z), `${x}, ${z}`).toBe(want);
    }
    expect(raised).toBeGreaterThan(100);
  });

  it('za mostem ulice začíná ve výšce mostovky a do konce náběhu klesne na svou', () => {
    const grid = slope(), h = streetHeights(grid, rect, { ...levels, joins: [[60, 50, 1, 0, 20.4, 15, 9]] })!(1)!;
    expect(h(60, 50)).toBeCloseTo(20.4); expect(h(60, 56)).toBeCloseTo(20.4); expect(h(75, 50)).toBeCloseTo(20); expect(h(90, 50)).toBeCloseTo(20);
    for (let x = 60; x < 80; x += 0.5) expect(Math.abs(h(x + 0.5, 50) - h(x, 50))).toBeLessThan(0.025);
  });

  it('maska zářezu přežije zabalení a čte se lineárně jako v shaderu', () => {
    const m = cutMask([5, 7, 6, 7, 40, 70])!, c = { ...unpackCut(packCut(m))!, grid: slope() };
    expect(inStreetCut(c, 5.5, 7)).toBe(true); expect(inStreetCut(c, 5.5, 7.4)).toBe(true); expect(inStreetCut(c, 5.5, 7.6)).toBe(false);
    expect(inStreetCut(c, 40.2, 69.8)).toBe(true); expect(inStreetCut(c, 41, 70)).toBe(false); expect(inStreetCut(c, -500, 1e6)).toBe(false);
    expect(cutMask([])).toBeNull(); expect(unpackCut(packCut(null))).toBeNull();
  });

  it('svah nad ulicí nese zídka až k zemi, cesta ve stejné úrovni ji přeruší', () => {
    const p = [0, 0, 60, 0], flat = () => 10, slopeUp = (_: number, z: number) => z < 0 ? 10 - z * 0.5 : 10, box = { minX: 0, minZ: -50, maxX: 60, maxZ: 50 };
    const walls = bankPieces([{ id: 1, p, left: 6, right: 6, h: flat }], [], box, slopeUp);
    expect(walls.length).toBe(20);
    for (const w of walls) { expect(w.az).toBeCloseTo(-6); expect(w.nz).toBeCloseTo(-1); expect(w.top).toBeCloseTo(10 + (6 + BANK_CAP) * 0.5 + 0.1); expect(w.foot).toBeLessThan(10); }
    const open = bankPieces([{ id: 1, p, left: 6, right: 6, h: flat }], [{ p: [30, 0, 30, -40], w: 4, h: flat }], box, slopeUp);
    expect(open.every((w) => Math.abs((w.ax + w.bx) / 2 - 30) > 2)).toBe(true); expect(open.reduce((s, w) => s + Math.hypot(w.bx - w.ax, w.bz - w.az), 0)).toBeLessThan(58);
  });

  it('v ústí jiné ulice nebo pěšiny končí zídka na jejím kraji a neleží napříč přes ni', () => {
    const flat = () => 10, slopeUp = (_: number, z: number) => z < 0 ? 10 - z * 0.5 : 10, box = { minX: 0, minZ: -50, maxX: 60, maxZ: 50 };
    // pěšina 2,5 m široká vychází z ulice šikmo, kraj ústí nepadne na hranici dílu
    const street = { id: 1, p: [0, 0, 60, 0], left: 6, right: 6, h: flat }, path = { id: 2, p: [31, -3, 24, -40], left: 1.25, right: 1.25, h: flat };
    const along = bankPieces([street, path], [], box, slopeUp).filter((w) => Math.abs(w.az + 6) < 0.01 && Math.abs(w.bz + 6) < 0.01);
    for (const w of along) for (let k = 0; k <= 10; k++) for (const d of [BANK_CAP / 2, BANK_CAP]) expect(inStrip(path, w.ax + (w.bx - w.ax) * k / 10 + w.nx * d, w.az + (w.bz - w.az) * k / 10 + w.nz * d, -0.05)).toBe(false);
    // otvor je širší než ústí nejvýš o vynechaný krátký zbytek na každé straně a žádný takový zbytek nezůstal
    expect(along.reduce((n, w) => n + Math.hypot(w.bx - w.ax, w.bz - w.az), 0)).toBeGreaterThan(60 - 3.2 - 2 * 1.2);
    for (const w of along) expect(Math.hypot(w.bx - w.ax, w.bz - w.az)).toBeGreaterThan(1.2);
  });

  it('kde svah ulici sotva převyšuje, je místo zídky dlážděný okraj a zídka z něj plynule vyroste', () => {
    // země nad ulicí stoupá podél ní z 0 na 1,2 m
    const p = [0, 0, 60, 0], land = (x: number, z: number) => z < -5 ? 10 + x * 0.02 : 10, box = { minX: 0, minZ: -50, maxX: 60, maxZ: 50 };
    const all = bankPieces([{ id: 1, p, left: 6, right: 6, h: () => 10 }], [], box, land), rise = (w: typeof all[number]) => Math.max(w.ax, w.bx) * 0.02;
    expect(all.some((w) => w.low)).toBe(true); expect(all.some((w) => !w.low)).toBe(true);
    for (const w of all) {
      if (Math.abs(rise(w) - 0.3) > 0.01) expect(!!w.low, `${rise(w)}`).toBe(rise(w) < 0.3);
      // okraj začíná u chodníku a končí těsně nad zemí
      if (w.low) for (const [x, top, back] of [[w.ax, w.top, w.back], [w.bx, w.topB, w.backB]]) { expect(top).toBeCloseTo(10.1); expect(back - land(x, -7)).toBeGreaterThan(0); expect(back - land(x, -7)).toBeLessThan(0.08); }
      else if (Math.min(w.ax, w.bx) * 0.02 > 0.4) { expect(w.top).toBeCloseTo(w.back); expect(w.mid).toBeCloseTo(w.back); }
    }
    // koruna sousedních dílů na sebe navazuje
    const at = new Map<string, number>();
    for (const w of all) for (const [x, y] of [[w.ax, w.top], [w.bx, w.topB]]) { const k = x.toFixed(2), q = at.get(k); if (q !== undefined) expect(y).toBeCloseTo(q); at.set(k, y); }
  });

  it('zídka stojí jen u zářezu, u schodů končí přesně na jejich kraji a její koruna neklesne pod svah', () => {
    const p = [0, 0, 60, 0], flat = () => 10, land = (_: number, z: number) => z < 0 ? 10 - z * 0.5 : 10, box = { minX: 0, minZ: -50, maxX: 60, maxZ: 50 };
    const nodes: number[] = []; for (let x = 0; x <= 30; x++) for (let z = -8; z <= 0; z++) nodes.push(x, z);
    const cut = { ...cutMask(nodes)!, grid: slope() }, street = { id: 1, p, left: 6, right: 6, h: flat };
    const walls = bankPieces([street], [], box, land, [], cut);
    expect(walls.length).toBeGreaterThan(9); for (const w of walls) expect(Math.min(w.ax, w.bx)).toBeLessThan(31);
    // schody 2 m široké v x = 15 vedou zářezem nahoru do svahu
    const steps = { id: 2, p: [15, -6, 15, -30], left: 1, right: 1, h: (_: number, z: number) => 10 + (-6 - z) * 0.2, dig: true };
    const open = bankPieces([street, steps], [], box, land, [], cut).filter((w) => Math.abs(w.nz) > 0.9);
    const ends = open.flatMap((w) => [w.ax, w.bx]).filter((x) => Math.abs(x - 15) < 2).map((x) => Math.abs(x - 15));
    expect(ends.length).toBeGreaterThan(1); expect(Math.min(...ends)).toBeCloseTo(1, 1);
    for (const w of open) expect(w.top).toBeGreaterThan(10 + 6 * 0.5);
  });

  it('kamenná zeď má spáry v metrech, díly na sebe navazují a koruna je oddělená od líce', () => {
    const grid = { ...slope(), cut: undefined as unknown }; levelStreetGround(grid as never, { ...levels, upper: nodes.map((n) => ({ ...n, y: 18, ground: 17 })) });
    const geo = buildRoadGround({ ...input(grid as never, [road(1, 'residential', 50, 12)]), street: () => () => 18 } as never).filter((g) => !!g);
    let faces = 0, tops = 0;
    for (const { position: P, index: I, road: R } of geo) for (let t = 0; t < I.length; t += 3) {
      const code = R[I[t] * 4 + 3]; if (((code >> 8) & 15) !== KIND.curb || (code & 7) !== BANK_CROWN) continue;
      expect(code & 8).toBe(8);
      const v = [0, 1, 2].map((k) => { const i = I[t + k]; return { x: P[i * 3], y: P[i * 3 + 1], u: R[i * 4], v: R[i * 4 + 1] }; });
      if (v.every((q) => q.u >= 0)) { tops++; continue; }
      expect(v.every((q) => q.u <= -1)).toBe(true); faces++;
      if (v.every((q) => q.u > -9)) for (const q of v.slice(1)) if (Math.abs(q.x - v[0].x) > 0.1) expect(Math.abs(q.v - v[0].v)).toBeCloseTo(Math.abs(q.x - v[0].x), 1);
    }
    expect(faces).toBeGreaterThan(20); expect(tops).toBeGreaterThan(10);
  });
});

/** skutečná data: srovnaná ulice nesmí pohnout s ničím vedle sebe */
describe('okolí srovnaných ulic', () => {
  const TILES = [[-2, -1], [-2, -2], [-1, -2], [0, -2], [1, -2], [-2, 2], [-2, 3], [-1, 2], [-1, 3]];
  const tileCache = new Map<string, ReturnType<typeof decodeTile> | null>();
  const getOptionalTile = (tx: number, tz: number) => {
    const k = `${tx},${tz}`, file = `public/data/world/${tileFile(tx, tz)}`;
    let t = tileCache.get(k);
    if (t === undefined) tileCache.set(k, t = existsSync(file) ? decodeTile(readFileSync(file)) : null);
    return t;
  };
  const getTile = (tx: number, tz: number) => {
    const t = getOptionalTile(tx, tz);
    if (!t) throw new Error(`Dlaždice ${tx},${tz} chybí`);
    return t;
  };
  let sharedRoadIndex: RoadIndex | undefined;
  const getRoadIndex = () => sharedRoadIndex ??= new RoadIndex(readRoads('public/data/roads.bin'));
  const parts = TILES.flatMap(([tx, tz]) => { const h = streetHeights(now, { minX: tx * 500, minZ: tz * 500, maxX: tx * 500 + 500, maxZ: tz * 500 + 500 }); return getTile(tx, tz).roads.filter((r) => !r.bridge && !r.tunnel).map((r) => ({ r, at: h?.(r.id) ?? ((x: number, z: number) => surfaceHeight(now, x, z)) })); });
  // Sdílený index silnic a dlaždice pro kontroly okolí; při samostatném spuštění jednoho testu se vybuduje jen jednou.
  beforeAll(() => {
    getRoadIndex();
    getTile(-2, -1);
  });

  describe('nakreslené ulice kolem zářezu', () => {
    // Stavba dlaždic je většina práce obou kontrol: každá se postaví jednou, ve vlastním kroku před nimi.
    const at = (from: number, blocks: number) => { const out: number[] = []; for (let t = Math.floor(from / 500); t * 500 < from + blocks * CUT_BLOCK; t++) out.push(t); return out; };
    const { x0, z0, bx, bz } = now.cut!, built = new Map<string, ReturnType<RoadIndex['build']>>();
    const tile = getOptionalTile;
    const tileGeo = (x: number, z: number) => { const g = built.get(`${x},${z}`); if (!g) throw new Error(`Dlaždice ${x},${z} není připravená`); return g; };
    const drawn = { build: (own: { tx: number; tz: number }) => tileGeo(own.tx, own.tz) } as unknown as RoadIndex;
    let index: RoadIndex;
    beforeAll(() => { index = getRoadIndex(); });
    for (const x of at(x0, bx)) for (const z of at(z0, bz)) beforeAll(async () => {
      await setImmediate(); // mezi dlaždicemi se vyřídí zprávy Vitestu
      const own = tile(x, z);
      if (own) built.set(`${x},${z}`, index.build(own, now, undefined, [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => i || j ? tile(x + i, z + j)?.rails ?? [] : []))));
    });

    it('zem chybí jen tam, kde ji zakryje nakreslená ulice nebo zídka, a nad ulici téměř nevyčnívá', async () => {
      // První setImmediate může proběhnout ještě v témže kole smyčky.
      // Před nedělitelným streetCover musí proběhnout i příjem zpráv Vitestu.
      await setImmediate();
      await setImmediate();
      const { area, holes, pokes, under, banks } = streetCover(now, drawn);
      await setImmediate();
      expect(area).toBeGreaterThan(5000); expect(banks).toBeGreaterThan(450);
      expect(holes).toEqual([]);
      // postava ani podlaha zářezu nestojí výš než nakreslená cesta
      expect(under.filter((p) => p.over > 0.02)).toEqual([]);
      expect(pokes.length / 4).toBeLessThan(40); // m² z asi 60 000 m² ulic, u křížení se stezkami
    }, 60_000);

    it('z ulice ani ze schodů u opěrné zdi není nikde vidět pod zem', async () => {
      // schody do Letné, rampy pod Letnou, zeď u Štefánikova mostu, chodník u Kosárkova nábřeží, Palackého náměstí
      for (const [x, z] of [[320, -900], [375, -905], [440, -930], [190, -870], [-740, -555], [-520, -665], [-490, 1560]]) {
        await setImmediate();
        const geo = [...new Set([-26, 58].flatMap((a) => [-26, 58].map((b) => `${Math.floor((x + a) / 500)},${Math.floor((z + b) / 500)}`)))].flatMap((k) => { const [a, b] = k.split(',').map(Number); return tileGeo(a, b); });
        const { gaps, rays } = streetGaps(geo, now, { x0: x, z0: z, x1: x + 32, z1: z + 32 });
        expect(rays).toBeGreaterThan(1000); expect(gaps.slice(0, 3), `${x};${z}`).toEqual([]);
        if (x === 375) { // bez zdí by je test našel
          const bare = geo.map((g) => g && { ...g, index: g.index.filter((_, i) => ((g.road[g.index[i - i % 3] * 4 + 3] >> 8) & 15) !== KIND.curb) });
          expect(streetGaps(bare as typeof geo, now, { x0: x, z0: z, x1: x + 32, z1: z + 32 }).gaps.length).toBeGreaterThan(50);
        }
      }
    }, 60_000);
  });

  it('u odbočky na Klárově přechází zvýšený chodník do svahu bez kamenné koruny', () => {
    const index = getRoadIndex();
    const geo = index.build(getTile(-2, -1), now);
    let paving = 0;
    for (const g of geo) if (g) for (const i of g.index) {
      if (Math.hypot(g.position[3*i] + 845, g.position[3*i+2] + 445) > 2.5) continue;
      const code = g.road[4*i+3];
      if (code >> 8 === KIND.sidewalk && (code & 7) === BANK_EDGE) paving++;
      expect(code >> 8 === KIND.curb && (code & 7) === BANK_CROWN).toBe(false);
    }
    expect(paving).toBeGreaterThan(0);
  });

  describe('vjezd na Klárově', () => {
    let index: RoadIndex, tile: ReturnType<typeof decodeTile>;
    beforeAll(() => {
      index = getRoadIndex();
      tile = tileNear(getTile(-2, -2), -724, -531.5);
    }, 5000);

    preparedTest('navazuje bez schodu na kostky vedle asfaltu', 1, function* () {
      const geo = index.build(tile, now);
      yield;
      let stones = 0, asphalt = 0;
      for (const g of geo) if (g) for (const i of g.index) {
        const x = g.position[3*i], z = g.position[3*i+2], code = g.road[4*i+3];
        if (code >> 8 === KIND.sidewalk && (code & 7) === BANK_EDGE && Math.hypot(x + 724, z + 531.5) < 0.6) {
          expect(code & 128).toBe(128);
          stones++;
        }
        if (code >> 8 === KIND.carriage && Math.hypot(x + 719.34, z + 529.69) < 0.1) {
          expect(g.mask[i]).toBe(0);
          asphalt++;
        }
      }
      expect(stones).toBeGreaterThan(0);
      expect(asphalt).toBeGreaterThan(0);
    });
  });

  it('podlaha pod ulicí v zářezu nemění obrubníky ani volné konce cest v Ultra', () => {
    const index = getRoadIndex();
    let floor = 0;
    for (const [x, z] of [[0, -2], [-2, -1]]) {
      const geo = index.build(getTile(x, z), now).filter((g) => !!g);
      const curbs = (skip: boolean) => {
        const list = geo.map((g) => {
          const b = new BufferGeometry(), I = g.index.filter((_, i) => !skip || g.road[g.index[i - i % 3] * 4 + 3] !== STREET_FLOOR);
          if (skip) floor += g.index.length - I.length;
          b.setAttribute('position', new BufferAttribute(g.position, 3)); b.setAttribute('aRoad', new BufferAttribute(g.road, 4)); b.setIndex(new BufferAttribute(I, 1));
          return b;
        });
        addCurbs(list); return list.map((b) => b.getAttribute('aCurb').array);
      };
      const all = curbs(false), bare = curbs(true);
      let moved = 0; all.forEach((a, k) => { for (let i = 0; i < a.length; i++) if (a[i] !== bare[k][i]) moved++; });
      expect(moved, `${x};${z}`).toBe(0);
    }
    expect(floor).toBeGreaterThan(100);
  }, 60_000);

  it('povrch mimo ulici je stejný jako před srovnáním', () => {
    deepStrictEqual(now.heights, before.heights);
    const { cut } = now; let moved = 0;
    for (let x = cut!.x0; x < cut!.x0 + cut!.bx * 32; x += 3) for (let z = cut!.z0; z < cut!.z0 + cut!.bz * 32; z += 3) if (!inStreetCut(cut!, x, z) && surfaceHeight(now, x, z) !== surfaceHeight(before, x, z)) moved++;
    expect(moved).toBe(0);
  });

  it('zem pro kolize, domy a stromy je mimo srovnané ulice stejná jako dřív, u nich leží na nakreslených trojúhelnících, a načtení okolí s ní nepohne', () => {
    const { cut } = now, far = { x0: -50000, z0: -50000, cell: 100000, nx: 2, nz: 2, heights: Float32Array.of(50, 50, 50, 50), waterLevelAsl: 0 };
    let inside = 0, outside = 0, wrong = 0;
    const check = (x: number, z: number) => {
      const y = sampleHeight(now, x, z), near = inStreetCut(cut!, x, z) ? 1 : streetNear(cut, x, z), a = sampleHeight(before, x, z), b = surfaceHeight(now, x, z);
      if (near === 1) inside++; else if (!near) outside++;
      if (blendedHeight(now, null, x, z) !== y || blendedHeight(now, far, x, z) !== y || (near === 1 ? y !== b : !near ? y !== a : Math.abs(a + (b - a) * near - y) > 1e-6)) wrong++;
    };
    for (let x = cut!.x0; x < cut!.x0 + cut!.bx * 32; x += 3.3) for (let z = cut!.z0; z < cut!.z0 + cut!.bz * 32; z += 3.3) check(x, z);
    for (let x = -4400; x < 4400; x += 47.3) for (let z = -3900; z < 3900; z += 47.3) check(x, z);
    expect(inside).toBeGreaterThan(500); expect(outside).toBeGreaterThan(10_000);
    expect(wrong).toBe(0);
  });

  it('na nábřeží Kapitána Jaroše, kde úprava končí, není vozovka strmější než před ní', () => {
    const steepest = (at: (x: number, z: number) => number, p: ArrayLike<number>) => { let m = 0; for (let k = 0; k + 3 < p.length; k += 2) { const l = Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]), dx = (p[k + 2] - p[k]) / l, dz = (p[k + 3] - p[k + 1]) / l; for (let s = 0; s + 4 <= l; s++) { const x = p[k] + dx * s, z = p[k + 1] + dz * s; if (x > 440 && x < 580) m = Math.max(m, Math.abs(at(x + dx * 4, z + dz * 4) - at(x, z)) / 4); } } return m; };
    const end = new Map<number, [number, number]>();
    for (const { r, at } of parts) if (r.name === 'nábřeží Kapitána Jaroše') { const o = end.get(r.id) ?? [0, 0]; end.set(r.id, [Math.max(o[0], steepest((x, z) => surfaceHeight(before, x, z), r.p)), Math.max(o[1], steepest(at, r.p))]); }
    expect([...end.keys()]).toEqual(expect.arrayContaining([106516486, 135704733, 1330732404]));
    for (const [id, [was, is]] of end) expect(is, `${id}: dřív ${(was * 100).toFixed(1)} %`).toBeLessThanOrEqual(Math.max(was, 0.07) + 0.002);
  });

  it('stezky dál od ulice leží, kde ležely', () => {
    // stezka se smí pohnout jen u napojení na ulici; celé cesty, které k ulici patří, mají její výšku
    const far = new Set<number>();
    const names = /^nábřeží Edvarda Beneše$|^Palackého náměstí$|^Rašínovo nábřeží$|^Janáčkovo nábřeží$|^nábřeží Kapitána Jaroše$/, axes = parts.filter(({ r }) => names.test(r.name ?? '')).map(({ r }) => r.p);
    const gap = (x: number, z: number) => { let d = Infinity; for (const p of axes) for (let k = 0; k + 3 < p.length; k += 2) { const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], u = Math.max(0, Math.min(1, ((x - p[k]) * dx + (z - p[k + 1]) * dz) / (dx * dx + dz * dz || 1))); d = Math.min(d, Math.hypot(p[k] + dx * u - x, p[k + 1] + dz * u - z)); } return d; };
    for (const { r, at } of parts) for (let k = 0; k < r.p.length; k += 2) if (Math.abs(at(r.p[k], r.p[k + 1]) - surfaceHeight(before, r.p[k], r.p[k + 1])) > 0.3 && gap(r.p[k], r.p[k + 1]) > 30) far.add(r.id);
    expect([...far].sort((a, b) => a - b)).toEqual([]);
    // Letenská stráň, náplavka na Výtoni a cesta pod Mánesovým mostem (nálezy revize)
    for (const id of [1025620292, 133363533, 25401439, 27119873, 25401474, 373891161, 1150751902]) for (const { r, at } of parts) if (r.id === id) for (let k = 0; k < r.p.length; k += 2) expect(Math.abs(at(r.p[k], r.p[k + 1]) - surfaceHeight(before, r.p[k], r.p[k + 1])), `${id}`).toBeLessThan(0.3);
  });

  it('žádná cesta na okraji zářezu nespadne svisle, pět k ulici vede zářezem', () => {
    // schody pod Letnou u Štefánikova mostu a dvě stezky, slepý vjezd na Klárově: zem je u jejich dolního konce výš než ulice
    expect([...STREET_LEVELS.dig!]).toEqual([26427951, 39481031, 39481034, 61972845, 1323205500]);
    const falls: string[] = [];
    for (const { r, at } of parts) for (let k = 0, last = NaN; k + 3 < r.p.length; k += 2) {
      const n = Math.ceil(Math.hypot(r.p[k + 2] - r.p[k], r.p[k + 3] - r.p[k + 1]) * 2);
      for (let i = 0; i <= n; i++) { const x = r.p[k] + (r.p[k + 2] - r.p[k]) * i / n, z = r.p[k + 1] + (r.p[k + 3] - r.p[k + 1]) * i / n, y = at(x, z); if (Math.abs(y - last) > 0.8) falls.push(`${r.id} ${x.toFixed(0)};${z.toFixed(0)}`); last = y; }
    }
    expect(falls).toEqual([]);
  });

  it('cesty se společným uzlem v něm mají stejnou výšku', () => {
    const nodes = new Map<string, { id: number; y: number }[]>();
    for (const { r, at } of parts) if (r.t !== 'steps') for (let k = 0; k < r.p.length; k += 2) { const key = `${r.p[k].toFixed(1)},${r.p[k + 1].toFixed(1)}`; nodes.set(key, [...nodes.get(key) ?? [], { id: r.id, y: at(r.p[k], r.p[k + 1]) }]); }
    const steps = [...nodes].filter(([, l]) => Math.max(...l.map((q) => q.y)) - Math.min(...l.map((q) => q.y)) > 0.26).map(([k, l]) => `${k}: ${[...new Set(l.map((q) => q.id))].join(' ')}`);
    expect(nodes.size).toBeGreaterThan(1000); expect(steps).toEqual([]);
  });
});
