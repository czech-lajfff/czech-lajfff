import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { bareShore, embankmentField, fitQuays, openEdges } from '../../src/world/embankment';
import { between, quayProfile, type Span, type Vertex } from '../../src/world/promenades';
import { CROWN_ABOVE, quayRuns } from '../../src/world/quayCrown';
import { quayAt } from '../../src/world/quayCut';
import { pointInRing } from '../../src/core/util';
import { sampleHeight } from '../../src/world/heightfield';
import { Bridges } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { fitSmichovQuayTerrain } from '../../src/world/smichovQuayProfile';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (f: string) => readFileSync('public/data/' + f);
const world = decodeBase(read('world/base.bin')), data = decodeTerrain(read('terrain.bin'));
const mask = new RiverMask(world.water, readRiver(), world.bbox);
fitSmichovQuayTerrain(data);
const before = { ...data, heights: data.heights.slice() };
const { river, tiles, crown } = fitQuays(data, world.water, world.bridges);
const terrain = new Terrain(data, world.bbox, mask, 1), bridges = new Bridges(world, terrain);
const walls = [...tiles.values()].flat(), runs = quayRuns(walls);
const field = embankmentField(river!, tiles, (x, z) => terrain.waterLevelNear(x, z, 16), bridges, crown)!;
const point = (v: Vertex, d: number): [number, number] => [v.x + v.nx * d, v.z + v.nz * d];
const level = (v: Vertex) => terrain.waterLevelAt(...point(v, -5));
/** koruna u ulice, jak se kreslí, a výška souše tamtéž na mainu */
const top = (v: Vertex, w: number) => Math.max(level(v) + 1.35, crown(v.s, w) + CROWN_ABOVE);
const main = (v: Vertex, w: number) => Math.max(level(v) + 1.35, sampleHeight(before, ...point(v, quayProfile(v, w).back)) + CROWN_ABOVE);
const joins = runs.slice(1).flatMap((run, i) => {
  const last = runs[i][runs[i].length - 1];
  return run[0].a.s - last.b.s < 0.01 ? [{ last, first: run[0] }] : [];
});
const ends = runs.flatMap((run) => [{ v: run[0].a, w: run[0].width ?? 0 }, { v: run[run.length - 1].b, w: run[0].width ?? 0 }]);
const near = (v: Vertex) => `${v.x.toFixed(0)}, ${v.z.toFixed(0)}`;

// plochy trojúhelníků, ze kterých je terén i pole řezu: obě možné úhlopříčky
const planes = (at: (x: number, z: number) => number, x: number, z: number): number[] => {
  const u = (x - data.x0) / data.cell, w = (z - data.z0) / data.cell, i = Math.floor(u), j = Math.floor(w), a = u - i, b = w - j;
  const n = (di: number, dj: number) => at(data.x0 + (i + di) * data.cell, data.z0 + (j + dj) * data.cell), A = n(0, 0), B = n(1, 0), C = n(0, 1), D = n(1, 1);
  return [a + b < 1 ? A + (B - A) * a + (C - A) * b : D + (C - D) * (1 - a) + (B - D) * (1 - b), a > b ? A + (B - A) * a + (D - B) * b : A + (D - C) * a + (C - A) * b];
};

describe('konce nábřežních zdí a přechody na náplavku ve skutečných datech', () => {
  it('na každém přechodu a konci klesne koruna na výšku souše', () => {
    console.log(`přechody zeď–náplavka: ${joins.length} (${joins.map(({ first }) => near(first.a)).join('; ')}), volné konce: ${ends.length - 2 * joins.length}`);
    expect(joins.length).toBeGreaterThan(0);
    const joined = (v: Vertex) => joins.some(({ first }) => Math.abs(first.a.s - v.s) < 0.01);
    for (const { v, w } of ends) {
      expect(top(v, w) - main(v, w), near(v)).toBeGreaterThan(-0.01);
      if (joined(v)) expect(top(v, w) - main(v, w), near(v)).toBeLessThan(0.01);
      // volný konec leží na zemi: trávník nevystoupí nad korunu
      else for (let d = quayProfile(v, w).front; d < quayProfile(v, w).back; d++) expect(sampleHeight(data, ...point(v, d)) - top(v, w), `${near(v)} +${d}`).toBeLessThan(0.1);
    }
    // schod mezi náplavkou a zdí proto není vyšší než dřív
    for (const { last, first } of joins) {
      const a = last.width ?? 0, b = first.width ?? 0;
      expect(Math.abs(top(last.b, a) - top(first.a, b)), near(first.a)).toBeLessThanOrEqual(Math.abs(main(last.b, a) - main(first.a, b)) + 0.01);
    }
  });
  it('koruna klesá plynule a zůstane nad hladinou', () => {
    for (const run of runs) for (const { a, b, width = 0 } of run) {
      expect(top(a, width) - level(a), near(a)).toBeGreaterThanOrEqual(1.35 - 1e-6);
      expect(Math.abs(crown(b.s, width) - crown(a.s, width)) / (b.s - a.s), near(a)).toBeLessThan(0.6);
    }
  });
  it('cesta za zdí u Výtoně nespadne do rýhy', () => {
    for (const { a, width } of walls) if (!width && a.z > 2300 && a.z < 2380 && a.x > -480) for (const d of [7, 9, 11, 13])
      expect(top(a, 0) - sampleHeight(data, ...point(a, d)), `${near(a)} +${d}`).toBeLessThan(0.3);
  });
  it('náplavku terén nezvedne', () => {
    for (const { last, first } of joins) for (const s of [last, first]) if (s.width) for (const d of [2, 6, 10]) {
      const v = s === last ? s.a : s.b, [x, z] = point(v, d);
      expect(sampleHeight(data, x, z) - sampleHeight(before, x, z), near(v)).toBeLessThan(0.35);
    }
  });
  it('u konců terén pod korunou zůstane', () => {
    for (const { v, w } of ends) for (const d of [2, 4, 6.5]) {
      const [x, z] = point(v, quayProfile(v, w).front + d);
      expect(quayAt(field, x, z), `${near(v)} +${d}`).toBeGreaterThan(-1);
    }
  });
  it('každá volná hrana koruny má čelo', () => {
    const bare = new Set<Span>(runs[0].slice(2, 4)), edges = openEdges(walls, (s) => !bare.has(s));
    for (const run of runs) {
      expect(edges.get(run[0])?.a, near(run[0].a)).toBe(true);
      expect(edges.get(run[run.length - 1])?.b, near(run[run.length - 1].b)).toBe(true);
    }
    // mezera pod nájezdem mostu
    expect(edges.get(runs[0][1])?.b).toBe(true);
    expect(edges.get(runs[0][4])?.a).toBe(true);
  });
  it('šev obrysu řeky zdí nepřehradí', () => {
    for (const { a, b } of walls) if (a.z > 2300 && a.x < -430) expect(b.x, near(a)).toBeGreaterThan(a.x);
  });
  it('přes úzký kanál se protější břeh nezvedne nad svou výšku', () => {
    let checked = 0;
    for (const { a } of bareShore(river!)) for (let dx = -6; dx <= 6; dx += 3) for (let dz = -6; dz <= 6; dz += 3) {
      const x = a.x + dx, z = a.z + dz, y = sampleHeight(data, x, z);
      if (y - sampleHeight(before, x, z) < 0.3 || y < terrain.waterLevelNear(x, z, 16) || quayAt(field, x, z) < 0) continue;
      let own = -Infinity;
      for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) own = Math.max(own, sampleHeight(before, x + i, z + j));
      expect(y - own, `${x.toFixed(0)}, ${z.toFixed(0)}`).toBeLessThan(0.2);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
    // ostrůvek za kanálem: dřív z něj trčel hřeben o půl metru vyšší než on sám
    expect(sampleHeight(data, -872, 1240)).toBeLessThan(4.45);
  });
  it('zvednutá ulice nepřehradí úzký kanál', () => {
    let checked = 0;
    for (const { a, width } of walls) if (!width && a.x < -870 && a.z > 1205 && a.z < 1243) for (const d of [-1.5, -3, -4.5]) {
      const [x, z] = point(a, d);
      expect(quayAt(field, x, z) < 0 || sampleHeight(data, x, z) < level(a), `${near(a)} ${d}`).toBe(true);
      checked++;
    }
    expect(checked).toBeGreaterThan(9);
  });
  it('země neprostupuje lícem holé zdi ani v ohybech a na koncích', () => {
    let through = 0, length = 0;
    for (const s of walls) {
      if (s.island || s.width) continue;
      const long = Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z), n = Math.max(1, Math.ceil(long));
      for (let i = 0; i < n; i++) {
        const v = between(s.a, s.b, (i + 0.5) / n), [x, z] = point(v, quayProfile(v, 0).front - 0.05);
        const land = planes((p, q) => sampleHeight(data, p, q), x, z), cut = planes((p, q) => quayAt(field, p, q), x, z);
        length += long / n;
        if (land.some((y, k) => cut[k] >= 0 && y > level(v) + 0.1)) through += long / n;
      }
    }
    console.log(`země prostupuje ${through.toFixed(0)} m holých zdí z ${length.toFixed(0)} m (zbytek pod mosty)`);
    expect(through).toBeLessThan(50);
  });
  it('řez neotevře díru za korunou, za náplavkou ani na protějším břehu', () => {
    const id = (x: number, z: number) => (Math.round(x) + 9000) * 20000 + Math.round(z) + 9000, covered = new Set<number>(), seen = new Set<number>();
    for (const s of walls) {
      const { back } = quayProfile(s.a, s.width ?? 0), far = s.island ? 1.8 : back, [ax, az] = point(s.a, back), [bx, bz] = point(s.b, back);
      const n = Math.ceil(2 * Math.max(Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z), Math.hypot(bx - ax, bz - az)));
      for (let i = 0; i <= n; i++) { const v = between(s.a, s.b, i / n); for (let d = -1; d <= far; d += 0.5) covered.add(id(...point(v, d))); }
    }
    const wet = (x: number, z: number) => pointInRing(x, z, river!.p) && !(river!.holes ?? []).some((h) => pointInRing(x, z, h));
    const holes: [number, number][] = [];
    for (const { a } of walls) for (let dx = -28; dx <= 28; dx++) for (let dz = -28; dz <= 28; dz++) {
      const x = Math.round(a.x) + dx, z = Math.round(a.z) + dz, k = id(x, z);
      if (seen.has(k) || covered.has(k)) continue;
      seen.add(k);
      if (planes((p, q) => quayAt(field, p, q), x, z).some((q) => q >= 0)) continue;
      if (Math.min(...planes((p, q) => sampleHeight(data, p, q), x, z)) > terrain.waterLevelNear(x, z, 16) + 0.1 && !wet(x, z)) holes.push([x, z]);
    }
    const around = (x: number, z: number) => holes.filter(([p, q]) => Math.hypot(p - x, q - z) < 25).length;
    console.log(`díry v zemi: ${holes.length} m², ostrůvek ${around(-870, 1240)}, za náplavkou ${around(350, -648)}`);
    expect(around(-870, 1240)).toBe(0);
    expect(around(350, -648)).toBe(0);
    expect(holes.length).toBeLessThan(25); // zbytek je na protějším břehu u (−855, 1270)
  });
});
