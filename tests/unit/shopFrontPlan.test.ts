import { describe, expect, it } from 'vitest';
import { wallRuns } from '../../src/world/facade';
import {
  planShopFront, packShopFront, shopPlanKinds, shopFrontOpenings, shopFrontsForRing, SHOP_PACK_MIN, SHOP_PACK_TAG,
  SHOP_ENTRANCE as D, SHOP_HOME as H, SHOP_WINDOW as W, SHOP_PIER as P, SHOP_WALL as S,
} from '../../src/world/shopFrontPlan';

const kinds = (...args: Parameters<typeof planShopFront>) => planShopFront(...args).map(s => s.kind);
const unpack = (packed: number) => new Uint32Array(new Float32Array([packed]).buffer)[0] - SHOP_PACK_TAG;

describe('členění parteru', () => {
  it('pořadí POI nemění skupiny a pilíř mezi provozovnami', () => {
    expect(kinds(24.8, [16.5, 10.5])).toEqual([W, W, W, D, W, D, W, W]);
    expect(kinds(24.8, [10.5, 16.5, 16.7])).toEqual([W, W, W, D, W, D, W, W]);
  });

  it('jedna provozovna u rohu dostane vstup a výlohu, nepřeteče na příčnou stěnu', () => {
    const ring = [0, 0, 15.5, 0, 15.5, 10, 0, 10];
    expect(kinds(15.5, [0.2])).toEqual([D, W, W, W, W]);
    const fronts = shopFrontsForRing(ring, wallRuns(ring), new Map([[0, [0.2]]]), [], []);
    expect([...fronts.walls.keys()]).toEqual([0]);
  });

  it('pro rolety vrátí pouze okenní pole a nepovažuje délku stěny za plán', () => {
    const ring = [0, 0, 15.5, 0, 15.5, 10, 0, 10];
    const packed = shopFrontsForRing(ring, wallRuns(ring), new Map([[0, [0.2]]]), [], []).walls.get(0)!;
    const [entrance, window] = shopFrontOpenings(packed);
    expect(entrance.u0).toBeLessThan(window.u0);
    expect(shopFrontOpenings(packed, true)).toEqual(shopFrontOpenings(packed).slice(1));
    expect(shopFrontOpenings(15.5, true)).toEqual([]);
  });

  it('prázdná hrana nedostane prosklení', () => {
    expect(kinds(15.5, [])).toEqual([S, S, S, S, S]);
  });

  it('krytý průchod nepřebarví na výlohu ani nepřemístí jeho POI', () => {
    expect(kinds(18.6, [7, 13], { covered: [{ from: 6.4, to: 8.5 }] })).toEqual([W, W, P, W, D, W]);
  });

  it('výloha pod podloubím leží jen na jeho zadní stěně, i na zalomeném průčelí', () => {
    const ring = [0, 0, 6.2, 0, 18.6, 0, 18.6, 10, 0, 10], runs = wallRuns(ring);
    const arcade = { edge: 1, t0: 0, t1: 6.2, depth: 3 };
    const plan = shopFrontsForRing(ring, runs, new Map([[0, [2]], [1, [1.5]]]), [arcade], []);
    const front = plan.walls.get(0)!, back = plan.backs.get(arcade)!;
    expect(front).toBe(plan.walls.get(1));
    expect(front).toBeGreaterThanOrEqual(SHOP_PACK_MIN);
    expect(back).toBeGreaterThanOrEqual(SHOP_PACK_MIN);
    expect(unpack(front) >>> 12).toBe(D | (W << 2) | (P << 4) | (P << 6) | (W << 8) | (W << 10)); // přes ústí se výloha netáhne
    expect(unpack(back) >>> 12).toBe(D | (W << 2));
    expect(unpack(front) & 0xfff).toBe(372);
    expect(unpack(back) & 0xfff).toBe(124);
  });
});

 it('rozliší běžnou stěnu a zakrytý průchod i po zakódování', () => {
  const sections = planShopFront(15.5, [], { covered: [{ from: 6.3, to: 8.5 }] });
  expect(sections[0].kind).toBe(S);
  expect(sections[2].kind).toBe(P);
  expect(shopPlanKinds(packShopFront(15.5, sections))).toEqual(sections.map(section => section.kind));
});

it('krajní pole s vchodem zůstává vchodem i na jednoosém průčelí', () => {
  expect(kinds(2.5, [1], { fullFrontage: true })).toEqual([D]);
  expect(kinds(6.2, [0.2])).toEqual([D, W]);
});

it('krajní výlohy nechávají nejvýš 0,8 m pilíře a krytá pole jsou vyhrazená', () => {
  for (const length of [6.2, 9.3, 80]) {
    const sections = planShopFront(length, [], { fullFrontage: true });
    const openings = shopFrontOpenings(packShopFront(length, sections, true));
    for (const index of [0, sections.length - 1]) {
      if (sections[index].kind !== W) continue;
      const opening = openings.find(o => o.u0 <= (sections[index].from + sections[index].to) / 2 && o.u1 >= (sections[index].from + sections[index].to) / 2)!;
      expect(index === 0 ? opening.u0 + 0.13 : length - opening.u1 + 0.13).toBeLessThanOrEqual(0.800001);
    }
    expect(sections.every(section => section.kind === W || section.kind === D || section.kind === H)).toBe(true);
  }
  expect(kinds(9.3, [], { fullFrontage: true, covered: [{ from: 0, to: 1 }] })[0]).toBe(P);
});

it('krátká souvislá průčelí zachovají alespoň obytnou prosklenou plochu', () => {
  for (const length of [2.5, 6.2, 9.3]) {
    const sections = planShopFront(length, [], { fullFrontage: true });
    const bay = length / sections.length;
    const glazed = sections.reduce((sum, section) => sum + ((section.kind === D || section.kind === H) ? 1.44 * 2.8 : 2 * Math.min(4.4, bay * 0.42) * 2.51), 0);
    const original = 1.3 * 2.9 + (sections.length - 1) * 1.0 * 1.5;
    expect(glazed).toBeGreaterThanOrEqual(original);
  }
});

 it('zachová obytný portál čtyřosého souvislého průčelí na indexu 2', () => {
  expect(kinds(12.4, [], { fullFrontage: true })).toEqual([W, W, H, W]);
  expect(kinds(12.4, [], { fullFrontage: true, covered: [{ from: 6.3, to: 8.5 }] })).toEqual([W, W, P, W]);
});

it('rozliší podnik a domovní portál včetně kolize os', () => {
  expect(kinds(12.4, [1], { fullFrontage: true })).toEqual([D, W, H, W]);
  expect(kinds(12.4, [7], { fullFrontage: true })).toEqual([W, H, D, W]);
  expect(kinds(12.4, [], { fullFrontage: true })).toEqual([W, W, H, W]);
});

it('po zakódování zachová zvlášť obchodní a domovní vstup', () => {
  const sections = planShopFront(12.4, [7], { fullFrontage: true });
  const packed = packShopFront(12.4, sections, true);
  expect(shopPlanKinds(packed)).toEqual([W, H, D, W]);
  expect(shopFrontOpenings(packed)).toHaveLength(4);
  expect(shopFrontOpenings(packed, true)).toHaveLength(2);
});
