import { describe, expect, it } from 'vitest';
import { FurnitureShade, FURN_SHADE_REACH } from '../../src/city/furnitureShade';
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
  it('rub i hrany tabule jsou šedé, líc v barvě druhu dopravy a před sloupkem', () => {
    const { pos, nrm, col } = stopPoleMesh('tram');
    const colors = (side: number) => {
      const out = new Set<string>();
      for (let i = 0; i < pos.length; i += 3) if (pos[i + 1] > 2.19 && pos[i + 1] < 2.81 && Math.abs(pos[i]) > 0.2 && nrm[i + 2] * side > 0.5) out.add([col[i], col[i + 1], col[i + 2]].map((v) => v.toFixed(2)).join());
      return [...out];
    };
    expect(colors(1)).toHaveLength(1); expect(colors(-1)).toHaveLength(1);
    expect(colors(1)).not.toEqual(colors(-1));
    const edges = new Set<string>();
    for (let i = 0; i < pos.length; i += 3) if (pos[i + 1] > 2.19 && pos[i + 1] < 2.81 && Math.abs(pos[i]) > 0.2 && nrm[i + 2] > -0.5) edges.add([col[i], col[i + 1], col[i + 2]].map((v) => v.toFixed(2)).join());
    expect([...edges]).toEqual(colors(1));
    const front = Math.min(...Array.from({ length: pos.length / 3 }, (_, i) => (pos[i * 3 + 1] > 2.19 ? pos[i * 3 + 2] : 0)));
    expect(front).toBeLessThan(-0.04);
  });
});
