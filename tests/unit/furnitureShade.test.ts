import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { FurnitureShade, FURN_SHADE_REACH } from '../../src/city/furnitureShade';
import { routeColors } from '../../src/transit/routePalette';
import { stopPoleMesh } from '../../src/transit/stopProps';
import type { ContactShade } from '../../src/vehicles/contactShade';

describe('skvrny pod mobiliářem', () => {
  const spots: number[][] = [];
  const shade = { feetEnabled: true, addFeet: (...a: number[]) => spots.push(a) } as unknown as ContactShade;
  const furniture = { forEachNear: (_x: number, _z: number, _r: number, cb: (k: 'bench' | 'bollard', x: number, z: number, h: number, y: number) => void) => { cb('bench', 10, 0, Math.PI / 2, 2); cb('bollard', 3, 0, 0, 2); } };
  const lamps = { forEachNear: (_x: number, _z: number, _r: number, cb: (x: number, y: number, z: number) => void) => cb(1, 2, 0) };

  it('lavička má dvě skvrny podél sebe, lampa i sloupek po jedné; nejbližší jsou první', () => {
    spots.length = 0;
    new FurnitureShade(furniture, lamps).add(shade, { x: 0, y: 3.6, z: 0 });
    expect(spots).toHaveLength(4);
    expect(spots.slice(0, 2).map((s) => [s[0], s[3]])).toEqual([[1, 0.5], [3, 0.35]]);
    // natočení o 90°: délka lavičky leží podél osy z
    for (const [x, y, z] of spots.slice(2)) { expect(x).toBeCloseTo(10, 6); expect(y).toBe(2); expect(Math.abs(z)).toBeCloseTo(0.55, 6); }
  });

  it('lampa těsně za dosahem je vybraná předem a po posunu kamery plynule naskočí', () => {
    spots.length = 0;
    const near = { forEachNear: (x: number, z: number, r: number, cb: (x: number, y: number, z: number) => void) => { if (Math.hypot(28.05 - x, z) < r) cb(28.05, 2, 0); } };
    const s = new FurnitureShade({ forEachNear: () => {} }, near);
    s.add(shade, { x: 0, y: 2, z: 0 });
    s.add(shade, { x: 3.95, y: 2, z: 0 });
    expect(spots[0][4]).toBe(0);
    expect(spots[1][4]).toBeCloseTo(0.85 * (FURN_SHADE_REACH - 24.1) / 8, 3);
  });

  it('s vypnutou tabulkou nic nesbírá', () => {
    let asked = 0;
    const count = { forEachNear: () => { asked++; } };
    new FurnitureShade(count, count).add({ feetEnabled: false } as unknown as ContactShade, { x: 0, y: 0, z: 0 });
    expect(asked).toBe(0);
  });

  it('na hranici dosahu skvrna mizí', () => {
    spots.length = 0;
    new FurnitureShade({ forEachNear: () => {} }, lamps).add(shade, { x: 1 + FURN_SHADE_REACH, y: 2, z: 0 });
    expect(spots[0][4]).toBe(0);
  });
});

describe('označník zastávky', () => {
  it('oba líce jsou světlé, přední líc je před tmavým sloupkem a model má nejvýš 48 trojúhelníků', () => {
    const { pos, nrm, col, verts } = stopPoleMesh('tram');
    const paper = new Color('#fff9ef').toArray();
    const steel = new Color('#555').toArray();
    const line = new Color(routeColors('tram').color).toArray();
    const faces = { front: [] as number[], back: [] as number[] };
    const pole: number[] = [];
    for (let i = 0; i < pos.length; i += 3) {
      const [x, y, z] = pos.subarray(i, i + 3);
      if (Math.abs(x) < 0.041 && Math.abs(z) < 0.041 && y <= 2.25) pole.push(i);
      if (y < 2.19 || Math.abs(x) < 0.2) continue;
      if (nrm[i + 2] < -0.5) faces.front.push(i);
      if (nrm[i + 2] > 0.5) faces.back.push(i);
    }

    for (const face of Object.values(faces)) {
      expect(face.length).toBeGreaterThan(0);
      // mimo svislý pruh v barvě druhu dopravy je deska u krajů bílá
      const board = face.filter((i) => !line.every((value, j) => Math.abs(col[i + j] - value) < 1e-6));
      expect(board.length).toBeGreaterThan(0);
      expect(board.length).toBeLessThan(face.length);
      for (const i of board) paper.forEach((value, j) => expect(col[i + j]).toBeCloseTo(value, 6));
    }
    expect(pole.length).toBeGreaterThan(0);
    for (const i of pole) steel.forEach((value, j) => expect(col[i + j]).toBeCloseTo(value, 6));
    expect(Math.max(...faces.front.map(i => pos[i + 2]))).toBeLessThan(Math.min(...pole.map(i => pos[i + 2])));
    expect(verts / 3).toBeLessThanOrEqual(48);
  });
});
