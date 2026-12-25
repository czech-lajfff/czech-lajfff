import { BatchedMesh, Vector3 } from 'three';
import { expect, it } from 'vitest';
import type { BaseData, RoadRec } from '../../src/data/types';
import { Bridges } from '../../src/world/Bridges';
import type { Terrain } from '../../src/world/Terrain';

it('přepíná dvě lávky nezávisle a vrací i zábradlí v sousední oblasti', () => {
  // Každá lávka má jedno zábradlí za hranicí z = 250 m, druhé ve stejné oblasti jako deska.
  const bridges = [100, 400].map((x, id): RoadRec => ({
    id, p: new Float32Array([x, 249, x + 10, 249]), t: 'footway', w: 4, bridge: 1,
  }));
  const world: BaseData = {
    bbox: { minX: 0, minZ: 0, maxX: 500, maxZ: 500 },
    bridges, bridgeRails: [], water: [], passages: [], subwayEntrances: [],
  };
  const terrain: Pick<Terrain, 'heightAt' | 'bankAt' | 'isWater' | 'waterLevelAt' | 'waterLevelAsl'> = {
    heightAt: () => 1, bankAt: () => 1, isWater: () => false, waterLevelAt: () => 0, waterLevelAsl: 185.1,
  };
  const scene = new Bridges(world, terrain as Terrain);
  const mesh = scene.group.getObjectByName('bridges') as BatchedMesh;
  const visible = (x: number) => {
    scene.updateVisibility(new Vector3(x, 3, 249));
    const counts: number[] = [];
    for (let id = 0; id < mesh.instanceCount; id++) {
      if (mesh.getVisibleAt(id)) counts.push(mesh.getGeometryRangeAt(mesh.getGeometryIdAt(id))!.count);
    }
    return counts.sort((a, b) => a - b);
  };
  const close = visible(250);
  expect(close).toHaveLength(4);
  const far = visible(-600);
  expect(far).toHaveLength(2); // jen obě desky
  expect(far[0]).toBeLessThan(close[3]);
  const mixed = [close[0], far[0], close[3]].sort((a, b) => a - b);
  expect(visible(-200)).toEqual(mixed);
  expect(visible(700)).toEqual(mixed);
  expect(visible(250)).toEqual(close);
});
