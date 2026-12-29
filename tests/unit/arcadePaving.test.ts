import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeGardens, gardenFile } from '../../src/data/gardenCodec.mjs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { GROUND_MATERIAL, GroundMaterialMask, MATERIAL_ID } from '../../src/world/groundMaterialMask';
import { paintGround } from '../../src/world/groundPaint';

it('30323556 má u prvního pilíře dlažbu až ke zdi a před pilířem trávu', async () => {
  const tile = decodeTile(readFileSync('public/data/world/t_2_1.bin'));
  const gardens = await decodeGardens(readFileSync('public/data/gardens/' + gardenFile(2, 1)), 2, 1);
  const rect = { minX: 1334, minZ: 534, maxX: 1350, maxZ: 550 };
  const canvas = new Proxy({}, { get: () => () => undefined, set: () => true }) as OffscreenCanvasRenderingContext2D;
  const materials = new GroundMaterialMask(rect, 32);
  paintGround(canvas, rect, 32, {
    areas: [], rails: [], gardens, materials,
    buildings: tile.buildings.map((b) => b.p),
    roads: tile.roads.filter((r) => r.id === 1170982752),
  });
  const at = (x: number, z: number) => materials.data[Math.floor((z - rect.minZ) * 2) * 32 + Math.floor((x - rect.minX) * 2)] & MATERIAL_ID;
  expect(at(1340.75, 541.75)).toBe(GROUND_MATERIAL.paving);
  expect(at(1341.25, 541.75)).toBe(GROUND_MATERIAL.paving);
  expect(at(1339.75, 541.75)).toBe(GROUND_MATERIAL.none);
});
