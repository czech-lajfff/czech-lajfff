// Vzdálený provoz v noci (F5 A4): výběr hran a úseků, poloha aut (fáze), výšky z terénu a mostů, výběr po buňkách.
import { describe, it, expect } from 'vitest';
import { encodeRoads, decodeRoads, ROAD_CLASSES, EDGE } from '../../src/data/roadCodec.mjs';
import {
  buildFarPieces, fillFarHeights, packFarGrid, prepareFar, selectFarRanges, carOnPiece, roadHeight, farDensity, farIntensity,
  FAR_SPACING, FAR_MAX_PIECE, pieceLength, FAR_LIGHT_Y, FAR_STRIDE, FAR_CELL,
} from '../../src/roads/nightTrafficLogic';

const cls = (c: string) => ROAD_CLASSES.indexOf(c);
const CAR = EDGE.CAR_F | EDGE.CAR_B;

/** malý graf: hlavní silnice (primary, obousměrná, 4 pruhy) s lomem, jednosměrný trunk, most, residential a chodník */
function graph() {
  return decodeRoads(encodeRoads({
    names: [],
    ways: [
      { id: 1, cls: cls('primary'), lanes: 4, speed: 50, w: 14, flags: 0, surf: 0, name: -1 },
      { id: 2, cls: cls('trunk'), lanes: 2, speed: 80, w: 8, flags: 1, surf: 0, name: -1 },
      { id: 3, cls: cls('residential'), lanes: 2, speed: 30, w: 6, flags: 0, surf: 0, name: -1 },
      { id: 4, cls: cls('footway'), lanes: 1, speed: 5, w: 2, flags: 0, surf: 0, name: -1 },
      { id: 5, cls: cls('secondary'), lanes: 2, speed: 50, w: 8, flags: 16, surf: 0, name: -1 },
    ],
    nodes: [
      { x: 0, z: 0, flags: 0 }, { x: 100, z: 0, flags: 0 }, { x: 100, z: 100, flags: 0 },
      { x: 2000, z: 0, flags: 0 }, { x: 2000, z: 200, flags: 0 },
    ],
    edges: [
      { a: 0, b: 1, way: 0, flags: CAR, shape: [50, 0] },
      { a: 0, b: 2, way: 2, flags: CAR, shape: [] },
      { a: 1, b: 2, way: 1, flags: EDGE.CAR_F, shape: [] },
      { a: 1, b: 3, way: 3, flags: EDGE.FOOT, shape: [] },
      { a: 3, b: 4, way: 4, flags: CAR | EDGE.BRIDGE, shape: [] },
    ],
  }));
}

describe('výběr hran a úseky', () => {
  const p = buildFarPieces(graph());
  it('jen hlavní třídy (FAR_SPACING) s provozem aut, v povolených směrech a nejvýš dvou pruzích', () => {
    // primary 4 pruhy obousměrně: 2 směry × 2 pruhy; trunk jednosměrný 2 pruhy: 1 × 2; secondary 2 pruhy: 2 × 1
    expect(p.streams).toBe(4 + 2 + 2);
    // délky: primary 100 m, trunk 100 m, secondary 200 m (most); residential a chodník bez proudů
    let lenSum = 0;
    for (let s = 0; s < p.streams; s++) lenSum += p.len[p.streamStart[s]];
    expect(lenSum).toBeCloseTo(4 * 100 + 2 * 100 + 2 * 200, 3);
    for (let i = 0; i < p.n; i++) expect(p.s1[i] - p.s0[i]).toBeLessThanOrEqual(Math.min(p.D[i], FAR_MAX_PIECE) + 1e-3);
  });
  it('úsek je nejvýš tak dlouhý jako rozestup (na úseku nejvýš jedno auto)', () => {
    for (const D of Object.values(FAR_SPACING)) expect(pieceLength(D)).toBeLessThanOrEqual(D);
  });
  it('úseky proudu navazují a končí na délce hrany', () => {
    for (let s = 0; s < p.streams; s++) {
      const a = p.streamStart[s], b = p.streamStart[s + 1];
      expect(p.s0[a]).toBe(0);
      for (let i = a + 1; i < b; i++) expect(p.s0[i]).toBeCloseTo(p.s1[i - 1], 4);
      expect(p.s1[b - 1]).toBeCloseTo(p.len[a], 3);
    }
  });
  it('pruh vpravo ve směru jízdy (x = východ, z = jih)', () => {
    // primary 0 → 1 jede na východ: vpravo je jih (+z); zpět na západ: vpravo sever (−z)
    const east = p.streamStart[0], west = p.streamStart[2];
    expect(p.bx[east]).toBeGreaterThan(p.ax[east]);
    expect(p.az[east]).toBeGreaterThan(0);
    expect(p.bx[west]).toBeLessThan(p.ax[west]);
    expect(p.az[west]).toBeLessThan(0);
    // druhý pruh blíž ose
    expect(Math.abs(p.az[p.streamStart[1]])).toBeLessThan(Math.abs(p.az[east]));
    // jednosměrný trunk 1 → 2 jede na jih: pravý pruh vpravo od osy, tedy na západ (x < 100)
    const t = p.streamStart[4];
    expect(p.bz[t]).toBeGreaterThan(p.az[t]);
    expect(p.ax[t]).toBeLessThan(100);
  });
});

describe('fáze: poloha aut na úsecích', () => {
  it('auto je na úseku v rozestupu D a plynule přejde na další úsek se stejnou identitou', () => {
    const D = 30, v = 12, seed = 0.4;
    const t = 7.3;
    const c = carOnPiece(0, 30, t, v, D, seed)!;
    expect(c).not.toBeNull();
    expect(c.s).toBeGreaterThanOrEqual(0);
    expect(c.s).toBeLessThan(30);
    // čas, kdy auto dojede na s = 30 (konec úseku), a kousek po něm je na dalším úseku
    const tEnd = t + (30 - c.s) / v;
    const next = carOnPiece(30, 60, tEnd + 0.01, v, D, seed)!;
    expect(next.k).toBe(c.k);
    expect(next.s).toBeCloseTo(30 + 0.12, 3);
    // na předchozím úseku už je další auto (k + 1 … přijíždí zezadu), ne totéž
    const prev = carOnPiece(0, 30, tEnd + 0.01, v, D, seed);
    if (prev) expect(prev.k).not.toBe(c.k);
  });
  it('krátký úsek může být prázdný', () => {
    let empty = 0;
    for (let t = 0; t < 10; t += 0.1) if (!carOnPiece(0, 5, t, 10, 30, 0.2)) empty++;
    expect(empty).toBeGreaterThan(50);
  });
  it('hustota podle hodiny a jas podle noci', () => {
    expect(farDensity(3, 'clear')).toBeLessThan(0.3);
    expect(farDensity(7.5, 'clear')).toBe(1);
    expect(farDensity(17, 'clear')).toBeGreaterThan(farDensity(23, 'clear'));
    expect(farIntensity(0.2, 0.3)).toBe(0);
    expect(farIntensity(0.3, 0.3)).toBeGreaterThan(0);
    expect(farIntensity(1, 0.3)).toBe(1);
  });
});

describe('výška z terénu a mostů', () => {
  it('mimo most terén, na mostě deska, bez desky lineárně mezi konci hrany', () => {
    expect(roadHeight(false, 12, 40, 0, 0, 0.5)).toBe(12);
    expect(roadHeight(true, 12, 40, 0, 0, 0.5)).toBe(40);
    expect(roadHeight(true, 12, null, 30, 50, 0.25)).toBe(35);
  });
  it('most mimo načtené dlaždice (deska z base.bin) a silnice pod mostem jen z terénu', () => {
    const g = prepareFar(graph());
    // terén: údolí kolem x = 2000 (most vede po z 0 → 200 nad údolím hloubky 40 m)
    const ground = (x: number, z: number) => (x > 1900 && z > 20 && z < 180 ? -40 : 0);
    // deska jen v půlce mostu (z ≤ 100), jinde chybí → interpolace mezi konci hrany
    const deck = (x: number, z: number) => (Math.abs(x - 2000) < 10 && z <= 100 ? 2 : null);
    const ends = new Float32Array(g.streams * 2);
    let done = 0;
    while (done < g.vertices / 2) done = fillFarHeights(g, ends, done, ground, deck, () => false);
    for (let v = 0; v < g.vertices; v++) {
      const o = v * FAR_STRIDE, ay = g.data[o + 1], by = g.data[o + 4];
      expect(Number.isNaN(ay) || Number.isNaN(by)).toBe(false);
      if (g.data[o] < 1900) expect(ay).toBeCloseTo(FAR_LIGHT_Y, 5); // primary a trunk na rovině
      else {
        // na mostě: deska 2 m nebo mezi deskou a koncem na zemi, žádné světlo v údolí pod mostem
        expect(ay).toBeGreaterThan(FAR_LIGHT_Y - 0.01);
        expect(ay).toBeLessThan(2 + FAR_LIGHT_Y + 0.01);
        expect(by).toBeGreaterThan(FAR_LIGHT_Y - 0.01);
      }
    }
  });
  it('rozpočet: po vypršení se pokračuje od vráceného úseku', () => {
    const g = prepareFar(graph());
    const ends = new Float32Array(g.streams * 2);
    const first = fillFarHeights(g, ends, 0, () => 1, () => null, () => false);
    expect(first).toBe(Math.min(256, g.vertices / 2));
    expect(fillFarHeights(g, ends, first, () => 1, () => null)).toBe(g.vertices / 2);
    for (let v = 0; v < g.vertices; v++) expect(g.data[v * FAR_STRIDE + 1]).toBeCloseTo(1 + FAR_LIGHT_Y, 5);
  });
});

describe('mřížka a výběr kolem kamery', () => {
  const p = buildFarPieces(graph());
  const g = packFarGrid(p);
  it('dva vrcholy na úsek (přední +1 a zadní −1 světlo) a každý úsek s proudem', () => {
    expect(g.vertices).toBe(p.n * 2);
    let front = 0;
    for (let v = 0; v < g.vertices; v++) if (g.data[v * FAR_STRIDE + 12] > 0) front++;
    expect(front).toBe(p.n);
    for (let i = 0; i < p.n; i++) {
      // úsek v mřížce patří k proudu, jehož konce sedí s jeho délkou (s1 ≤ délka hrany)
      const o = i * 2 * FAR_STRIDE;
      expect(g.pieceStream[i]).toBeLessThan(g.streams);
      expect(g.data[o + 7]).toBeLessThanOrEqual(g.data[o + 8] + 1e-3);
    }
  });
  it('výběr vrátí jen buňky v okolí; dost velký čtverec všechno', () => {
    const out = new Uint32Array(64);
    const count = (n: number) => { let c = 0; for (let i = 0; i < n; i++) c += out[i * 2 + 1] - out[i * 2]; return c; };
    expect(count(selectFarRanges(g, 1000, 100, 5000, out))).toBe(g.vertices);
    const n = selectFarRanges(g, 50, 0, FAR_CELL / 2, out);
    const sel = count(n);
    expect(sel).toBeGreaterThan(0);
    expect(sel).toBeLessThan(g.vertices);
    for (let i = 0; i < n; i++) for (let v = out[i * 2]; v < out[i * 2 + 1]; v++) expect(g.data[v * FAR_STRIDE]).toBeLessThan(1000);
    expect(selectFarRanges(g, 50_000, 0, 1000, out)).toBe(0);
  });
});
