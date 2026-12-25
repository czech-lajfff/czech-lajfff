import { describe, expect, it } from 'vitest';
import { computeFloodGrid, FLOOD_SURFACE_MIN, FLOOD_SURFACE_STEP, packRiverSources } from '../../src/sim/floodModel';
import { floodPoolLevels, interpolateFlow } from '../../src/sim/floodStage';

describe('4 m river-connected flood mask', () => {
  const input = () => {
    const terrain = { x0: 0, z0: 0, cell: 4, nx: 6, nz: 6, waterLevelAsl: 185.1, heights: new Float32Array(36) };
    // Two high cells cut off a low corner. It must remain dry because it is not connected to the river.
    terrain.heights[1] = 4;
    terrain.heights[6] = 4;
    const labels = new Uint8Array(25);
    labels[12] = 1;
    return {
      terrain,
      river: { bbox: { minX: 0, minZ: 0, maxX: 20, maxZ: 20 }, cell: 4, nx: 5, nz: 5, labels },
      levels: [0, 1],
    };
  };

  it('only floods cells connected to a labelled river source and leaves a 4 m depth mask', () => {
    const result = computeFloodGrid(input());
    expect(result.wetCells).toBe(21);
    expect(result.depth).toHaveLength(25);
    expect(result.depth[12]).toBe(0); // existing river is rendered by the river mesh, not a second flood sheet
    expect(result.depth[0]).toBe(0); // low isolated hollow beyond the high cells
    expect(result.depth[2]).toBe(10); // 1.0 m depth, in decimetres
    expect(result.bounds).toEqual({ minX: 0, minZ: 0, maxX: 20, maxZ: 20 });
    const y = FLOOD_SURFACE_MIN + result.surface[2] * FLOOD_SURFACE_STEP;
    expect(y).toBeCloseTo(1, 3);
  });

  it('returns an empty result if no land lies below the supplied level', () => {
    const sample = input();
    sample.levels[1] = -1;
    const result = computeFloodGrid(sample);
    expect(result.wetCells).toBe(0);
    expect(result.bounds).toBeNull();
    expect(result.depth.every((v) => v === 0)).toBe(true);
  });
});

it('packs river source cells with their one-based pool id', () => {
  expect(Array.from(packRiverSources(Uint8Array.from([0, 1, 0, 2])))).toEqual([
    (1 << 29) | 1,
    (2 << 29) | 3,
  ]);
});

describe('hourly ČHMÚ discharge and approximate local stage', () => {
  const points = [
    { utc: '2002-08-07T00:00:00Z', flow: 120 },
    { utc: '2002-08-07T01:00:00Z', flow: 320 },
  ];

  it('interpolates consecutive hourly discharge observations and rejects a gap', () => {
    expect(interpolateFlow(points, Date.parse('2002-08-07T00:30:00Z'))).toBe(220);
    expect(interpolateFlow(points, Date.parse('2002-08-07T01:00:00Z'))).toBe(320);
    expect(interpolateFlow(points, Date.parse('2002-08-06T23:00:00Z'))).toBeNull();
    expect(interpolateFlow([
      points[0], { utc: '2002-08-07T02:00:00Z', flow: 500 },
    ], Date.parse('2002-08-07T01:00:00Z'))).toBeNull();
  });

  it('keeps quiet-water stages at baseline and increases monotonically to the labelled peak references', () => {
    const pools = [
      { id: 'staromestsky', level: 0 },
      { id: 'stvanice', level: -4.4 },
      { id: 'troja', level: -9.45 },
    ];
    expect(floodPoolLevels(120, pools, 185.1).slice(1, 4)).toEqual(new Float32Array([0, -4.4, -9.45]));
    const middle = floodPoolLevels(1500, pools, 185.1);
    const peak = floodPoolLevels(5160, pools, 185.1);
    expect(middle[1]).toBeGreaterThan(0);
    expect(middle[1]).toBeLessThan(peak[1]);
    expect(peak[1]).toBeCloseTo(6.3, 3); // Kampa reference, metres above game datum.
    expect(peak[2]).toBeCloseTo(3.9, 3); // Karlín reference, metres above game datum.
    expect(peak[3]).toBeGreaterThan(pools[2].level); // explicitly estimated Troja stage
    expect(floodPoolLevels(8000, pools, 185.1)).toEqual(peak); // model caps at the documented archive peak
  });
});
