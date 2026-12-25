import { describe, expect, it } from 'vitest';
import { bestPhotoPoint, sanitizeAtlasFinds, type PhotoPoint } from '../../src/city/faunaAtlasLogic';

const camera = { position: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 4 } };

describe('fauna atlas photo targeting', () => {
  it('chooses a visible nearby target in front of the camera', () => {
    const target: PhotoPoint = { id: 'swan', x: 0, y: 0, z: 18 };
    expect(bestPhotoPoint([
      { id: 'behind', x: 0, y: 0, z: -5 },
      { id: 'far', x: 0, y: 0, z: 90 },
      { id: 'off-axis', x: 7, y: 0, z: 20 },
      target,
    ], camera)).toBe(target);
  });

  it('rejects targets that are too close, out of range, or not under the reticle', () => {
    expect(bestPhotoPoint([
      { id: 'too-close', x: 0, y: 0, z: 1 },
      { id: 'out-of-range', x: 0, y: 0, z: 76 },
      { id: 'off-axis', x: 12, y: 0, z: 20 },
    ], camera)).toBeNull();
  });

  it('rejects an invalid camera direction', () => {
    expect(bestPhotoPoint([{ id: 'swan', x: 0, y: 0, z: 10 }], {
      ...camera, direction: { x: 0, y: 0, z: 0 },
    })).toBeNull();
  });

  it('sanitises persisted discoveries against the current catalogue', () => {
    expect(sanitizeAtlasFinds(['swan', 'gull', 'swan', 'unknown', 3], new Set(['swan', 'gull'])))
      .toEqual(['swan', 'gull']);
    expect(sanitizeAtlasFinds(null, new Set(['swan']))).toEqual([]);
  });
});
