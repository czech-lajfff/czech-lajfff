import { describe, expect, it } from 'vitest';
import {
  buildingEnvelopeCenter, firstMatchObstacle, iprBenefitPerBudget, isN07PublishedSlot,
  isWalkableProceduralRoof, N07_PRAHA2,
} from '../../tools/ipr-3d/p2-n07-rules.mjs';

describe('N07 Praha 2 IPR inventory rules', () => {
  it('pins the assigned world tile, section, and D187 match thresholds', () => {
    expect(N07_PRAHA2.tile).toEqual([0, 3]);
    expect(N07_PRAHA2.section).toBe('p2-07');
    expect(N07_PRAHA2.districtCode).toBe(500089);
    expect([N07_PRAHA2.minIou, N07_PRAHA2.maxOffset, N07_PRAHA2.minGap]).toEqual([0.65, 3, 0.15]);
    expect(N07_PRAHA2.slotStart).toBe(5768);
    expect(N07_PRAHA2.slotStart + 127).toBeLessThanOrEqual(65535);
    expect(N07_PRAHA2.maxCameraTriangles).toBe(2_000);
  });

  it('uses the center of the outer footprint envelope, not a centroid', () => {
    expect(buildingEnvelopeCenter([0, 0, 10, 0, 10, 8, 0, 8])).toEqual([5, 4]);
    expect(() => buildingEnvelopeCenter([0, 0, 10, 0])).toThrow(/obrys/);
  });

  it('replaces only the current tile in its reserved 128-slot window', () => {
    expect(isN07PublishedSlot('t_0_3.bin', 5768)).toBe(true);
    expect(isN07PublishedSlot('t_0_3.bin', 5895)).toBe(true);
    expect(isN07PublishedSlot('t_0_3.bin', 5896)).toBe(false);
    expect(isN07PublishedSlot('t_0_4.bin', 5768)).toBe(false);
    expect(isN07PublishedSlot('t_0_3.bin', 5000)).toBe(false);
  });

  it('reports the first real geometric obstacle in D187 order', () => {
    expect(firstMatchObstacle({ status: 'rejected', reason: 'Žádný geometrický překryv.', candidates: [] }))
      .toBe('Bez geometrického překryvu s IPR.');
    expect(firstMatchObstacle({ status: 'rejected', candidates: [{ iou: 0.64, offset: 0.1 }] }))
      .toBe('IoU 0.640 < 0.65.');
    expect(firstMatchObstacle({ status: 'rejected', candidates: [{ iou: 0.8, offset: 3.01 }] }))
      .toBe('Odstup 3.01 m > 3.0 m.');
    expect(firstMatchObstacle({ status: 'ambiguous', reason: 'Jednu střechu si nárokuje více obrysů OSM.',
      candidates: [{ iou: 0.9, offset: 0.1 }, { iou: 0.8, offset: 0.2 }] }))
      .toBe('Dvojí nárok OSM na jeden objekt IPR.');
    expect(firstMatchObstacle({ status: 'accepted', candidates: [{ iou: 0.9, offset: 0.1 }, { iou: 0.7, offset: 0.2 }] }))
      .toBeNull();
  });

  it('preserves procedural flatTop roofs and orders by camera triangles and BIN budget', () => {
    expect(isWalkableProceduralRoof({ roofShape: 'flat' })).toBe(true);
    expect(isWalkableProceduralRoof({ roofShape: 'hipped' })).toBe(false);
    expect(iprBenefitPerBudget({ coveredArea: 200, iou: 0.9, gzipBytes: 100, cameraTriangles: 10 }))
      .toBeGreaterThan(iprBenefitPerBudget({ coveredArea: 100, iou: 0.8, gzipBytes: 200, cameraTriangles: 40 }));
    expect(iprBenefitPerBudget({ coveredArea: 100, iou: 0.9, gzipBytes: 100, cameraTriangles: 10 }))
      .toBeGreaterThan(iprBenefitPerBudget({ coveredArea: 100, iou: 0.9, gzipBytes: 100, cameraTriangles: 100 }));
  });
});
