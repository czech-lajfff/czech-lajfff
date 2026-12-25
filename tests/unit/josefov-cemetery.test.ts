import { readFileSync } from 'node:fs';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { describe, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { cemeteryLayout, cemeteryStoneCells, cemeteryStoneLod, cemeteryStones, cemeteryVisible, cemeteryWalls,
  CEMETERY_CENTER, KLAUSEN_EXIT, LOCKED_GATE, STONE_TRIANGLES } from '../../src/world/josefovCemeteryLayout';

// Stejný publikovaný výřez, jaký používá hra. Bez stahování nebo přegenerování dat.
const tile = decodeTile(readFileSync(`public/data/world/${tileFile(-1, -1)}`));
const layout = cemeteryLayout(tile)!;

describe('Starý židovský hřbitov', () => {
  it('ponechá jedinou mezeru na trase u Klausové synagogy, ne u zamčené branky', () => {
    const walls = cemeteryWalls(layout);
    const dist = ([x, z]: readonly [number, number]) => Math.min(...walls.map(({ ax, az, bx, bz }) =>
      new Polyline([ax, az, bx, bz]).project(x, z).d));
    expect(dist(KLAUSEN_EXIT)).toBeCloseTo(0.72, 1);
    expect(dist(LOCKED_GATE)).toBeCloseTo(0, 3);
    const gaps = walls.flatMap((w, i) => {
      const next = walls[(i + 1) % walls.length];
      return Math.hypot(w.bx - next.ax, w.bz - next.az) > 0.1 ? [w] : [];
    });
    expect(gaps).toHaveLength(1);
  });

  it('bez mapované pěšiny průchod neotevře', () => {
    const noPaths = cemeteryLayout({ areas: tile.areas, roads: [] })!;
    expect(noPaths.exit).toBeNull();
    expect(cemeteryWalls(noPaths).some(({ ax, az, bx, bz }) =>
      new Polyline([ax, az, bx, bz]).project(...KLAUSEN_EXIT).d < 0.01)).toBe(true);
    expect(cemeteryLayout({ areas: [], roads: tile.roads })).toBeUndefined();
  });

  it('deterministicky osadí tisíce kamenů a nechá volno na pěšině', () => {
    const stones = cemeteryStones(layout);
    expect(stones.length).toBeGreaterThan(3000);
    const ratio = stones.filter((s) => s.sparse).length / stones.length;
    expect(ratio).toBeGreaterThan(0.12);
    expect(ratio).toBeLessThan(0.16);
    expect(stones).toEqual(cemeteryStones(layout));
    expect(stones.every((s) => Math.hypot(s.x + 259.5, s.z + 255) > 1.24)).toBe(true);
    expect(stones.every((s) => Math.hypot(s.x + 317.7, s.z + 256) > 1.24)).toBe(true);
    expect(stones.some((s) => s.tx < -0.2 && s.h > 0.9)).toBe(true);
  });

  it('použije plný detail jen u blízké kamery uvnitř ohrady', () => {
    expect(cemeteryStoneLod(25.99, 0, 2, true)).toBe(0);
    expect(cemeteryStoneLod(26, 0, 2, true)).toBe(1);
    expect(cemeteryStoneLod(8, 0, 2, false)).toBe(1);
    expect(cemeteryStoneLod(8, 0, 10, true)).toBe(1);
    expect(cemeteryStoneLod(48, 0, 2, false)).toBe(2);
    expect(cemeteryStoneLod(0, 0, 30, true)).toBe(2);
    expect(cemeteryVisible(...CEMETERY_CENTER, 2)).toBe(false); // Staroměstské náměstí
    expect(cemeteryVisible(0, 0, 65)).toBe(false); // i přímo nad hřbitovem
    expect(cemeteryVisible(0, 0, 2)).toBe(true);
  });

  it('nepřekročí rozpočet náhrobků ani bez ořezu frustem', () => {
    const cells = cemeteryStoneCells(cemeteryStones(layout)).map(({ x, z, stones }) => ({
      x, z, full: stones.length * STONE_TRIANGLES, sparse: stones.filter((s) => s.sparse).length * STONE_TRIANGLES,
    }));
    expect(cells.reduce((sum, c) => sum + c.full, 0)).toBe(cemeteryStones(layout).length * STONE_TRIANGLES);
    // Mřížka po metru. Ke vzdálenostem přičteme rezervu 0,71 m, takže odhad platí i mezi vzorky.
    let max = 0;
    for (let x = -375; x <= -200; x++) for (let z = -410; z <= -140; z++) {
      const tris = cells.reduce((sum, c) => {
        const d = Math.hypot(x - c.x, z - c.z);
        return sum + (d < 26.71 ? c.full : d < 48.71 ? c.sparse : 0);
      }, 0);
      max = Math.max(tris, max);
    }
    expect(max).toBeLessThan(26_000); // zbytek z 30k zůstává pro ohradu
  });
});
