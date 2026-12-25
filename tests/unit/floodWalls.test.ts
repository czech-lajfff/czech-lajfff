import { describe, expect, it } from 'vitest';
import { CLEAR, floodCells, splitFlooded, waterNearHouses, type FloodCorner } from '../../src/world/floodWalls';
import { packStreet, PARTER_H, PARTER_TOP, parterOpenings, STREET_FLAG } from '../../src/world/facade';
import type { AreaRec } from '../../src/data/types';

const RUN = 15, EAVE = 9;
/** stěna podél osy x, voda před ní (z < 0) po danou délku, dno 1 m pod patou domu */
const cells = (level: number, wetTo = Infinity, solid = false) => floodCells({ from: 0, to: RUN, run: RUN, shop: false, solid, base: 0, nx: 0, nz: -1,
  point: (u) => [u, 0], ground: (_, z) => z < 0 ? -1 : 0, water: (x, z) => z < 0 && x < wetTo ? level : undefined });
const at = (u: number, v: number): FloodCorner => ({ x: u, y: v, z: 0, u, v, w: RUN, pack: 9 });
const wall = [at(0, -3), at(RUN, -3), at(RUN, EAVE), at(0, EAVE)];
const area = (p: FloodCorner[]) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a.u * b.v - b.u * a.v; }, 0) / 2;
const door = parterOpenings(RUN, false).findIndex((o) => o.y0 === 0);

describe('stěny domů ve vodě', () => {
  it('suchý dům se nezmění, odkrytá podezdívka je z kamene i tam, kde před ní voda není', () => {
    expect(floodCells({ from: 0, to: RUN, run: RUN, shop: false, solid: false, base: 0, nx: 0, nz: -1, point: (u) => [u, 0], ground: () => 0, water: () => undefined })).toEqual([]);
    for (const q of cells(1, 0)) expect(q.stone).toBeCloseTo(0.02);
    const parts = splitFlooded(wall, cells(1, 0));
    for (const p of parts) for (const c of p) if (c.y > 0.021) expect({ ...c, u: c.x }).toEqual(at(c.x, c.y));
    for (const p of parts.filter((q) => q[0].pack < 0)) for (const c of p) {
      expect(c.v).toBeCloseTo(c.y + 4); expect(c.v).toBeGreaterThan(0);
      expect(c.v).toBeLessThanOrEqual(Math.floor(-c.pack / STREET_FLAG) / 4);
    }
  });

  it('do 0,8 m nad hladinou není žádný otvor a u vody chybí dveře i výloha', () => {
    for (const shop of [false, true]) for (const level of [-0.8, -0.5, 0, 0.2, 0.41, 0.8, 2]) {
      const list = floodCells({ from: 0, to: RUN, run: RUN, shop, solid: false, base: 0, nx: 0, nz: -1,
        point: (u) => [u, 0], ground: (_, z) => z < 0 ? -1 : 0, water: (_, z) => z < 0 ? level : undefined });
      const openings = parterOpenings(RUN, false);
      for (const q of list) expect(q.house).toBe(shop ? RUN : undefined);
      expect(list.reduce((s, q) => s + q.u1 - q.u0, 0)).toBeCloseTo(RUN);
      for (const q of list) {
        if (q.plain > q.stone && q.as === undefined) continue; // hladká zeď
        const from = q.u0 + (q.as ?? 0), to = q.u1 + (q.as ?? 0);
        for (const o of openings) if (o.u1 > from + 0.01 && o.u0 < to - 0.01) {
          expect(o.y0).toBeGreaterThanOrEqual(level + CLEAR - 0.01);
          expect(o.y0).toBeGreaterThan(0);
        }
      }
    }
  });

  it('nad hlubokým korytem sahá kamenná zeď až ke dnu', () => {
    // břeh 3 m nad hladinou, dno 2,2 m pod ní; výškopis koryto nezná
    const list = floodCells({ from: 0, to: RUN, run: RUN, shop: false, solid: false, base: 0, nx: 0, nz: -1, point: (u) => [u, 0],
      ground: () => 0, bed: (_, z) => z < 0 ? -5.2 : 0, water: (_, z) => z < 0 ? -3 : undefined });
    expect(list).toHaveLength(parterOpenings(RUN, false).length);
    const parts = splitFlooded(wall, list);
    expect(Math.min(...parts.flat().map((c) => c.y))).toBeCloseTo(-5.5);
    expect(list.every((q) => q.foot !== undefined && q.foot < -5.2)).toBe(true);
    // pod patou domu je všude sokl z kamene, žádná holá omítka
    for (const p of parts) if (Math.max(...p.map((c) => c.y)) < 0.03) for (const c of p) expect(c.v > 0 && c.v <= Math.floor(-c.pack / STREET_FLAG) / 4).toBe(true);
    expect(list[door].as).toBeDefined();
  });

  it('nízká voda zakryje jen dveře, okna nad hladinou zůstanou', () => {
    const c = cells(0.2), plain = c.filter((q) => q.plain > q.stone);
    expect(c.length).toBe(parterOpenings(RUN, false).length);
    expect(plain).toHaveLength(1);
    expect(plain[0].plain).toBeCloseTo(PARTER_H); // i oblouk dveří (2,9 m)
    expect(c.indexOf(plain[0])).toBe(door);
    for (const q of c) expect(q.stone).toBeGreaterThanOrEqual(1);
    // místo dveří se opakuje sousední pole s oknem
    const openings = parterOpenings(RUN, false), middle = (plain[0].u0 + plain[0].u1) / 2 + plain[0].as!;
    expect(openings.find((o) => o.u0 < middle && o.u1 > middle)!.y0).toBeGreaterThan(0);
  });

  it('dveře vysoko nad vodou nahradí okno, sokl i ostatní pole zůstanou', () => {
    const high = floodCells({ from: 0, to: RUN, run: RUN, shop: false, solid: false, base: 0, nx: 0, nz: -1, point: (u) => [u, 0],
      ground: (_, z) => z < 0 ? -4 : 0, water: (_, z) => z < 0 ? -3 : undefined });
    expect(high.filter((q) => q.as !== undefined)).toHaveLength(1);
    expect(high[door].as).toBeDefined();
    const parts = splitFlooded(wall, high);
    // stěna je celá a sahá 0,3 m do dna, o 1,3 m níž než jinde
    expect(parts.reduce((s, p) => s + area(p.map((c) => ({ ...c, u: c.x, v: c.y }))), 0)).toBeCloseTo(area(wall) + RUN * 1.3, 6);
    for (const p of parts) expect(p[0].w).toBe(RUN);
  });

  it('hlubší voda vynechá i okna a plášť s vlastním přízemím vždy celé pole', () => {
    for (const q of cells(1.6)) expect(q.plain).toBeGreaterThan(PARTER_TOP);
    for (const q of cells(0.4, Infinity, true)) { expect(q.plain).toBeGreaterThan(PARTER_TOP); expect(q.as).toBeUndefined(); }
    // místo zatopených oken a dveří pruh zdi, do kterého žádný otvor nezasahuje
    const openings = parterOpenings(RUN, false);
    for (const q of cells(1.6)) for (const u of [q.u0, q.u1]) { const p = u + q.as!; expect(p > 0 && p < RUN).toBe(true); expect(openings.some((o) => p > o.u0 && p < o.u1)).toBe(false); }
  });

  it('rozdělená stěna nemá díru ani překryv, sokl leží pod chodníkem a pás bez otvorů se kreslí z pruhu mezi okny', () => {
    for (const poly of [wall, wall.slice(0, 3), [...wall].reverse()]) {
      const parts = splitFlooded(poly, cells(1.6, 8)).map((p) => p.map((c) => ({ ...c, u: c.x, v: c.y })));
      expect(parts.reduce((s, p) => s + area(p), 0)).toBeCloseTo(area(poly), 6);
      for (const p of parts) expect(Math.sign(area(p))).toBe(Math.sign(area(poly)));
    }
    const parts = splitFlooded(wall, cells(1.6)), wet = parts.filter((p) => p[0].pack < 0), dry = parts.filter((p) => p.some((c) => c.u !== c.x));
    expect(wet.length).toBe(2 * dry.length); // podezdívka pod patou domu a sokl nad ní
    for (const p of wet) {
      const rise = Math.floor(-p[0].pack / STREET_FLAG) / 4;
      for (const c of p) expect(c.v).toBeLessThanOrEqual(rise);
    }
    // nad přízemím zůstává původní průčelí
    const upper = parts.filter((p) => p[0].w === RUN && p[0].pack === 9 && p.every((c) => c.u === c.x));
    expect(upper.length).toBeGreaterThan(0);
    for (const c of upper.flat()) expect(c.v).toBeGreaterThan(PARTER_TOP);
  });

  it('hladinu hledá jen u domů na břehu a jen uvnitř vodní plochy', () => {
    const pond: AreaRec = { k: 'water', p: new Float32Array([0, 0, 100, 0, 100, 100, 0, 100]) } as unknown as AreaRec;
    const near = waterNearHouses([pond], () => 2, 0, 0, 500);
    expect(near([200, 200, 210, 200, 210, 210])).toBeUndefined();
    const bank = near([101, 50, 110, 50, 110, 60])!;
    expect(bank(99, 50)).toBe(2);
    expect(bank(101, 50)).toBeUndefined();
    expect(near([40, 40, 50, 40, 50, 50])).toBeDefined();
  });

  it('výška chodníku drží spojnici rohů i po mnoha řezech', () => {
    const run = 43, corner = (u: number, v: number): FloodCorner => ({ x: u, y: v, z: 0, u, v, w: run, pack: packStreet(7, u ? 0 : 1) });
    const cells = Array.from({ length: 28 }, (_, i) => ({ u0: i * run / 28, u1: (i + 1) * run / 28, stone: 2.3, plain: 4 }));
    for (const p of splitFlooded([corner(0, 0), corner(run, 0), corner(run, 9), corner(0, 9)], cells)) for (const c of p) {
      if (c.y < 4) continue;
      expect(Math.abs(Math.floor(-Math.min(0, c.pack) / STREET_FLAG) * 0.25 - (1 - c.x / run))).toBeLessThanOrEqual(0.126);
    }
  });

  it('sokl u stoupajícího chodníku je vodorovný a odskočí v ose mezi okny', () => {
    const run = 43, bay = run / 14, rise = (x: number) => 1 - x / run;
    const list = floodCells({ from: 0, to: run, run, shop: false, solid: false, base: 0, nx: 0, nz: -1,
      point: (u) => [u, 0], ground: (x, z) => z < 0 ? -1 : rise(x), water: (_, z) => z < 0 ? 2.3 : undefined });
    const flats = [...new Set(list.map((c) => c.flat))];
    expect(flats).toHaveLength(2);
    for (const c of list) {
      expect(c.plain).toBeCloseTo(c.flat! + PARTER_H, 6);
      expect(c.flat!).toBeGreaterThan(rise((c.u0 + c.u1) / 2) - 0.2);
    }
    const step = list.find((c) => c.flat !== list[0].flat)!;
    expect(Math.abs(step.u0 / bay - Math.round(step.u0 / bay))).toBeLessThan(0.01);
  });

  it('horní pás pater s vlastní výškou fasády zůstane beze změny', () => {
    const band = wall.map((c) => ({ ...c, y: c.y + 14 }));
    expect(splitFlooded(band, cells(0.5))).toEqual([band]);
    expect(splitFlooded(band, cells(0.5), 14).length).toBeGreaterThan(1);
  });
});
