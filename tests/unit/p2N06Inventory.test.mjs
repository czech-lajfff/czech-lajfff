import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { envelopeCenter, inMunicipality, resolveRawDir } from '../../tools/ipr-3d/p2-n06-inventory.mjs';
import { buildBatch, FIRST_SLOT, LAST_SLOT } from '../../tools/ipr-3d/p2-n06-batch.mjs';

describe('Praha 2 N06 inventory geometry', () => {
  it('uses the centre of the footprint envelope, not an arbitrary vertex', () => {
    const record = { p: new Float32Array([-8, 4, 2, 4, 2, 12, -8, 12]) };
    expect(envelopeCenter(record)).toEqual([-3, 8]);
  });

  it('honours polygon holes and separate municipal islands', () => {
    const polygons = [
      [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]],
      [[[20, 20], [22, 20], [22, 22], [20, 22], [20, 20]]],
    ];
    expect(inMunicipality([2, 2], polygons)).toBe(true);
    expect(inMunicipality([5, 5], polygons)).toBe(false);
    expect(inMunicipality([21, 21], polygons)).toBe(true);
    expect(inMunicipality([12, 12], polygons)).toBe(false);
  });

  it('accepts both the shared raw-data root and its IPR subdirectory', () => {
    const root = mkdtempSync(join(tmpdir(), 'p2-n06-'));
    try {
      mkdirSync(join(root, 'ipr-3d'));
      expect(resolveRawDir(root)).toBe(join(root, 'ipr-3d'));
      expect(resolveRawDir(join(root, 'ipr-3d'))).toBe(join(root, 'ipr-3d'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('uses the p2-06 slot block and chooses eligible roofs by descending benefit', () => {
    expect(FIRST_SLOT).toBe(5640);
    expect(LAST_SLOT).toBe(5767);
    const rows = [
      { osmId: 31, iprId: 1031, result: 'candidate', benefit: 10 },
      { osmId: 11, iprId: 1011, result: 'candidate', benefit: 30 },
      { osmId: 21, iprId: 1021, result: 'candidate', benefit: 20 },
      { osmId: 41, iprId: 1041, result: 'rejected', benefit: 100 },
      { osmId: 51, iprId: 1051, result: 'candidate', benefit: Number.NaN },
    ];
    expect(buildBatch(rows).buildings).toEqual([
      { slot: 5640, id: 11, iprId: 1011 },
      { slot: 5641, id: 21, iprId: 1021 },
      { slot: 5642, id: 31, iprId: 1031 },
    ]);
    expect(buildBatch(rows, { max: 2 }).buildings).toEqual([
      { slot: 5640, id: 11, iprId: 1011 },
      { slot: 5641, id: 21, iprId: 1021 },
    ]);
    expect(() => buildBatch(rows, { firstSlot: 5000 })).toThrow('slotový blok 5640–5767');
  });

  it('nepřekročí 128 slotů ani jejich konec při přebytku shod', () => {
    const rows = Array.from({ length: 130 }, (_, index) => ({
      osmId: index + 1, iprId: 1000 + index, result: 'candidate', benefit: 130 - index,
    })).reverse();
    const { buildings } = buildBatch(rows);
    expect(buildings).toHaveLength(128);
    expect(buildings[0]).toEqual({ slot: 5640, id: 1, iprId: 1000 });
    expect(buildings.at(-1)).toEqual({ slot: 5767, id: 128, iprId: 1127 });
  });
});
