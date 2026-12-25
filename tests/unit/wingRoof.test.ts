import { describe, expect, it } from 'vitest';
import { wingRoof, type WingRoof } from '../../src/world/wingRoof';
import { buildLodGeometry, buildTileGeometry, facadeRoofHeight, gableRidge, lodWingReserve, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { hiddenCapEnd } from '../../src/world/roofCapRange';
import type { BuildingRec } from '../../src/data/types';

/** plocha obrysu (m²) */
const area = (p: number[]) => { let s = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; s += p[i] * p[j + 1] - p[j] * p[i + 1]; } return Math.abs(s / 2); };
/** výška střechy (vzdálenost od okapu) nad bodem */
function height(roof: WingRoof, x: number, z: number): number | undefined {
  for (const { points, tris } of roof.faces) for (const t of tris) {
    const [a, b, c] = t.map(i => points[i]), det = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const u = ((x - a[0]) * (c[1] - a[1]) - (z - a[1]) * (c[0] - a[0])) / det, v = ((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0])) / det;
    if (u > -1e-9 && v > -1e-9 && u + v < 1 + 1e-9) return a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]);
  }
  return undefined;
}
const faceArea = (roof: WingRoof) => roof.faces.reduce((s, { points, tris }) => s + tris.reduce((q, t) => {
  const [a, b, c] = t.map(i => points[i]);
  return q + ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
}, 0), 0);

describe('střecha po křídlech', () => {
  it('obdélník má valbu s hřebenem v půli šířky', () => {
    const roof = wingRoof([[0, 0, 20, 0, 20, 10, 0, 10]], 7)!;
    expect(roof.depth).toBeCloseTo(5);
    expect(roof.cap).toEqual([]);
    expect(height(roof, 10, 5)).toBeCloseTo(5);
    expect(height(roof, 10, 2)).toBeCloseTo(2);
  });

  it('užší křídlo má nižší hřeben než hlavní', () => {
    const p = [0, 0, 30, 0, 30, 12, 18, 12, 18, 30, 12, 30, 12, 12, 0, 12];
    const roof = wingRoof([p], 7)!;
    expect(height(roof, 7, 6)).toBeCloseTo(6);
    expect(height(roof, 15, 22)).toBeCloseTo(3);
    expect(faceArea(roof)).toBeCloseTo(area(p), 3);
  });

  it('kolem dvora vede hřeben ve všech křídlech, dvůr zůstane volný', () => {
    const outer = [0, 0, 30, 0, 30, 30, 0, 30], court = [10, 10, 20, 10, 20, 20, 10, 20];
    const roof = wingRoof([outer, court], 7)!;
    for (const [x, z] of [[15, 5], [25, 15], [15, 25], [5, 15]]) expect(height(roof, x, z)).toBeCloseTo(5);
    expect(height(roof, 15, 15)).toBeUndefined();
    expect(faceArea(roof)).toBeCloseTo(800, 3);
  });

  it('široký dům je nahoře uříznutý vodorovně', () => {
    const roof = wingRoof([[0, 0, 40, 0, 40, 30, 0, 30]], 7)!;
    expect(roof.depth).toBeCloseTo(7);
    expect(roof.cap).toHaveLength(1);
    expect(faceArea(roof) + area(roof.cap[0][0])).toBeCloseTo(1200, 3);
  });

  it('drobný zub v obrysu nedělá úžlabí: přes zářez střecha přesahuje, výstupek zakryje proužek', () => {
    const jog = (z: number) => wingRoof([[0, 0, 10, 0, 10, z, 12, z, 12, 0, 20, 0, 20, 10, 0, 10]], 7)!;
    for (const roof of [jog(0.4), jog(-0.4)]) {
      expect(roof.faces).toHaveLength(4);
      expect(faceArea(roof)).toBeCloseTo(200, 3);
    }
    expect(jog(0.4).ledges).toEqual([]);
    const [ledge] = jog(-0.4).ledges;
    expect(ledge.tris.reduce((s, t) => s + area(t.flatMap(i => ledge.points[i])), 0)).toBeCloseTo(0.8, 6);
  });

  // skutečné domy, u nichž se víc hran střetne téměř v jednom bodě (62147147, 307513038, 50060485)
  it.each([
    ['L', [0, 0, 5.7, 17.4, -0.3, 19.3, -8, -4.2, 6.3, -8.9, 8.3, -2.7]],
    ['T', [0, 0, 0, -9, 2.9, -9, 2.8, -10.8, 7.1, -10.8, 7.1, -9, 9.2, -9, 9, 0.1]],
    ['výstupek', [0, 0, 0, 1.1, 4.1, 1.1, 4, 12.3, -7.7, 12.3, -7.6, 1.1, -3.2, 1.1, -3.2, 0]],
  ])('rozdělí i téměř souměrný obrys %s', (_, p) => {
    const roof = wingRoof([p], 7)!;
    const top = roof.cap.reduce((s, [outer]) => s + area(outer), 0);
    expect(Math.abs(faceArea(roof) + top - area(p))).toBeLessThan(1.5);
  });

  it('obrys překřížený sám přes sebe odmítne', () => {
    expect(wingRoof([[0, 0, 10, 10, 10, 0, 0, 10]], 7)).toBeNull();
  });

  it('nezávisí na směru obrysu', () => {
    const p = [0, 0, 30, 0, 30, 10, 10, 10, 10, 25, 0, 25], back: number[] = [];
    for (let i = p.length - 2; i >= 0; i -= 2) back.push(p[i], p[i + 1]);
    expect(faceArea(wingRoof([back], 7)!)).toBeCloseTo(area(p), 3);
  });
});

describe('dům s členitým obrysem', () => {
  // dům 173673026 v Nerudově ulici: 12 bodů, změřená střecha 4,2 m a kóta 23 m, valba se do něj celá nevešla
  const p = [-149, 390.7, -144.1, 388.9, -142.5, 391.9, -139.8, 392.7, -139.6, 392.2, -135.8, 393.3, -136.1, 394, -133.7, 394.7, -133.5, 393.9, -129.1, 395.4, -134.5, 411.4, -150.2, 406.3];
  const rec = { id: 173673026, p: new Float32Array(p), h: 23, rise: 4.2, fixedTop: true, t: 'house' } as unknown as BuildingRec;
  const info: PlacedBuilding = { rec, base: 0, top: 23 };

  it('má celou změřenou střechu a hřeben přesně v kótě', () => {
    expect(facadeRoofHeight(rec)).toBeCloseTo(4.2);
    const g = buildTileGeometry([info], () => false)!;
    let top = -Infinity;
    for (let i = 1; i < g.position.length; i += 3) top = Math.max(top, g.position[i]);
    expect(top).toBeCloseTo(23, 3);
  });

  it('všechny šikmé plochy míří nahoru a souhlasí s normálou', () => {
    const g = buildTileGeometry([info], () => false)!, P = g.position, N = g.normal;
    let slopes = 0;
    for (let i = 0; i < g.index.length; i += 3) {
      const [a, b, c] = [g.index[i] * 3, g.index[i + 1] * 3, g.index[i + 2] * 3];
      if (N[a + 1] < 0.2 || N[a + 1] > 0.99) continue;
      const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], v = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], len = Math.hypot(...n);
      if (len < 0.2) continue;
      slopes++;
      expect((n[0] * N[a] + n[1] * N[a + 1] + n[2] * N[a + 2]) / len).toBeGreaterThan(0.999);
    }
    expect(slopes).toBeGreaterThan(10);
  });

  it('v dálce má křídla jen ve vysokém detailu a vejdou se do rezervy slotu', () => {
    const list = [{ b: rec, base: 0, tx: 1, tz: 2 }], box = buildLodGeometry(list, undefined, true)!;
    const roof = buildLodGeometry(list, undefined, true, undefined, undefined, true)!, reserve = lodWingReserve(list);
    const walls = (g: typeof box) => { let y = 0; for (let i = 0; i < g.position.length; i += 3) if (g.normal[i + 1] === 0) y = Math.max(y, g.position[i + 1]); return y; };
    expect(walls(box)).toBeCloseTo(23 - 2.1, 3);
    expect(walls(roof)).toBeCloseTo(23 - 4.2, 3);
    expect(roof.position.length / 3 - box.position.length / 3).toBeLessThanOrEqual(reserve.vertices);
    expect(roof.index.length - box.index.length).toBeLessThanOrEqual(reserve.indices);
    for (let i = 0; i < roof.extra.length; i += 4) expect([...roof.extra.subarray(i, i + 3)]).toEqual([1, 2, 0]);
  });

  it('blízké zlomy hřebene splynou, sklon ploch se tím nezvedne přes půldruhý násobek', () => {
    // dvě křídla šířky 10 a 10,6 m: bez splynutí by u nároží zbyly hřebeny dlouhé jen desítky centimetrů
    const p = [0, 0, 30, 0, 30, 10, 10.6, 10, 10.6, 30, 0, 30], roof = wingRoof([p], 7)!;
    expect(faceArea(roof)).toBeCloseTo(area(p), 1);
    const inner = roof.faces.flatMap(f => f.points).filter(q => q[2] > 0.01);
    for (const a of inner) for (const b of inner) { const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); expect(d === 0 || d >= 0.8).toBe(true); }
    for (const { points, tris } of roof.faces) for (const t of tris) {
      const [a, b, c] = t.map(i => points[i]), ux = b[0] - a[0], uz = b[1] - a[1], ud = b[2] - a[2], vx = c[0] - a[0], vz = c[1] - a[1], vd = c[2] - a[2];
      expect(Math.hypot(ud * vz - vd * uz, vd * ux - ud * vx) / Math.abs(ux * vz - uz * vx)).toBeLessThanOrEqual(1.5);
    }
  });

  it('splynutí zlomů nenechá mezi rovinami škvíru: hrana plošky je okap, vršek, nebo patří dvěma rovinám', () => {
    // skutečný dům (29099443): po splynutí by se obvod roviny o 14 cm překřížil
    const p = [13.8, 0, 14.1, 3.3, 16.9, 3.1, 17.5, 14.9, 17.1, 15.3, 15, 15.5, 15.3, 18.8, 1.3, 19.7, 0, 0.8], roof = wingRoof([p], 7)!;
    const open: (readonly number[])[][] = [], close = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.05;
    for (const { points, tris } of roof.faces) for (const t of tris) for (let i = 0; i < 3; i++) {
      const a = points[t[i]], b = points[t[(i + 1) % 3]];
      if (a[2] < 1e-3 && b[2] < 1e-3 || a[2] > roof.depth - 1e-3 && b[2] > roof.depth - 1e-3) continue;
      const k = open.findIndex(([c, d]) => close(a, d) && close(b, c));
      if (k < 0) open.push([a, b]); else open.splice(k, 1);
    }
    expect(open).toEqual([]);
  });

  it('průčelní štít sahá jen k hřebeni křídla za ním a dům, který by nesl jen nízkou valbu, ho nemá', () => {
    // křídlo do ulice široké 6 m, za ním trakt široký 13 m
    const rec = { id: 1, t: 'house', h: 18, p: Float32Array.from([0, 0, 6, 0, 6, 14, 30, 14, 30, 27, 0, 27]) } as unknown as BuildingRec;
    const size = area([...rec.p]), rise = facadeRoofHeight(rec);
    expect(rise).toBeGreaterThan(2.5);
    expect(gableRidge(rec, size, 0, rise)).toBeCloseTo(rise * 3 / 6.5, 1);
    expect(gableRidge(rec, size, 3, rise)).toBeCloseTo(rise, 1);
    expect(gableRidge({ ...rec, rise: 2 }, size, 3, 2)).toBe(0);
    // obdélník má valbu bez křídel a štít podle celé střechy
    const plain = { ...rec, p: Float32Array.from([0, 0, 12, 0, 12, 20, 0, 20]) };
    expect(gableRidge(plain, 240, 0, 4)).toBe(4);
  });

  it('běžná valba nedělá z půlmetrového zubu obrysu vlastní roviny a dál kryje celý půdorys', () => {
    const p = [0, 0, 24, 0, 24, 6, 24.5, 6, 24.5, 9, 24, 9, 24, 14, 0, 14];
    const rec = { id: 1, t: 'house', h: 15, p: Float32Array.from(p) } as unknown as BuildingRec;
    const g = buildTileGeometry([{ rec, base: 0, top: 15 } as PlacedBuilding], () => false)!, P = g.position, I = g.index;
    let tris = 0, covered = 0, peak = 0;
    for (let i = 0; i < I.length; i += 3) {
      const [a, b, c] = [I[i] * 3, I[i + 1] * 3, I[i + 2] * 3], flat = ((P[b + 2] - P[a + 2]) * (P[c] - P[a]) - (P[b] - P[a]) * (P[c + 2] - P[a + 2])) / 2;
      if (flat < 1e-6) continue;
      tris++; covered += flat; peak = Math.max(peak, P[a + 1], P[b + 1], P[c + 1]);
    }
    // s rovinou za každou z osmi hran by jich bylo 22
    expect(tris).toBeLessThan(22);
    expect(covered).toBeCloseTo(area(p), 1);
    expect(peak).toBeCloseTo(15, 2);
  });

  it('komín, vikýř i okno sedí na střeše i tam, kde se půlmetrový zub obrysu vynechá', () => {
    // zub 0,5 m na jižní hraně dělí obrys na úseky delší než 9 m, rovina pod prvky se tím posune
    const p = [0, 0, 14, 0, 14, 0.5, 28, 0.5, 28, 15, 0, 15], kinds = new Set<string>();
    for (let id = 1; id <= 12; id++) {
      const rec = { id, t: 'house', h: 15, p: Float32Array.from(p), start_date: '1890' } as unknown as BuildingRec;
      const g = buildTileGeometry([{ rec, base: 0, top: 15 } as PlacedBuilding], () => false)!, P = g.position, I = g.index;
      let slopes = 0;
      for (const q of g.roofs ?? []) {
        kinds.add(q.kind);
        let gap = Infinity, tilt = 0;
        for (let i = 0; i < I.length; i += 3) {
          const [a, b, c] = [I[i] * 3, I[i + 1] * 3, I[i + 2] * 3], ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
          const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], det = ux * vz - uz * vx;
          if (Math.abs(det) < 1e-4) continue;
          const s = ((q.x - P[a]) * vz - (q.z - P[a + 2]) * vx) / det, t = (ux * (q.z - P[a + 2]) - uz * (q.x - P[a])) / det;
          if (s < -1e-4 || t < -1e-4 || s + t > 1.0001) continue;
          const d = Math.abs(q.y - P[a + 1] - s * uy - t * vy);
          if (d < gap) { gap = d; tilt = Math.abs((Math.sin(q.yaw) * (uy * vz - vy * uz) + Math.cos(q.yaw) * (vy * ux - uy * vx)) / det + Math.tan(q.pitch)); }
        }
        expect(gap).toBeLessThan(0.02);
        expect(tilt).toBeLessThan(0.02);
        slopes++;
      }
      expect(slopes).toBeGreaterThan(0);
    }
    expect([...kinds].sort()).toEqual(['chimney', 'dormer', 'window']);
  });
});

it('proužky u okapu nad zuby obrysu se z ulice nekreslí, shora ano', () => {
  const p = new Float32Array([0, 0, 10, 0, 10, -0.4, 12, -0.4, 12, 0, 30, 0, 30, 30, 20, 30, 20, 10, 0, 10]);
  const rec = { id: 5, h: 12, p, t: 'house', roof: 'hipped' } as unknown as BuildingRec;
  const g = buildTileGeometry([{ rec, base: 0, top: 12 }], () => false)!;
  const flat = (from: number, to: number) => {
    let n = 0;
    for (let i = from; i < to; i++) if (g.normal[g.index[i] * 3 + 1] > 0.999) n++;
    return n;
  };
  const caps = g.capLevels!, body = g.detail?.start ?? g.index.length;
  expect(caps).toHaveLength(1);
  expect(caps[0].y).toBeLessThan(12);
  expect(flat(0, caps[0].end)).toBe(caps[0].end);
  expect(flat(caps[0].end, body)).toBe(0);
  expect(hiddenCapEnd(caps, 3)).toBe(caps[0].end);
  expect(hiddenCapEnd(caps, 40)).toBe(0);

  // stoupání: proužek přibude právě ve chvíli, kdy je oko v jeho rovině a vidí ho z hrany, a výš už nezmizí
  const low = { ...rec, id: 6, h: 6, p: p.map((v, i) => i % 2 ? v : v + 60) } as unknown as BuildingRec;
  const two = buildTileGeometry([{ rec, base: 0, top: 12 }, { rec: low, base: 0, top: 6 }], () => false)!;
  const at = two.capLevels!, up = (y: number, i: number) => two.normal[two.index[i] * 3 + 1] > 0.999 && two.position[two.index[i] * 3 + 1] < y;
  expect(at).toHaveLength(2);
  for (let y = 0; y < 60; y += 0.005) {
    const skipped = hiddenCapEnd(at, y);
    for (let i = 0; i < skipped; i++) if (up(y, i)) throw new Error(`Z výšky ${y} m chybí proužek pod okem.`);
    if (y > at[0].y) expect(skipped).toBe(0);
  }
  expect(hiddenCapEnd(at, (at[0].y + at[1].y) / 2)).toBe(at[0].end);
});
