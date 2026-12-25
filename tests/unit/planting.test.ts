// Osázení dlaždice (#208): druh podle OSM a místa, volné cesty, hustota z nastavení, živé ploty.
import { describe, it, expect } from 'vitest';
import type { TileData } from '../../src/data/types';
import { BROAD, KIND, NEEDLE, TREE_KINDS, UNKNOWN } from '../../src/world/treeKinds';
import { PlantMask, kindAt, plantTile, treesAshore } from '../../src/world/planting';
import { TREE_SHAPE } from '../../src/world/treeShapes';
import { addLawns } from '../../src/world/lawns';

const F = (a: number[]) => Float32Array.from(a);
const tile = (over: Partial<TileData> = {}): TileData => ({ tx: 0, tz: 0, buildings: [], roads: [], rails: [], areas: [], pois: [], trees: F([]), treeInfo: F([]), hedges: F([]), ...over });
const flat = () => 10, dry = () => false;
const park = { id: 1, k: 'park' as const, p: F([50, 50, 450, 50, 450, 450, 50, 450]) };

describe('druh stromu', () => {
  it('druh z OSM zůstane, jehličnatý dostane jehličnan, listnatý nikdy', () => {
    const needles = (k: number) => !!TREE_SHAPE[TREE_KINDS[k]].needles;
    expect(kindAt(KIND.briza, 'street', 3, 4, 0.5, 0.9)).toBe(KIND.briza);
    for (let i = 0; i < 200; i++) {
      const u = i / 200, x = i * 37, z = i * 91;
      expect(needles(kindAt(NEEDLE, 'park', x, z, u, u))).toBe(true);
      for (const place of ['street', 'park', 'wood', 'water'] as const) expect(needles(kindAt(BROAD, place, x, z, u, 1 - u))).toBe(false);
    }
  });
  it('sousedé ze stejné skupiny mají stejný druh', () => {
    expect(kindAt(UNKNOWN, 'park', 100, 100, 0.1, 0.2)).toBe(kindAt(UNKNOWN, 'park', 120, 110, 0.9, 0.5));
  });
});

describe('osázení dlaždice', () => {
  it('strom z OSM stojí na svém místě v uvedené výšce a počítá se mezi pevné', () => {
    const t = plantTile(tile({ trees: F([100, 200, 110, 200]), treeInfo: F([KIND.lipa, 9, KIND.smrk, 0]) }), 500, flat, dry)!;
    expect([t.count, t.fixed]).toEqual([2, 2]);
    expect([...t.matrices.slice(12, 15)]).toEqual([100, 10, 200]);
    expect(t.infos[0]).toBe(KIND.lipa);
    expect(t.infos[2]).toBe(9);
    expect(t.matrices[5] * TREE_SHAPE.lipa.height).toBeCloseTo(9, 4);
  });
  it('stromky u Maiselovy synagogy: holý kmen nad lucernami, malá koruna', () => {
    const t = plantTile(tile({ tx: -1, tz: -1, trees: F([-195.5, -136.9, -196.2, -145.1]), treeInfo: F([BROAD, 0, BROAD, 0]) }), 500, flat, dry)!, s = TREE_SHAPE.kulovity;
    for (const i of [0, 1]) {
      const wide = Math.hypot(t.matrices[i * 16], t.matrices[i * 16 + 2]), tall = t.matrices[i * 16 + 5];
      expect(t.infos[i * 3]).toBe(KIND.kulovity);
      expect(s.base * tall).toBeGreaterThan(2.8);
      expect(s.height * tall).toBeGreaterThanOrEqual(4.99);
      expect(s.height * tall).toBeLessThanOrEqual(5.51);
      expect(s.radius * wide).toBeGreaterThan(1.1);
      expect(s.radius * wide).toBeLessThan(1.56);
    }
  });
  it('koruna na Starém Městě nezasahuje do fasády, jinde zůstane', () => {
    const at = (x: number) => { const house = { id: 3, p: F([x + 2, 50, x + 30, 50, x + 30, 150, x + 2, 150]), h: 15 };
      const t = plantTile(tile({ tx: Math.floor(x / 500), buildings: [house], trees: F([x, 100]), treeInfo: F([KIND.platan, 0]) }), 500, flat, dry)!;
      return { r: TREE_SHAPE.platan.radius * Math.hypot(t.matrices[0], t.matrices[2]), h: TREE_SHAPE.platan.height * t.matrices[5], info: t.infos[2] }; };
    const near = at(100), far = at(600);
    expect(near.r).toBeLessThan(2);
    expect(near.h).toBeGreaterThan(4);
    expect(near.info).toBeCloseTo(near.h, 3);
    expect(far.r).toBeGreaterThan(3.5);
  });
  it('náhodné stromy v parku nestojí na cestě, v budově ani na hřišti', () => {
    const road = { id: 2, p: F([50, 250, 450, 250]), w: 6, t: 'footway' }, b = { id: 3, p: F([100, 100, 200, 100, 200, 200, 100, 200]), h: 10 };
    const pitch = { id: 4, k: 'pitch' as const, p: F([300, 300, 400, 300, 400, 400, 300, 400]) };
    const t = plantTile(tile({ areas: [park, pitch], roads: [road], buildings: [b] }), 500, flat, dry)!;
    expect(t.fixed).toBe(0);
    expect(t.count).toBeGreaterThan(200);
    for (let i = 0; i < t.count; i++) {
      const x = t.matrices[i * 16 + 12], z = t.matrices[i * 16 + 14];
      expect(Math.abs(z - 250)).toBeGreaterThan(3);
      expect(x > 102 && x < 198 && z > 102 && z < 198).toBe(false);
      expect(x > 302 && x < 398 && z > 302 && z < 398).toBe(false);
    }
  });
  it('park v sadu nepřidává náhodné stromy, lesík uvnitř sadu ano', () => {
    const orchard = { id: 5, k: 'orchard' as const, p: F([100, 100, 300, 100, 300, 300, 100, 300]) }, wood = { id: 6, k: 'forest' as const, p: F([150, 150, 200, 150, 200, 200, 150, 200]) };
    const t = plantTile(tile({ areas: [park, orchard, wood] }), 500, flat, dry)!;
    let inWood = 0;
    for (let i = 0; i < t.count; i++) {
      const x = t.matrices[i * 16 + 12], z = t.matrices[i * 16 + 14], w = x > 149 && x < 201 && z > 149 && z < 201;
      if (w) inWood++;
      expect(!w && x > 102 && x < 298 && z > 102 && z < 298).toBe(false);
    }
    expect(inWood).toBeGreaterThan(5);
  });
  it('je deterministické a po zkrácení na polovinu zůstanou stromy po celém parku', () => {
    const src = tile({ areas: [park, { ...park, id: 5, k: 'forest', p: F([0, 460, 500, 460, 500, 500, 0, 500]) }] });
    const a = plantTile(src, 500, flat, dry)!, b = plantTile(src, 500, flat, dry)!;
    expect(a.matrices).toEqual(b.matrices);
    const half = Math.round(a.count / 2), z = Array.from({ length: half }, (_, i) => a.matrices[i * 16 + 14]);
    expect(z.filter((v) => v >= 460).length).toBeGreaterThan(20);
    expect(z.filter((v) => v < 250).length).toBeGreaterThan(40);
  });
  it('živý plot: instance podél úseku, výška a pevné pořadí', () => {
    const t = plantTile(tile({ hedges: F([10, 10, 13, 14, 1.5, KIND.plot]) }), 500, flat, dry)!;
    expect([t.count, t.fixed, t.infos[0]]).toEqual([1, 1, KIND.plot]);
    expect(Math.hypot(t.matrices[0], t.matrices[2])).toBeCloseTo(2.5 * 1.06, 4);
    expect(t.matrices[0] / t.matrices[2]).toBeCloseTo(3 / 4, 4);
    expect(t.matrices[5]).toBe(1.5);
  });
  it('prázdná dlaždice nemá stromy; maska mimo rozsah neblokuje', () => {
    expect(plantTile(tile(), 500, flat, dry)).toBeNull();
    const m = new PlantMask(0, 0, 100);
    m.addLine([10, 10, 50, 10], 3);
    expect([m.blocked(30, 11), m.blocked(30, 20), m.blocked(-5, 10), m.blocked(500, 10)]).toEqual([true, false, false, false]);
  });
});

describe('stromy u vody', () => {
  /** řeka zaplavuje zemi západně od x = 100 */
  const sunk = (x: number) => x < 100;
  it('strom z mapy se posune na nejbližší suché místo, ostatní zůstanou na místě', () => {
    const t = tile({ trees: F([94, 200, 130, 200]), treeInfo: F([KIND.lipa, 9, KIND.smrk, 7]) });
    treesAshore(t, 500, sunk);
    expect(t.trees[0]).toBeGreaterThanOrEqual(100);
    expect(Math.hypot(t.trees[0] - 94, t.trees[1] - 200)).toBeLessThan(7.5);
    expect([...t.trees.slice(2)]).toEqual([130, 200]);
    expect([...t.treeInfo]).toEqual([KIND.lipa, 9, KIND.smrk, 7]);
  });
  it('na silnici se neposune a bez suchého místa v dosahu se vynechá', () => {
    const road = { id: 5, p: F([103, 100, 103, 300]), w: 8, t: 'residential' };
    const t = tile({ trees: F([94, 200, 60, 200]), treeInfo: F([KIND.lipa, 9, KIND.smrk, 7]), roads: [road] as never });
    treesAshore(t, 500, sunk);
    expect(t.trees.length).toBe(2);
    expect(t.trees[0]).toBeGreaterThanOrEqual(108);
    expect([...t.treeInfo]).toEqual([KIND.lipa, 9]);
  });
  it('strom se vyhne chodníku i mostu', () => {
    const road = { id: 5, p: F([107, 100, 107, 300]), w: 4, t: 'residential' }, bridge = { id: 6, p: F([60, 205, 160, 205]), w: 6, t: 'service', bridge: 1 };
    const t = tile({ trees: F([97, 200]), treeInfo: F([KIND.lipa, 9]), roads: [road, bridge] as never });
    treesAshore(t, 500, sunk);
    expect(Math.abs(t.trees[0] - 107)).toBeGreaterThan(4.4);
    expect(Math.abs(t.trees[1] - 205)).toBeGreaterThan(3.9);
  });
  it('posunuté stromy se nesejdou na jednom místě ani u stojícího stromu', () => {
    const t = tile({ trees: F([97, 200, 96, 200, 98, 201, 101, 200]), treeInfo: F([KIND.lipa, 9, KIND.lipa, 9, KIND.lipa, 9, KIND.smrk, 9]) });
    treesAshore(t, 500, sunk);
    expect(t.trees.length).toBe(8);
    for (let i = 0; i < 8; i += 2) for (let j = 0; j < i; j += 2) expect(Math.hypot(t.trees[i] - t.trees[j], t.trees[i + 1] - t.trees[j + 1])).toBeGreaterThan(1.7);
  });
  it('suchá dlaždice nechá data beze změny', () => {
    const trees = F([130, 200]), t = tile({ trees, treeInfo: F([KIND.lipa, 9]) });
    treesAshore(t, 500, sunk);
    expect(t.trees).toBe(trees);
  });
  it('náhodná výsadba vodu vynechá a na suchu se nezmění', () => {
    const src = tile({ areas: [{ ...park, k: 'forest' as const }] }), all = plantTile(src, 500, flat, dry)!, some = plantTile(src, 500, flat, dry, sunk)!;
    const xs = (a: typeof all) => Array.from({ length: a.count }, (_, i) => a.matrices[i * 16 + 12]);
    expect(xs(some)).toEqual(xs(all).filter((x) => !sunk(x)));
    expect(some.count).toBeLessThan(all.count);
  });
});

describe('svahy zářezů u tunelů', () => {
  const slope = (x: number) => x * 0.5, trees = { trees: F([-2990, 300, -2700, 400]), treeInfo: F([KIND.lipa, 9, 255, 0]) };
  const wood = { id: 9, k: 'forest' as const, p: F([-2990, 300, -2800, 300, -2800, 480, -2990, 480]) };
  const road = { id: 2, p: F([-2880, 0, -2880, 200]), w: 8, t: 'trunk' };
  const at = (tx: number, tz: number, areas: TileData['areas'], h: (x: number, z: number) => number = slope) => plantTile(tile({ tx, tz, areas, roads: [road], ...trees }), 500, h, dry)!;
  it('dostanou trávu a keře mimo vozovku, ostatní stromy zůstanou stejné', () => {
    const areas: TileData['areas'] = [wood];
    addLawns(areas, -3000, 0, 500);
    expect(areas.map((a) => a.id)).toContain(-4701);
    const before = at(-6, 0, [wood]), after = at(-6, 0, areas), extra = after.count - before.count;
    expect(extra).toBeGreaterThan(30);
    expect(after.fixed - before.fixed).toBe(extra);
    for (let i = 2; i < after.fixed; i++) {
      expect(after.infos[i * 3]).toBe(KIND.ker);
      expect(Math.abs(after.matrices[i * 16 + 12] + 2880)).toBeGreaterThan(4);
    }
    expect([...after.matrices.slice(after.fixed * 16)]).toEqual([...before.matrices.slice(before.fixed * 16)]);
    expect([...after.infos.slice(0, 6)]).toEqual([...before.infos.slice(0, 6)]);
  });
  it('na rovině keře nejsou', () => {
    const areas: TileData['areas'] = [];
    addLawns(areas, -3000, 0, 500);
    expect(at(-6, 0, areas, flat).count).toBe(2);
  });
});
