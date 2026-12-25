import { describe, expect, it } from 'vitest';
import type { RailRec, RoadRec } from '../../src/data/types';
import { buildRoadGround, coordKey, KIND, type RoadTileInput } from '../../src/roads/roadGeometry';
import { besideTrack, openTrack } from '../../src/roads/trackPairs';

const road = (id: number, x: number, w: number) => ({ id, t: 'secondary', w, name: '', p: Float32Array.from([x, 0, x, 100]), oneway: true }) as unknown as RoadRec;
const rail = (x: number) => ({ t: 'tram', p: Float32Array.from([x, 0, x, 100]) }) as unknown as RailRec;
const build = (dx: number, dz: number, rails: number[], roads: [number, number][]) => {
  const shift = <T extends { p: ArrayLike<number> }>(r: T): T => ({ ...r, p: Float32Array.from(r.p, (v, i) => v + (i % 2 ? dz : dx)) });
  return buildRoadGround({
    rect: { minX: dx - 50, minZ: dz - 1, maxX: dx + 50, maxZ: dz + 101 }, roads: roads.map(([x, w], i) => shift(road(i + 1, x, w))), rails: rails.map((x) => shift(rail(x))),
    way: () => ({ surf: 0, lanes: 1 }), junctions: new Map(), crossings: [], stops: [], height: () => 0,
  } as unknown as RoadTileInput);
};
/** povrch trati v bodě: bit 64 štěrk, 0 asfalt, null = pás tu není */
const at = (geo: ReturnType<typeof build>, x: number, z: number): number | null => {
  for (const g of geo) if (g) for (let i = 0; i < g.index.length; i += 3) {
    const [a, b, c] = [g.index[i], g.index[i + 1], g.index[i + 2]], p = g.position, code = Math.round(g.road[a * 4 + 3]);
    if (code >> 8 !== KIND.tram) continue;
    const e = (m: number, n: number) => (p[3 * n] - p[3 * m]) * (z - p[3 * m + 2]) - (p[3 * n + 2] - p[3 * m + 2]) * (x - p[3 * m]);
    const u = e(a, b), v = e(b, c), w = e(c, a);
    if ((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0)) return code & 64;
  }
  return null;
};

describe('křižovatka dlažby a asfaltu', () => {
  it('dlažba leží nad asfaltem téže třídy', () => {
    const cross = [road(1, 0, 8), { ...road(2, 0, 8), p: Float32Array.from([-40, 50, 40, 50]) }] as RoadRec[];
    const geo = buildRoadGround({ rect: { minX: -50, minZ: -1, maxX: 50, maxZ: 101 }, roads: cross, rails: [], way: (id: number) => ({ surf: id === 2 ? 1 : 0, lanes: 1 }),
      junctions: new Map(), crossings: [], stops: [], height: () => 0 } as unknown as RoadTileInput);
    const top = (sett: boolean) => Math.max(...geo.flatMap((g) => (g ? [...g.index].filter((i) => g.road[i * 4 + 3] >> 8 === KIND.carriage && !!(g.road[i * 4 + 3] & 128) === sett).map((i) => g.position[i * 3 + 1]) : [])));
    expect(top(true) - top(false)).toBeCloseTo(0.002, 5);
    // pořadí pro shader je v desetinné části kódu a kód samotný nemění
    const layer = (sett: boolean) => { for (const g of geo) if (g) for (let i = 3; i < g.road.length; i += 4) if (g.road[i] >> 8 === KIND.carriage && !!(g.road[i] & 128) === sett) return g.road[i] % 1; return NaN; };
    expect(layer(true)).toBeGreaterThan(layer(false));
    expect(layer(true)).toBeLessThan(0.5);
  });
});

describe('ústí a pěší cesty ve vozovce', () => {
  const line = (id: number, p: number[], w: number, t = 'residential') => ({ ...road(id, 0, w), t, p: Float32Array.from(p) }) as RoadRec;
  const ground = (roads: RoadRec[], sett: number[], nodes: [number, number][]) => buildRoadGround({ rect: { minX: -50, minZ: -1, maxX: 50, maxZ: 101 }, roads, rails: [],
    way: (id: number) => ({ surf: sett.includes(id) ? 1 : 0, lanes: 1 }), junctions: new Map(nodes.map(([x, z]) => [coordKey(x, z), roads.map((r) => ({ id: r.id, w: r.w }))])),
    crossings: [], stops: [], height: () => 0 } as unknown as RoadTileInput);
  /** nejvyšší plocha v bodě: druh a dlažba */
  const top = (geo: ReturnType<typeof ground>, x: number, z: number) => {
    let best = -Infinity, code = -1;
    for (const g of geo) if (g) for (let i = 0; i < g.index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => { const v = g.index[i + k]; return [g.position[v * 3], g.position[v * 3 + 2], g.position[v * 3 + 1]]; });
      const d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(d) < 1e-6) continue;
      const u = ((b[0] - x) * (c[1] - z) - (c[0] - x) * (b[1] - z)) / d, v = ((c[0] - x) * (a[1] - z) - (a[0] - x) * (c[1] - z)) / d, y = u * a[2] + v * b[2] + (1 - u - v) * c[2];
      if (u >= 0 && v >= 0 && u + v <= 1 && y > best) { best = y; code = Math.trunc(g.road[g.index[i] * 4 + 3]); }
    }
    return { kind: code >> 8, sett: (code & 128) > 0 };
  };
  it('dlážděná boční ulice končí na okraji asfaltové, naproti pokračující dlažba přes ni vede dál', () => {
    const main = line(1, [0, 0, 0, 50, 0, 100], 10), side = line(2, [0, 50, 40, 50], 5), across = line(3, [-40, 50, 0, 50], 5);
    const ends = ground([main, side], [2], [[0, 50]]);
    for (const x of [0, 2, 4.5]) expect(top(ends, x, 50.5).sett, `${x}`).toBe(false);
    for (const x of [5.5, 10]) expect(top(ends, x, 50.5).sett, `${x}`).toBe(true);
    const through = ground([main, side, across], [2, 3], [[0, 50]]);
    for (const x of [-4, 1, 4]) expect(top(through, x, 50.5).sett, `${x}`).toBe(true);
  });
  it('pěší cesta přes vozovku jí neprosvítá, na obou stranách zůstane', () => {
    const geo = ground([line(1, [0, 0, 0, 100], 8), line(2, [-20, 50, 20, 50], 2.5, 'footway')], [], []);
    for (const x of [-3.5, 0, 3.5]) expect(top(geo, x, 50.3).kind, `${x}`).toBe(KIND.carriage);
    for (const x of [-10, 10]) expect(top(geo, x, 50.3).kind, `${x}`).toBe(KIND.footway);
  });
});

describe('dvojice tramvajových kolejí', () => {
  it('nemá mezi pásy mezeru a povrch je společný, i když je ve vozovce jen jedna', () => {
    const geo = build(0, 0, [-1.8, 1.8], [[-8.5, 4], [6, 8]]);
    for (const x of [-3, -1.8, -0.2, 0, 0.2, 1.8, 3]) expect(at(geo, x, 50), `${x}`).toBe(0);
  });
  it('na společné vozovce výplň nezakryje dělicí čáru mezi kolejemi', () => {
    const geo = build(0, 0, [-1.8, 1.8], [[0, 14]]);
    for (const x of [-0.1, 0, 0.1]) expect(at(geo, x, 50), `${x}`).toBeNull();
    for (const x of [-1.8, 1.8]) expect(at(geo, x, 50), `${x}`).toBe(0);
  });
  it('ověřený otevřený svršek je štěrkový v obou kolejích', () => {
    const geo = build(2100, 2340, [-1.8, 1.8], [[-6, 8], [6, 8]]);
    for (const x of [-3, 0, 3]) expect(at(geo, 2100 + x, 2393), `${x}`).toBe(64);
    expect(at(geo, 2100, 2350)).toBe(0);
  });
  it('vzdálená ani křížící kolej dvojici netvoří', () => {
    expect(at(build(0, 0, [-4, 4], [[-4, 9], [4, 9]]), 0, 50)).toBeNull();
    expect(besideTrack([[-5, 10, 5, 12]], 0, 0, 0, 1, 1)).toBeNull();
    expect(besideTrack([[3, -10, 3, 10]], 0, 0, 0, 1, -1)?.d).toBeCloseTo(3);
  });
  it('úseky z ortofota nepřesahují do křižovatek', () => {
    expect(openTrack(2702, 2278)).toBe(true);
    expect(openTrack(2540, 2328)).toBe(false);
    expect(openTrack(3947, 1867)).toBe(false);
  });
});
