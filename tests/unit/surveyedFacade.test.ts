import { readFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { containsBody } from '../../src/world/buildingContainment';
import { buildTileGeometry, markArcades } from '../../src/world/buildingGeometry';
import { drawnDoors } from '../../src/world/doorFronts';
import { placeHouseNumbers, plateSize } from '../../src/world/houseNumberLayout';
import { NIGHT_MODEL_PANE } from '../../src/world/shopRooms';
import { BLACK_EAGLE, LICHTENSTEIN_ARCADE, LICHTENSTEIN_PALACE, surveyedAxis, surveyedFacade, THUN_PALACE } from '../../src/world/surveyedFacade';
import { sampleHeight } from '../../src/world/heightfield';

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

it('Okap pod atikou Lichtenštejnského paláce má světlejší líc a tmavou horní hranu', () => {
  const { buildings } = decodeTile(readFileSync('public/data/world/t_-3_-1.bin'));
  const rec = buildings.find(b => b.id === LICHTENSTEIN_PALACE)!;
  const geometry = buildTileGeometry([{ rec, base: 0, top: rec.h }], () => false)!;
  // Střed korunní římsy mezi jižním křídlem a středním rizalitem.
  const line = new Vector3(-1370.75, 0, -59.75);
  const outward = new Vector3(35.1, 0, -3.3).normalize();
  const face = new Ray(line.clone().addScaledVector(outward, 1).setY(8.055), outward.clone().negate());
  const top = new Ray(line.clone().addScaledVector(outward, 0.18).setY(9), new Vector3(0, -1, 0));
  const colourAt = (ray: Ray) => {
    const a = new Vector3(), b = new Vector3(), c = new Vector3(), hit = new Vector3();
    let distance = Infinity, colour: number[] | undefined;
    for (let i = 0; i < geometry.index.length; i += 3) {
      const start = geometry.index[i] * 3;
      a.fromArray(geometry.position, start);
      b.fromArray(geometry.position, geometry.index[i + 1] * 3);
      c.fromArray(geometry.position, geometry.index[i + 2] * 3);
      if (!ray.intersectTriangle(a, b, c, true, hit)) continue;
      const next = ray.origin.distanceTo(hit);
      if (next >= distance) continue;
      distance = next;
      colour = Array.from(geometry.color.subarray(start, start + 3));
    }
    return colour;
  };
  expect(colourAt(face)).toEqual([60, 50, 37]);
  expect(colourAt(top)).toEqual([13, 10, 9]);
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

it('Thun-Hohenštejnský palác má 13 os v rovných patrech, tři uzavřené vstupy a dodrží rozpočet', () => {
  const { buildings, roads } = decodeTile(readFileSync('public/data/world/t_-3_-1.bin'));
  const rec = buildings.find(b => b.id === THUN_PALACE)!;
  const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const streetHeight = (x: number, z: number) => sampleHeight(terrain, x, z);
  const heights = Array.from({ length: rec.p.length / 2 }, (_, i) => streetHeight(rec.p[i * 2], rec.p[i * 2 + 1]));
  const base = Math.min(...heights), top = Math.max(...heights) + rec.h;
  const info = { rec, base, top, streetHeight };
  markArcades([info], roads);
  const g = buildTileGeometry([info], () => false)!;
  const triangles = g.index.length / 3;
  console.info(`Thun-Hohenštejnský palác ${triangles} trojúhelníků`);
  expect(triangles).toBeLessThanOrEqual(2000);

  const tiers = new Map<number, Map<number, number>>();
  for (let i = 0; i < g.position.length / 3; i++) {
    const [axis, row, type] = g.extra.subarray(4 * i, 4 * i + 3);
    if (type !== NIGHT_MODEL_PANE || g.normal[3 * i + 2] < 0.9) continue;
    const panes = tiers.get(row) ?? new Map<number, number>();
    panes.set(axis, Math.min(g.position[3 * i + 1], panes.get(axis) ?? Infinity));
    tiers.set(row, panes);
  }
  for (const [row, count] of [[-4, 10], [-5, 13], [-6, 13]]) {
    const panes = tiers.get(row);
    expect(panes?.size).toBe(count);
    expect(new Set(panes?.values()).size).toBe(1);
  }

  const doors = drawnDoors(info).filter(door => door.nz > 0.9);
  expect(doors).toHaveLength(3);
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), hit = new Vector3();
  for (const { x, z, nx, nz } of doors) {
    const y = streetHeight(x, z);
    const eye = new Vector3(x + nx, y + 1.0, z + nz), ray = new Ray(eye, new Vector3(-nx, 0, -nz));
    let nearest = Infinity;
    for (let i = 0; i < g.index.length; i += 3) {
      a.fromArray(g.position, 3 * g.index[i]);
      b.fromArray(g.position, 3 * g.index[i + 1]);
      c.fromArray(g.position, 3 * g.index[i + 2]);
      if (ray.intersectTriangle(a, b, c, true, hit)) nearest = Math.min(nearest, eye.distanceTo(hit));
    }
    expect(nearest).toBeGreaterThan(1.19);
    expect(nearest).toBeLessThanOrEqual(1.221);
    expect(containsBody({ info, bottom: base - 3 }, x - nx * 0.40, z - nz * 0.40, y, streetHeight)).toBe(true);
  }
});

it('Čísla zaměřených průčelí jsou mimo dveře a 214/20 leží vlevo od malého vchodu', () => {
  const { buildings, houseNumbers } = decodeTile(readFileSync('public/data/world/t_-3_-1.bin'));
  const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const streetHeight = (x: number, z: number) => sampleHeight(terrain, x, z);
  for (const id of [BLACK_EAGLE, LICHTENSTEIN_PALACE, LICHTENSTEIN_ARCADE, THUN_PALACE]) {
    const index = buildings.findIndex(b => b.id === id);
    const rec = buildings[index], p = rec.p;
    const heights = Array.from({ length: p.length / 2 }, (_, i) => streetHeight(p[2 * i], p[2 * i + 1]));
    const info = { rec, base: Math.min(...heights), top: Math.max(...heights) + rec.h, streetHeight };
    const records = houseNumbers!.filter(a => a.building === index).map(a => ({ ...a, building: 0 }));
    const plates = placeHouseNumbers(records, [info]);
    if (id !== LICHTENSTEIN_ARCADE) expect(plates.length).toBeGreaterThan(0);

    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length, ax = p[i], az = p[i + 1], bx = p[j], bz = p[j + 1];
      const front = surveyedFacade(id, ax, az, bx, bz);
      if (!front) continue;
      const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
      for (const plate of plates) {
        const x = plate.x - ax, z = plate.z - az;
        if (Math.abs(x * uz - z * ux) > 0.02 || Math.abs(plate.nx * ux + plate.nz * uz) > 0.02) continue;
        const u = x * ux + z * uz;
        if (u < 0 || u > len) continue;
        for (const opening of front.rows.flatMap(row => row.openings).filter(o => o.kind !== 'window')) {
          const centre = surveyedAxis(front, opening.axis, ax, az) * len;
          expect(Math.abs(u - centre)).toBeGreaterThan(opening.width * len / 2 + plateSize(plate.blue)[0] / 2);
        }
      }
    }

    if (id === THUN_PALACE) {
      expect(plates.map(plate => plate.text)).toEqual(['214', '20']);
      const doors = drawnDoors(info).filter(door => door.nz > 0.9).sort((a, b) => a.x - b.x);
      expect(plates[0].x).toBeLessThan(doors[0].x - 1.8);
      expect(plates[0].x).toBeGreaterThan(doors[0].x - 2.3);
      expect(plates[0].y - streetHeight(plates[0].x, plates[0].z)).toBeCloseTo(3.1, 1);
    }
  }
});
