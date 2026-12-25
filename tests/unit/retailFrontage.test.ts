import { describe, expect, it } from 'vitest';
import { markShopEdges, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { wallRuns } from '../../src/world/facade';
import { passagePlanner } from '../../src/world/passagePlan';
import { isFullShopPlan, packShopFront, SHOP_BLOCKED, SHOP_ENTRANCE, SHOP_WINDOW, shopFrontOpenings, shopFrontsForRing, shopPlanKinds, planShopFront } from '../../src/world/shopFrontPlan';

const retail = (t = 'retail', p = [0, 0, 20, 0, 20, 10, 0, 10]): PlacedBuilding => ({
  rec: { id: 7, p: new Float32Array(p), h: 8, t } as PlacedBuilding['rec'],
  base: 0,
  top: 8,
});

describe('obchodní parter podle značky budovy', () => {
  it('doplní vstup a výlohy na nejbližší delší uliční hranu i bez POI', () => {
    const b = retail();
    markShopEdges([b], [], [], [{ p: new Float32Array([0, -5, 20, -5]), w: 6 }]);

    expect([...b.shopEdges ?? []]).toEqual([0]);
    const points = b.shopPoints?.get(0);
    expect(points).toEqual([10]);
    const plan = planShopFront(20, points ?? []);
    expect(plan.some((cell) => cell.kind === SHOP_ENTRANCE)).toBe(true);
    expect(plan.some((cell) => cell.kind === SHOP_WINDOW)).toBe(true);
  });

  it('nepřidá automatické výlohy do haly ani do obytného domu', () => {
    const hall = retail('warehouse');
    const home = retail('residential');
    const road = [{ p: new Float32Array([0, -5, 20, -5]), w: 6 }];
    markShopEdges([hall, home], [], [], road);
    expect(hall.shopEdges).toBeUndefined();
    expect(home.shopEdges).toBeUndefined();
  });

  it('extends a mapped shop across the busy street wall run, not the rear wall', () => {
    const b = retail('apartments');
    b.rec.id = 517;
    const road = [{ p: new Float32Array([0, -5, 20, -5]), w: 6, t: 'residential', crowded: true }];
    markShopEdges([b], [{ x: 10, z: 5, k: 'cafe' }], [], road);

    expect(b.shopFullRuns).toEqual(new Set([0]));
    expect(b.shopEdges).toEqual(new Set([0]));
    const sections = planShopFront(20, [10], { fullFrontage: true });
    expect(sections.filter(({ kind }) => kind === SHOP_WINDOW).length).toBeGreaterThan(0);
    expect(sections.some(({ kind }) => kind === SHOP_ENTRANCE)).toBe(true);
    expect(sections[0].kind).toBe(SHOP_WINDOW);
  });

  it('keeps passage openings clear of windows and doors in a continuous frontage', () => {
    const sections = planShopFront(25, [4, 20], {
      fullFrontage: true,
      covered: [{ from: 12, to: 16 }],
    });
    expect(sections.some(({ kind }) => kind === SHOP_BLOCKED)).toBe(true);
    expect(sections.some(({ kind }) => kind === SHOP_WINDOW)).toBe(true);
    expect(sections.filter(({ kind }) => kind === SHOP_ENTRANCE).length).toBeGreaterThan(0);
    expect(sections.filter(({ from, to }) => from < 16 && to > 12).every(({ kind }) => kind === SHOP_BLOCKED)).toBe(true);
    for (const full of [false, true]) {
      const openings = shopFrontOpenings(packShopFront(25, sections, full));
      expect(openings.every(({ u0, u1 }) => u1 <= 12 || u0 >= 16)).toBe(true);
    }
    expect(shopPlanKinds(packShopFront(25, sections))).toEqual(sections.map(({ kind }) => kind));
    const fullPlan = packShopFront(25, sections, true);
    expect(shopPlanKinds(fullPlan)).toEqual(sections.map(({ kind }) => kind));
    expect(isFullShopPlan(fullPlan)).toBe(true);
    expect(isFullShopPlan(packShopFront(25, sections))).toBe(false);
  });

  it('reserves the actual passage opening when it exceeds the estimated width', () => {
    const ring = Float32Array.from([0, 0, 25, 0, 25, 10, 0, 10]);
    const roads = [{ p: Float32Array.from([13.9, -4, 13.9, 14]), w: 3.8 }] as Parameters<typeof passagePlanner>[0];
    const passage = passagePlanner(roads, () => 0)([ring])!;
    const [from, to] = passage.opens[0][0][0];
    const runs = wallRuns(ring), pois = new Map([[0, [4, 23]]]), full = new Set([0]);
    const approximate = [{ edge: 0, t0: 13.9 - 1.6, t1: 13.9 + 1.6 }];
    const openings = (actual: boolean) => shopFrontOpenings(shopFrontsForRing(
      ring, runs, pois, [], approximate, full, actual ? passage.opens[0] : undefined,
    ).walls.get(0)!);
    const overlaps = ({ u0, u1 }: { u0: number; u1: number }) => u0 < to && u1 > from;
    expect(openings(false).some(overlaps)).toBe(true);
    expect(openings(true).some(overlaps)).toBe(false);
  });

  it('widens glazed fields on long frontages instead of repeating small windows', () => {
    const regular = packShopFront(60, planShopFront(60, [30]));
    const full = packShopFront(60, planShopFront(60, [30], { fullFrontage: true }), true);
    // Krajní pole jsou záměrně širší v obou režimech; porovnáváme vnitřní výlohy.
    const widest = (packed: number) => Math.max(...shopFrontOpenings(packed, true)
      .filter(({ u0, u1 }) => u0 >= 7.5 && u1 <= 52.5).map(({ u0, u1 }) => u1 - u0));
    expect(widest(full)).toBeGreaterThan(widest(regular) * 2);
  });

  it('preserves a documented sgraffito facade when a shop is present', () => {
    const b = retail('apartments');
    b.rec.id = 15317893;
    const road = [{ p: new Float32Array([0, -5, 20, -5]), w: 6, t: 'residential', crowded: true }];
    markShopEdges([b], [{ x: 10, z: 5, k: 'shop' }], [], road);
    expect(b.shopFullRuns).toBeUndefined();
  });
});
