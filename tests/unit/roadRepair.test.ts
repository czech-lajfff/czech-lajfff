import { describe, expect, it } from 'vitest';
import { ROAD_REPAIR_FILL, ROAD_REPAIR_SEAM, roadRepairTone } from '../../src/roads/roadRepair';

describe('procedurální opravy asfaltu', () => {
  it('ponechají jen jemný rozdíl proti okolní vozovce', () => {
    expect(roadRepairTone(0, 0)).toBe(1);
    expect(roadRepairTone(1, 0)).toBeGreaterThanOrEqual(0.9);
    expect(roadRepairTone(1, 1)).toBeGreaterThanOrEqual(0.8);
    expect(roadRepairTone(-1, 2)).toBeCloseTo(1 - ROAD_REPAIR_SEAM, 6);
    expect(ROAD_REPAIR_FILL).toBeLessThan(0.25);
    expect(ROAD_REPAIR_SEAM).toBeLessThan(0.24);
  });
});
