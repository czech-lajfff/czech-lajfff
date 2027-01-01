import { describe, it, expect } from 'vitest';
import { ARCADE_WALL, buildTileGeometry, buildTileQuadrants, markFreeEdges, markGableEdges, type GeoArrays, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { FACADE_HOUSES, facadeStyle, GABLE_STYLE, MIN_WINDOW_WALL, ORIEL_HOUSES, plainFacadeCode, STYLE_FLAG } from '../../src/world/facade';
import type { BuildingRec } from '../../src/data/types';

// Korunní římsy na volných hranách (ne na zdi se sousedem) a arkýře do ulice.

const styled = Array.from({ length: 200 }, (_, i) => i + 1).filter((id) => facadeStyle({ id, h: 18, t: 'residential' }, 'hipped') > 0);
const house = (id: number, x0: number, w = 10, d = 14, extra: Partial<BuildingRec> = {}, cw = false): PlacedBuilding => {
  const p = [x0, 0, x0 + w, 0, x0 + w, d, x0, d];
  return { rec: { id, p: new Float32Array(cw ? [x0, 0, x0, d, x0 + w, d, x0 + w, 0] : p), h: 18, t: 'residential', ...extra } as unknown as BuildingRec, base: 0, top: 18 };
};
const street = [{ p: new Float32Array([-100, -5, 200, -5]), w: 6 }];
/** jen římsy: konec indexu od `detail.start` a vrcholy, které používá */
const details = (list: PlacedBuilding[]): GeoArrays | null => {
  const g = buildTileQuadrants(list, () => false, 1e6, 1e6)[0]!;
  if (!g.detail) return null;
  const index = g.index.slice(g.detail.start), v0 = Math.min(...index);
  return { ...g, position: g.position.slice(v0 * 3), normal: g.normal.slice(v0 * 3), index: index.map((i) => i - v0) };
};

/** každý trojúhelník má přední stranu ve směru svých normál */
function expectFacing(g: GeoArrays): void {
  const P = g.position, N = g.normal, I = g.index;
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3];
    const u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), v = [0, 1, 2].map((k) => P[c + k] - P[a + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (Math.hypot(...n) < 1e-6) continue;
    expect(n[0] * N[a] + n[1] * N[a + 1] + n[2] * N[a + 2]).toBeGreaterThan(0);
  }
}

describe('korunní římsy', () => {
  it('řadové domy mají římsu do ulice a do dvora, ne na společné zdi', () => {
    const list = [0, 1, 2].map((i) => house(styled[i], i * 10));
    markFreeEdges(list);
    expect([...list[1].freeEdges!].sort()).toEqual([0, 2]);
    expect([...list[0].freeEdges!].sort()).toEqual([0, 2, 3]);
  });

  it('kostel, plochá střecha a nízký dům římsu nemají', () => {
    const list = [house(styled[0], 0, 10, 14, { t: 'church' }), house(styled[1], 30, 10, 14, { roof: 'flat' }), house(styled[2], 60, 10, 14, { h: 6 })];
    markFreeEdges(list);
    for (const b of list) expect(b.freeEdges).toBeUndefined();
    expect(details(list)).toBeNull();
  });

  it('vyložení je 0,4 m ven z obrysu a těsně pod okapem, v obou orientacích obrysu', () => {
    for (const cw of [false, true]) {
      const b = house(styled[0], 0, 10, 14, {}, cw);
      markFreeEdges([b]);
      const g = details([b])!;
      expectFacing(g);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < g.position.length; i += 3) {
        x0 = Math.min(x0, g.position[i]); x1 = Math.max(x1, g.position[i]);
        y0 = Math.min(y0, g.position[i + 1]); y1 = Math.max(y1, g.position[i + 1]);
      }
      expect(x0).toBeCloseTo(-0.4, 4);
      expect(x1).toBeCloseTo(10.4, 4);
      expect(y1 - y0).toBeLessThan(0.6);
      // okap z plné geometrie = nejvyšší vrchol stěn
      const full = buildTileGeometry([b], () => false)!;
      let eave = 0;
      for (let i = 0; i < full.position.length; i += 3) if (full.normal[i + 1] === 0) eave = Math.max(eave, full.position[i + 1]);
      expect(Math.abs(y1 - eave)).toBeLessThan(0.1);
    }
  });
});

it('římsy jsou až za budovami, takže začátek indexu je stejný jako bez nich', () => {
  const list = [house(styled[0], 0), house(styled[1], 30)];
  markFreeEdges(list);
  const g = buildTileQuadrants(list, () => false, 1e6, 1e6)[0]!, bare = buildTileGeometry(list, () => false)!;
  expect(g.detail!.start).toBe(bare.index.length);
  expect(g.index.length).toBeGreaterThan(g.detail!.start);
  expect([...g.index.slice(0, g.detail!.start)]).toEqual([...bare.index]);
});

describe('arkýře', () => {
  const withOriel = (arcade = false) => {
    const b = house(styled[0], 0);
    b.orielEdge = 0;
    if (arcade) b.arcades = [{ edge: 0, t0: 0, t1: 10, depth: 3 }];
    return b;
  };
  /** nejzazší vrchol před průčelím (z < 0) a nejnižší bod vyložené části */
  const front = (g: GeoArrays) => {
    let z = 0, y = Infinity;
    for (let i = 0; i < g.position.length; i += 3) if (g.position[i + 2] < -0.01) { z = Math.min(z, g.position[i + 2]); y = Math.min(y, g.position[i + 1]); }
    return { z, y };
  };

  it('arkýř vystupuje do ulice nad hlavami chodců a má správně otočené plochy', () => {
    const g = buildTileGeometry([withOriel()], () => false)!;
    expectFacing(g);
    const f = front(g);
    expect(f.z).toBeLessThan(-0.8);
    expect(f.z).toBeGreaterThan(-1.1);
    expect(f.y).toBeGreaterThan(2.8);
  });

  it('čelo arkýře dosahuje délky, od které shader střední kvality kreslí okno', () => {
    for (const id of styled) {
      const b = house(id, 0, 5); // osa 2,5 m: čelo arkýře má jen 2 m
      b.orielEdge = 0;
      const g = buildTileGeometry([b], () => false)!, len: number[] = [];
      for (let i = 0; i < g.position.length / 3; i++) if (g.position[i * 3 + 2] < -0.8 && g.extra[i * 4 + 3] > 0) len.push(g.extra[i * 4 + 2]);
      expect(len.length).toBeGreaterThanOrEqual(4);
      expect(Math.min(...len)).toBeGreaterThanOrEqual(Math.fround(MIN_WINDOW_WALL));
    }
  });

  it('boky a krakorec znají výšku nad zemí, takže na ně v noci svítí lampy', () => {
    const g = buildTileGeometry([withOriel(false)], () => false)!, plain: number[] = [];
    for (let i = 0; i < g.position.length / 3; i++) if (Math.abs(g.extra[i * 4 + 2] - ARCADE_WALL) < 1e-6) plain.push(g.extra[i * 4 + 1]);
    expect(plain.length).toBeGreaterThanOrEqual(18);
    expect(Math.min(...plain)).toBeGreaterThan(2);
  });

  it('nad podloubím arkýř není', () => {
    expect(front(buildTileGeometry([withOriel(true)], () => false)!).z).toBe(0);
  });

  it('dostane ho menší část domů v centru a vždy Štorchův dům', () => {
    const list = Array.from({ length: 100 }, (_, i) => house(i + 1, i * 10 - 500));
    markGableEdges(list, [{ p: new Float32Array([-600, -5, 600, -5]), w: 6 }]);
    const n = list.filter((b) => b.orielEdge !== undefined).length;
    expect(n).toBeGreaterThan(2);
    expect(n).toBeLessThan(25);
    const storch = house([...ORIEL_HOUSES][0], 0);
    markGableEdges([storch], street);
    expect(storch.orielEdge).toBe(0);
    // Schierův dům by ho dostal losem, na fotografii průčelí ale není
    const schier = house(34113021, 0);
    markGableEdges([schier], street);
    expect(schier.orielEdge).toBeUndefined();
  });
});

it('štít zůstane do ulice, i když se její vozovka zúží a za domem vede průchod (#1408)', () => {
  const passage = { p: new Float32Array([-600, 15.9, 600, 15.9]), w: 2.5, t: 'footway' };
  const edges = (w: number) => {
    const list = Array.from({ length: 40 }, (_, i) => house(i + 1, i * 10 - 200));
    markGableEdges(list, [{ p: new Float32Array([-600, -5, 600, -5]), w, t: 'residential' }, passage]);
    return list.map((b) => b.gableEdge);
  };
  expect(edges(6.5).filter((e) => e !== undefined).length).toBeGreaterThan(5);
  expect(edges(3.2)).toEqual(edges(6.5));
});

it('sgrafitové a malované domy mají styl bez ohledu na typ budovy', () => {
  for (const [id, h] of FACADE_HOUSES) expect(facadeStyle({ id, h: 14, t: 'civic' }, 'hipped')).toBe(h.style);
});

it('malba Štorchova domu je jen na průčelí s arkýřem', () => {
  const b = house([...ORIEL_HOUSES][0], 0);
  markGableEdges([b], street);
  const g = buildTileGeometry([b], () => false)!;
  const painted = new Set<number>();
  for (let i = 0; i < g.position.length / 3; i++) if (Math.floor(plainFacadeCode(g.extra[i * 4 + 3]) / STYLE_FLAG) % GABLE_STYLE === 6) painted.add(Math.round(g.position[i * 3 + 2]));
  expect([...painted]).toEqual([0]);
});
