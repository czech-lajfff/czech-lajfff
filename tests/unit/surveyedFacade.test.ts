import { readFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { buildTileGeometry } from '../../src/world/buildingGeometry';
import { drawnDoors } from '../../src/world/doorFronts';
import { placeHouseNumbers } from '../../src/world/houseNumberLayout';
import { NIGHT_MODEL_PANE } from '../../src/world/shopRooms';
import { BLACK_EAGLE } from '../../src/world/surveyedFacade';

it('U Černého orla má tři výšky oken a dva zapuštěné portály s odpovídajícími vstupy', () => {
  const { buildings, houseNumbers } = decodeTile(Uint8Array.from(readFileSync('public/data/world/t_-3_-1.bin')).buffer);
  const rec = buildings.find(b => b.id === BLACK_EAGLE)!;
  const base = 39, top = base + rec.h;
  const info = { rec, base, top, streetHeight: (x: number) => base + 0.6 - (x + 1383.5) * 0.06 };
  const geometry = buildTileGeometry([info], () => false)!;
  expect(geometry.index.length / 3).toBeLessThanOrEqual(950);

  const tiers = new Map<number, Map<number, number[]>>();
  const sideTiers = new Map<number, number[]>();
  for (let i = 0; i < geometry.position.length / 3; i++) {
    const [axis, row, type] = geometry.extra.subarray(4 * i, 4 * i + 3);
    if (type !== NIGHT_MODEL_PANE) continue;
    if (geometry.normal[3 * i] > 0.9) {
      if (!sideTiers.has(row)) sideTiers.set(row, []);
      sideTiers.get(row)!.push(geometry.position[3 * i + 1]);
    }
    if (geometry.normal[3 * i + 2] < 0.9) continue;
    if (!tiers.has(row)) tiers.set(row, new Map());
    const windows = tiers.get(row)!;
    if (!windows.has(axis)) windows.set(axis, []);
    windows.get(axis)!.push(geometry.position[3 * i + 1]);
  }
  expect([...tiers.keys()].sort()).toEqual([-1, -2, -3]);
  const heights = [];
  for (const windows of tiers.values()) {
    expect([...windows.keys()].sort()).toEqual([20, 49, 78]);
    const dimensions = [...windows.values()].map(ys => [Math.min(...ys), Math.max(...ys)]);
    expect(dimensions).toEqual(Array(3).fill(dimensions[0]));
    heights.push(dimensions[0][1] - dimensions[0][0]);
  }
  for (const [row, deck] of tiers) {
    const side = sideTiers.get(row - 4)!;
    const front = deck.get(49)!;
    expect(Math.min(...side)).toBeCloseTo(Math.min(...front), 3);
    expect(Math.max(...side)).toBeCloseTo(Math.max(...front), 3);
  }
  expect(heights[0]).toBeGreaterThan(heights[1]);
  expect(heights[1]).toBeGreaterThan(heights[2]);

  const doors = drawnDoors(info).filter(({ nz }) => nz > 0.9);
  expect(doors).toHaveLength(2);
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), hit = new Vector3();
  for (const { x, z, nx, nz } of doors) {
    const eye = new Vector3(x + nx + 0.12 * nz, info.streetHeight(x) + 1.4, z + nz - 0.12 * nx);
    const ray = new Ray(eye, new Vector3(-nx, 0, -nz));
    const hits = [];
    for (let i = 0; i < geometry.index.length; i += 3) {
      a.fromArray(geometry.position, 3 * geometry.index[i]);
      b.fromArray(geometry.position, 3 * geometry.index[i + 1]);
      c.fromArray(geometry.position, 3 * geometry.index[i + 2]);
      if (ray.intersectTriangle(a, b, c, true, hit)) hits.push(eye.distanceTo(hit));
    }
    expect(Math.min(...hits)).toBeCloseTo(1.22, 3);
    for (const offset of [-0.75, 0.75]) {
      const sx = x - nx * 0.1 + nz * offset, sz = z - nz * 0.1 - nx * offset;
      const surface = info.streetHeight(sx);
      const threshold = new Ray(new Vector3(sx, surface + 0.1, sz), new Vector3(0, -1, 0));
      const levels = [];
      for (let i = 0; i < geometry.index.length; i += 3) {
        a.fromArray(geometry.position, 3 * geometry.index[i]);
        b.fromArray(geometry.position, 3 * geometry.index[i + 1]);
        c.fromArray(geometry.position, 3 * geometry.index[i + 2]);
        if (threshold.intersectTriangle(a, b, c, true, hit)) levels.push(hit.y);
      }
      expect(levels).toHaveLength(1);
      expect(levels[0]).toBeLessThan(surface - 0.08);
    }
  }
  const records = houseNumbers!.filter(a => buildings[a.building]?.id === BLACK_EAGLE).map(a => ({ ...a, building: 0 }));
  const plates = placeHouseNumbers(records, [info]).filter(plate => plate.nz > 0.9);
  expect(plates.map(plate => plate.text)).toEqual(['205', '2']);
  const leftDoor = Math.min(...doors.map(d => d.x));
  for (const plate of plates) {
    expect(plate.x).toBeGreaterThan(leftDoor + 1.4);
    expect(plate.x).toBeLessThan(-1383.5);
  }
  console.info(`U Černého orla ${geometry.index.length / 3} trojúhelníků`);
});
