import { readFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { containsBody } from '../../src/world/buildingContainment';
import { buildTileGeometry, markArcades } from '../../src/world/buildingGeometry';
import { drawnDoors } from '../../src/world/doorFronts';
import { placeHouseNumbers } from '../../src/world/houseNumberLayout';
import { NIGHT_MODEL_PANE } from '../../src/world/shopRooms';
import { BLACK_EAGLE, LICHTENSTEIN_ARCADE, LICHTENSTEIN_PALACE } from '../../src/world/surveyedFacade';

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

it('Lichtenštejnský palác má nejvýš 2 500 trojúhelníků i s nízkým dílem', () => {
  const { buildings, roads } = decodeTile(Uint8Array.from(readFileSync('public/data/world/t_-3_-1.bin')).buffer);
  const info = [LICHTENSTEIN_PALACE, LICHTENSTEIN_ARCADE].map(id => buildings.find(b => b.id === id)!)
    .map(rec => ({ rec, base: 41, top: 41 + rec.h, streetHeight: () => 41 }));
  markArcades(info, roads);
  // výjimka z meze 2 000 jen pro tento dům, důvod u dat v surveyedFacade.ts
  expect(buildTileGeometry(info, () => false)!.index.length / 3).toBeLessThanOrEqual(2500);
});

it('Lichtenštejnský palác má jediný hlavní vstup a všechna tři pole arkády jsou uzavřená', () => {
  const { buildings, roads } = decodeTile(Uint8Array.from(readFileSync('public/data/world/t_-3_-1.bin')).buffer);
  const rec = buildings.find(b => b.id === LICHTENSTEIN_PALACE)!;
  const base = 41;
  const arcade = buildings.find(b => b.id === LICHTENSTEIN_ARCADE)!;
  const placed = (building: typeof rec) => ({ rec: building, base, top: base + building.h, streetHeight: () => base });
  const info = placed(rec), pavilion = placed(arcade);
  markArcades([info, pavilion], roads);
  const model = buildTileGeometry([info, pavilion], () => false)!;
  const entrance = [info, pavilion].flatMap(drawnDoors).filter(({ x, z, nx }) => x > -1375 && z < -42 && z > -114 && nx > 0.9);
  expect(entrance).toHaveLength(1);
  expect(entrance[0].z).toBeCloseTo(-67.74, 1);

  const tiers = new Map<number, number[]>();
  for (let i = 0; i < model.position.length / 3; i++) {
    const [, row, type] = model.extra.subarray(4 * i, 4 * i + 3);
    if (type !== NIGHT_MODEL_PANE || model.normal[3 * i] < 0.9) continue;
    if (!tiers.has(row)) tiers.set(row, []);
    tiers.get(row)!.push(model.position[3 * i + 1]);
  }
  expect([...tiers.keys()].sort()).toEqual([-4, -5, -6]);
  const height = (row: number) => Math.max(...tiers.get(row)!) - Math.min(...tiers.get(row)!);
  expect(height(-5)).toBeGreaterThan(height(-6));

  const { x, z, nx, nz } = entrance[0];
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), hit = new Vector3();
  // vrata v jižním poli, obě niky severně od nich
  for (const along of [0, -3.81, -7.62]) {
    const px = x - nz * along, pz = z + nx * along;
    const eye = new Vector3(px + nx, base + 1.65, pz + nz);
    const ray = new Ray(eye, new Vector3(-nx, 0, -nz));
    const hits: number[] = [];
    for (let i = 0; i < model.index.length; i += 3) {
      a.fromArray(model.position, 3 * model.index[i]);
      b.fromArray(model.position, 3 * model.index[i + 1]);
      c.fromArray(model.position, 3 * model.index[i + 2]);
      if (ray.intersectTriangle(a, b, c, true, hit)) hits.push(eye.distanceTo(hit));
    }
    // vrata mají spáru, slepé niky okno těsně před zadní stěnou; nikam se nedá projít dovnitř
    if (along === 0) expect(Math.min(...hits)).toBeCloseTo(1.212, 3);
    else {
      expect(Math.min(...hits)).toBeGreaterThan(1.19);
      expect(Math.min(...hits)).toBeLessThan(1.221);
    }
    const inside = (depth: number) => containsBody({ info: pavilion, bottom: base - 3 },
      px - nx * depth, pz - nz * depth, base, pavilion.streetHeight);
    expect(inside(-0.15)).toBe(false);
    expect(inside(0.50)).toBe(true);
  }
});
