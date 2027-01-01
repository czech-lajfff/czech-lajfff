import { BufferGeometry } from 'three';
import { attachPassageCuts, passageCutTable } from '../../src/world/passageCutTable';
import { describe, expect, it } from 'vitest';
import type { RoadRec } from '../../src/data/types';
import { Collision } from '../../src/world/Collision';
import type { Terrain } from '../../src/world/Terrain';
import type { Bridges } from '../../src/world/Bridges';
import { passagePlanner } from '../../src/world/passagePlan';
import { cutsFacadeOpening, cutsFacadeWindow, inPassage, passageFacadeCuts, wallPieces } from '../../src/world/passageShape';
import { isArcade, isBuildingPassage } from '../../src/world/passageRoad';

const street = (p: number[], w = 3): RoadRec => ({ id: 28115121, p: Float32Array.from(p), w, t: 'footway', bp: 1 });
const box = [0, 0, 20, 0, 20, 14, 0, 14];
const plan = (roads: RoadRec[], rings = [box]) => passagePlanner(roads, (x) => x / 10)(rings);

describe('průchody v půdorysu domu', () => {
  it('rozezná doložený průchod od obyčejné zakryté cesty a podloubí', () => {
    const p = street([0, 0, 1, 0]);
    expect(isBuildingPassage(p)).toBe(true);
    expect(isBuildingPassage({ ...p, id: -1 })).toBe(false);
    expect(isBuildingPassage({ ...p, arc: 1 })).toBe(false);
  });

  it('chodba paláce Pachtů je průchod za plným průčelím, i když ji OSM vede jako podloubí', () => {
    const p: RoadRec = { ...street([0, 0, 1, 0]), id: 429857203, arc: 1 };
    expect(isArcade(p)).toBe(false);
    expect(isBuildingPassage(p)).toBe(true);
    expect(isArcade({ ...p, id: 1 })).toBe(true);
  });

  it('otevře jen šířku trasy, i když mapa ukončí osu těsně před fasádou', () => {
    const p = plan([street([0.6, 6, 19.5, 6])])!;
    expect(p.opens[0][3]).toEqual([[6.5, 9.5]]);
    expect(p.opens[0][1]).toEqual([[4.5, 7.5]]);
    expect(p.walls).toHaveLength(2);
    for (const s of p.walls) expect(Math.abs(s.ay - s.by)).toBeCloseTo(2);
    expect(inPassage(p, 10, 6)).toBe(true);
    expect(inPassage(p, 10, 8)).toBe(false);
  });

  it('otevře i vnitřní stěnu, ale dvůr nezastropí', () => {
    const p = plan([street([-3, 6, 23, 6])], [box, [7, 3, 13, 3, 13, 11, 7, 11]])!;
    expect(Object.keys(p.opens[1])).toHaveLength(2);
    expect(p.floors).toHaveLength(2);
    expect([2, 10, 18].map((x) => inPassage(p, x, 6))).toEqual([true, false, true]);
  });

  it('v lomu ani na křižovatce cest nevytvoří příčku', () => {
    const p = plan([street([-3, 6, 9, 6, 11, 9, 23, 9]), street([11, 9, 11, 17])])!;
    expect(p.floors).toHaveLength(1);
    expect([[9, 6], [11, 9], [11, 11], [17, 9]].every(([x, z]) => inPassage(p, x, z))).toBe(true);
    expect(p.walls.every(({ a, b }) => !inPassage(p, (a[0] + b[0]) / 2 + 0.001, (a[1] + b[1]) / 2 + 0.001)
      || !inPassage(p, (a[0] + b[0]) / 2 - 0.001, (a[1] + b[1]) / 2 - 0.001))).toBe(true);
  });

  it('nepůlí celé okno ani dveře u průchodu přes spoj líců nebo nad nadpražím', () => {
    const ring = [0, 0, 4, 0, 10, 0, 10, 5, 0, 5], starts = [0, 4, 0, 0, 0];
    const cuts = passageFacadeCuts(ring, { 1: [[0.2, 2.4]] }, starts, x => x * 0.1, 0);
    const side = cuts(0);
    expect(cutsFacadeOpening(side, 3.4, 0.6, 0)).toBe(true);
    expect(cutsFacadeOpening(side, 2.7, 0.6, 0)).toBe(false);
    const over = cuts(1);
    expect(cutsFacadeOpening(over, 5.2, 0.6, 4.3)).toBe(true);
    expect(cutsFacadeOpening(over, 5.2, 0.6, 4.8)).toBe(false);
    expect(cuts(2)).toEqual([]);
  });

  it('u jednoho pole zohlední i vyšší vzdálenější otvor na stejné straně', () => {
    const cuts = [{ lo: 0.2, hi: 0.6, top0: 4.7, top1: 4.7 }, { lo: 0.9, hi: 1.3, top0: 2.7, top1: 2.7 }];
    expect(cutsFacadeOpening(cuts, 2, 2, 4)).toBe(true);
    expect(cutsFacadeOpening(cuts, 3, 2, 4)).toBe(false);
  });

  it('ponechá okno, které průchod míjí vedle rámu nebo pod ním', () => {
    const cuts = [{ lo: 2, hi: 4, top0: 3.1, top1: 4.1 }];
    expect(cutsFacadeWindow(cuts, 1.3, 0.65, 1.2)).toBe(false);
    expect(cutsFacadeWindow(cuts, 1.4, 0.65, 1.2)).toBe(true);
    expect(cutsFacadeWindow(cuts, 2.4, 0.4, 3.6)).toBe(false);
    expect(cutsFacadeWindow(cuts, 3.8, 0.4, 3.6)).toBe(true);
    expect(cutsFacadeWindow(cuts, 3.8, 0.4, 4.2)).toBe(false);
    expect(cutsFacadeWindow(cuts, 3.8, 0.4, 4.06, 0.25)).toBe(false);
    expect(cutsFacadeWindow(cuts, 3.8, 0.4, 4.06, -0.25)).toBe(true);
  });

  it('nevyřízne kapsu, jejíž osa k fasádě nesahá, nebo míjí dům', () => {
    expect(plan([street([3, 4, 17, 4])])).toBeUndefined();
    expect(plan([street([-5, 30, 25, 30])])).toBeUndefined();
  });

  it('sloučí překrývající se výřezy bez vynechání zbytku stěny', () => {
    expect(wallPieces(9, [[0, 1], [3, 5], [4, 7]])).toEqual([[0, 1, true], [1, 3, false], [3, 7, true], [7, 9, false]]);
  });
});

describe('kolize průchodu', () => {
  it('ponechá nadpraží a boky a odstraní výřez při odstreamování dlaždice', () => {
    const terrain = { bbox: { minX: -500, maxX: 500, minZ: -500, maxZ: 500 }, heightAt: () => 0 } as unknown as Terrain;
    const collision = new Collision(terrain, { walls: [] } as unknown as Bridges);
    const p = plan([street([-3, 6, 23, 6])])!;
    collision.addTile('test', [{ rec: { id: 1, p: Float32Array.from(box), h: 12, t: 'yes' }, base: 0, top: 12, passage: p }]);
    expect(collision.rayDistance(-2, 6, 22, 6, 1)).toBeCloseTo(24);
    expect(collision.rayDistance(-2, 6, 22, 6, 6)).toBeCloseTo(2);
    expect(collision.rayDistance(10, 6, 10, 14, 1)).toBeCloseTo(1.5);
    expect(collision.inside(10, 6, 0)).toBe(false);
    expect(collision.inside(10, 10, 0)).toBe(true);
    expect(collision.inside(10, 6, 5)).toBe(true);
    collision.removeTile('test');
    expect(collision.segmentCount).toBe(0);
    expect(collision.inside(10, 10, 0)).toBe(false);
  });
});


it('při růstu tabulky zruší staré úložiště a zachová přidělený výřez', () => {
  const first = new BufferGeometry(), second = new BufferGeometry();
  const original = Float32Array.of(3, 5, 4, 4), range = Uint16Array.of(0, 1);
  let allocations = 0;
  const onDispose = () => { allocations++; };
  passageCutTable.addEventListener('dispose', onDispose);
  try {
    attachPassageCuts(first, range, original);
    const start = first.getAttribute('aPassageFacade').getX(0), { width, height } = passageCutTable.image;
    attachPassageCuts(second, range, new Float32Array(width * height * 4));
    expect(allocations).toBe(1);
    expect(passageCutTable.image.height).toBeGreaterThan(height);
    const { data } = passageCutTable.image;
    if (!data) throw new Error('Tabulka průchodů nemá obrazová data');
    expect(Array.from(data.slice(start * 4, start * 4 + 4))).toEqual([...original]);
  } finally {
    first.dispose();
    second.dispose();
    passageCutTable.removeEventListener('dispose', onDispose);
  }
});
