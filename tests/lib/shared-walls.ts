// Domy všech dlaždic postavené jako ve workeru (bez střech IPR) a plán splývajících stěn blízké a vzdálené úrovně.
import { readFileSync } from 'node:fs';
import { decodeBase, decodeLod, decodeTerrain, decodeTile, tileFile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { buildingGrid, lodWallPlan, markArcades, markFreeEdges, markGableEdges, markShopEdges, seatParts, tileWallPlan, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { isBuildingPassage } from '../../src/world/passageRoad';
import { passagePlanner } from '../../src/world/passagePlan';
import { highFoot } from '../../src/world/roofHeights';
import { publishedHeights, raise } from './roof-heights';

const read = (f: string): ArrayBuffer => Uint8Array.from(readFileSync(new URL(`../../public/data/${f}`, import.meta.url))).buffer;

export function* sharedWallTiles() {
  const terrain = decodeTerrain(unpackTerrainSync(read('terrain.bin'))), heights = publishedHeights();
  const height = (x: number, z: number): number => sampleHeight(terrain, x, z);
  const levels = (p: ArrayLike<number>) => {
    let base = Infinity;
    for (let i = 0; i < p.length; i += 2) base = Math.min(base, height(p[i], p[i + 1]));
    return { base, max: highFoot(p, height) };
  };
  const passagesAt = passagePlanner(decodeBase(read('world/base.bin')).passages.filter(isBuildingPassage), height);
  for (const { tx, tz, buildings } of decodeLod(read('world/lod.bin')).tiles) {
    const file = tileFile(tx, tz), tile = decodeTile(read(`world/${file}`));
    raise(tile.buildings, terrain, heights);
    raise(buildings, terrain, heights);
    const placed = tile.buildings.filter((rec) => !isHiddenBuilding(rec)).map((rec): PlacedBuilding => {
      const { base, max } = levels(rec.p);
      return { rec, streetHeight: height, base, top: max + rec.h };
    });
    markShopEdges(placed, tile.pois, [], tile.roads);
    const grid = buildingGrid(placed);
    markGableEdges(placed, tile.roads, grid);
    seatParts(placed);
    markFreeEdges(placed, grid);
    markArcades(placed, tile.roads);
    for (const b of placed) if (!b.arcades && !b.rec.minH && b.rec.h >= 4.2) b.passage = passagesAt([b.rec.p, ...(b.rec.holes ?? [])]);
    const far = buildings.filter((b) => !isHiddenBuilding(b)).map((b) => {
      const { base, max } = levels(b.p);
      return { b: { ...b, h: b.h + max - base }, base, tx, tz };
    });
    yield { file, placed, near: tileWallPlan(placed, (tx + 0.5) * 500, (tz + 0.5) * 500), far: lodWallPlan(far, height, true) };
  }
}

/** dvojice, u kterých je blízko vidět stěna jiného domu než v dálce: [vidět blízko, vidět v dálce] */
export function changedOwners(near: { plan: { owners: [number, number][] } }, far: { plan: { owners: [number, number][] } }): [number, number][] {
  const key = (p: [number, number]): string => [...p].sort((a, b) => a - b).join('/');
  const of = new Map<string, Set<number>>();
  for (const p of near.plan.owners) of.set(key(p), (of.get(key(p)) ?? new Set()).add(p[0]));
  return far.plan.owners.filter((p) => of.has(key(p)) && !of.get(key(p))!.has(p[0])).map(([cover, cut]) => [cut, cover]);
}
