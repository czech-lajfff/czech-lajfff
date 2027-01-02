import { describe, expect, it } from 'vitest';
import { bankApproach, bridgeClearance, deckFrame, deckMeetsGround, dropTreesThroughDecks, floatingDeckHeight, floatingLanding, mergeDeckHeight, outerEdge, stairFloor, stairTreads, subSeg, type DeckSeg } from '../../src/world/bridgeEdges';
import { KIND } from '../../src/world/treeKinds';
import { TREE_SHAPE } from '../../src/world/treeShapes';

/** deska podél osy x od 0 do `len`, střed v z */
const deck = (way: number, z: number, hw: number, h = 8, len = 60, x0 = 0): DeckSeg => ({ ax: x0, az: z, bx: x0 + len, bz: z, ha: h, hb: h, hw, way });
/** strana 1 = (uz, −ux), u desky podél +x tedy −z */
const edges = (segs: DeckSeg[], k: number) => ([1, -1] as const).map((s) => outerEdge(segs[k], s, () => segs));

describe('parapety jen na vnějších hranách mostovky', () => {
  it('samostatný most má parapet po obou stranách celý', () => {
    expect(edges([deck(0, 0, 5)], 0)).toEqual([[[0, 1]], [[0, 1]]]);
  });

  it('dva směry a chodník vedle sebe: parapet jen na okrajích', () => {
    const segs = [deck(0, 0, 7), deck(1, 10, 7), deck(2, 18, 1.5)];
    expect(edges(segs, 0)).toEqual([[[0, 1]], []]);
    expect(edges(segs, 1)).toEqual([[], []]);
    expect(edges(segs, 2)).toEqual([[], [[0, 1]]]);
  });

  it('chodník ležící celý v šířce vozovky parapet nemá', () => {
    expect(edges([deck(0, 0, 7), deck(1, 5, 1.5)], 1)).toEqual([[], []]);
  });

  it('souběžná deska jen v části délky přeruší parapet jen tam', () => {
    const [[a], b] = [edges([deck(0, 0, 5), deck(1, -6, 2, 8, 30)], 0)[0], edges([deck(0, 0, 5), deck(1, -6, 2, 8, 30)], 0)[1]];
    expect(a[0]).toBeCloseTo(0.5, 1);
    expect(a[1]).toBe(1);
    expect(b).toEqual([[0, 1]]);
  });

  it('deska v jiné výšce (nadjezd) a železnice parapet neruší', () => {
    expect(edges([deck(0, 0, 5), deck(1, 6, 5, 12)], 0)[1]).toEqual([[0, 1]]);
    expect(edges([deck(0, 0, 5), { ...deck(1, 6, 5), rail: true }], 0)[1]).toEqual([[0, 1]]);
  });

  it('navazující úsek téže cesty parapet neruší', () => {
    const segs = [deck(0, 0, 5), { ...deck(0, 0, 5), ax: 60, bx: 60, az: 0, bz: 40 }];
    expect(edges(segs, 0)).toEqual([[[0, 1]], [[0, 1]]]);
  });

  it('část úseku má výšky podle sklonu', () => {
    const s = subSeg({ ...deck(0, 0, 5), hb: 14 }, 0.5, 1);
    expect([s.ax, s.bx, s.ha, s.hb]).toEqual([30, 60, 11, 14]);
  });
});

describe('stromy pod mosty', () => {
  it('vyřadí jen stromy, které by prorostly deskou', () => {
    // x: 0 = mimo most, 1 = pod nízkou deskou, 2 = pod vysokou deskou, 3 = na desce; infos = pořadí a výška 7 m, první dva jsou z OSM
    const matrices = new Float32Array(4 * 16), infos = new Float32Array(12);
    for (let i = 0; i < 4; i++) { matrices.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, i, i === 3 ? 9 : 1, 0, 1], i * 16); infos.set([i, i, 7], i * 3); }
    const t = { matrices, infos, count: 4, fixed: 2 };
    expect(dropTreesThroughDecks(t, (x) => [null, 6, 15, 9][x])).toBe(3);
    expect([0, 1, 2].map((i) => [t.matrices[i * 16 + 12], t.infos[i * 3]])).toEqual([[0, 0], [2, 2], [3, 3]]);
    expect(t.fixed).toBe(1);
  });

  it('zúží i korunu, do které deska zasahuje jen za posledním krokem hledání', () => {
    // lípa 4,3 m, deska začíná 4,27 m od kmene; krok hledání 0,25 m končí na 4,25 m
    const matrices = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const t = { matrices, infos: new Float32Array([KIND.lipa, 0, 14]), count: 1, fixed: 1 };
    dropTreesThroughDecks(t, (_x, z) => (z >= 4.27 ? 8 : null));
    expect(t.matrices[0]).toBeLessThan(1);
    expect(t.matrices[0] * TREE_SHAPE.lipa.radius).toBeLessThanOrEqual(4.27);
  });

  it('stromu vedle mostu zúží korunu po hranu desky, vzdálený nechá', () => {
    // lípa (koruna 4,3 m) 3,5 m od hrany desky ve výšce 8 m a druhá 20 m od ní
    const matrices = new Float32Array(2 * 16), infos = new Float32Array([KIND.lipa, 0, 14, KIND.lipa, 0, 14]);
    for (const [i, z] of [3.5, 20].entries()) matrices.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, z, 1], i * 16);
    const t = { matrices, infos, count: 2, fixed: 2 };
    expect(dropTreesThroughDecks(t, (_x, z) => (z <= 0 ? 8 : null))).toBe(2);
    expect(t.matrices[0] * TREE_SHAPE.lipa.radius).toBeLessThanOrEqual(3.5);
    expect(t.matrices[0]).toBeGreaterThan(.7);
    expect(t.matrices[5]).toBe(1);
    expect(t.matrices[16]).toBe(1);
  });
});

it('staničení šikmé desky nezávisí na příčném posunu', () => {
  const d = deckFrame(10, -5, 40, 35);
  for (const offset of [-12, 0, 12]) {
    const x = 25 + offset * d.uz, z = 15 - offset * d.ux;
    expect(d.station(x, z)).toBeCloseTo(25);
    expect(d.offset(x, z)).toBeCloseTo(offset);
  }
});

describe('nájezd na břeh', () => {
  it('respektuje úřední podjezdnou výšku Troji i běžnou říční rezervu', () => {
    expect(bridgeClearance('troja')).toBe(7);
    expect(bridgeClearance('stvanice')).toBe(6.5);
    expect(bridgeClearance()).toBe(6.5);
    expect(bridgeClearance('troja', true)).toBe(1.1);
  });

  it('derives the floating deck from local water level and aligns its landing with the route endpoint', () => {
    const height = floatingDeckHeight(-4.4);
    const pad = floatingLanding(10, 20, 0, 8, height, 1.25)!;
    expect(height).toBeCloseTo(-3.3);
    expect([pad.ax, pad.az, pad.bx, pad.bz, pad.ha, pad.hb, pad.hw]).toEqual([10, 20, 10, 18.5, height, height, 1.25]);
  });

  it('resolves rounding differences at shared deck profiles without changing distinct levels', () => {
    expect(mergeDeckHeight(null, 7)).toBe(7);
    expect(mergeDeckHeight(7, 7.0036)).toBe(7);
    expect(mergeDeckHeight(7, 7.03)).toBe(7.03);
  });

  it('rejects a landing without a valid axis or deck elevation', () => {
    expect(floatingLanding(0, 0, 0, 0, 1, 1)).toBeNull();
    expect(floatingLanding(0, 0, 1, 0, Number.NaN, 1)).toBeNull();
  });

  it('splits steep paths into treads with risers no higher than 8 cm', () => {
    const treads = stairTreads({ ax: 0, az: 0, bx: 4, bz: 0, ha: 0, hb: 2.4, hw: 1 });
    expect(treads.length).toBeGreaterThanOrEqual(30);
    expect(Math.max(...treads.slice(1).map((step, i) => Math.abs(step.ha - treads[i].ha)))).toBeLessThanOrEqual(0.08 + 1e-9);
    expect(treads.at(-1)?.hb).toBeCloseTo(2.4);
    expect(stairTreads({ ax: 0, az: 0, bx: 0, bz: 0, ha: 0, hb: 1, hw: 1 })).toEqual([]);
    const floor = stairFloor({ ax: 0, az: 0, bx: 4, bz: 0, ha: 0, hb: 2.4, hw: 1 });
    const heights = Array.from({ length: 41 }, (_, i) => floor(i / 10, 0) ?? NaN);
    expect(heights.every(Number.isFinite)).toBe(true);
    expect(Math.max(...heights.slice(1).map((h, i) => Math.abs(h - heights[i])))).toBeLessThanOrEqual(0.08 + 1e-9);
    expect(floor(2, 1.4)).toBeNull();
  });

  it('při sestupu vede kolizi po nášlapech nad nosnou deskou', () => {
    const seg = { ax: 0, az: 0, bx: 4, bz: 0, ha: 2.4, hb: 0, hw: 1 };
    const floor = stairFloor(seg);
    for (const tread of stairTreads(seg)) {
      expect(floor((tread.ax + tread.bx) / 2, 0)).toBeCloseTo(tread.ha);
      expect(tread.ha + 1e-9).toBeGreaterThanOrEqual(seg.ha * (1 - tread.ax / seg.bx));
    }
  });

  it('prodlouží volný konec po ose a zohlední sníženou hladinu úseku řeky', () => {
    const path = bankApproach(0, 0, 10, 0, -9.45, x => x <= -20, () => -5);
    expect(path).toEqual([-8, 0, -16, 0, -20, 0]);
  });

  it('nevyrobí rampu, když v dosažitelném směru není opěrný terén', () => {
    expect(bankApproach(0, 0, 10, 0, -9.45, () => false, () => -5, 40)).toBeNull();
  });

  it('odmítne samostatnou desku s příliš velkým volným skokem k terénu', () => {
    expect(deckMeetsGround(10.2, 10)).toBe(true);
    expect(deckMeetsGround(12.5, 10)).toBe(true);
    expect(deckMeetsGround(12.51, 10)).toBe(false);
    expect(deckMeetsGround(Number.NaN, 10)).toBe(false);
  });
});

describe('zábradlí přístavní cesty', () => {
  it('použije pouze stranu s vodou 3 nebo 6 m za hranou, jinak žádnou', async () => {
    const { portWaterSide } = await import('../../src/world/bridgeEdges');
    const seg = { ax: 0, az: 0, bx: 10, bz: 0, ha: 0, hb: 0, hw: 2 };
    const samples: number[] = [];
    const water = (_x: number, z: number) => { samples.push(z); return z === -8; };
    expect(portWaterSide(seg, 1, water)).toBe(true);
    expect(samples).toEqual([-5, -8]);
    expect(portWaterSide(seg, -1, water)).toBe(false);
    expect(portWaterSide(seg, 1, () => false)).toBe(false);
    expect(portWaterSide({ ...seg, ax: 10, bx: 0 }, -1, water)).toBe(true);
  });
});

describe('zábradlí neprorůstá pruhem vyšší desky', () => {
  const low: DeckSeg = { ax: 0, az: 0, bx: 10, bz: 0, ha: 5, hb: 5, hw: 4, way: 1 };
  const over = (h: number): DeckSeg => ({ ax: 0, az: 2, bx: 10, bz: 2, ha: h, hb: h, hw: 5, way: 2 });
  const cut = (h: number, asphalt: number) => ([1, -1] as const).map((side) => outerEdge(low, side, () => [low, over(h)], () => asphalt)).filter((e) => e.length).length;
  it('deska o 0,8 m výš hranu uvnitř své vozovky zakryje', () => expect(cut(5.8, 3)).toBe(1));
  it('nad chodníkem vyšší desky zábradlí zůstane', () => expect(cut(5.8, 1)).toBe(2));
  it('deska o dva metry výš ji nechá být', () => expect(cut(7, 3)).toBe(2));
});
