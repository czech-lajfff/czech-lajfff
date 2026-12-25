import { describe, expect, it } from 'vitest';
import type { AreaKind } from '../../src/data/types';
import { GROUND_SURFACE_TAGS } from '../../src/data/groundSurfaceTags';
import { groundSurfaceStyle, groundSurfaceTag } from '../../src/world/groundSurface';

const area = (surface?: string, name?: string, x = 0, id = 21) => ({
  id, k: 'square' as AreaKind, p: Float32Array.from([x, 0, x + 20, 0, x + 20, 20, x, 20]),
  ...(surface ? { surface } : {}), ...(name ? { name } : {}),
});

describe('square surface interpretation', () => {
  it('uses OSM surface tags before the location fallback', () => {
    expect(groundSurfaceStyle(area('sett'))).toBe('sett');
    expect(groundSurfaceStyle(area('paving_stones'))).toBe('paving');
    expect(groundSurfaceStyle(area('asphalt'))).toBe('asphalt');
    expect(groundSurfaceStyle(area('paved'))).toBe('sett');
    expect(groundSurfaceStyle(area('concrete:plates'))).toBe('concrete');
    expect(groundSurfaceStyle(area('compacted'))).toBe('unpaved');
    expect(groundSurfaceStyle(area('grass'))).toBe('grass');
    expect(groundSurfaceStyle({ ...area(), k: 'plaza' })).toBe('sett');
    expect(groundSurfaceStyle({ ...area(undefined, undefined, 1500), k: 'plaza' })).toBe('paving');
  });

  it('uses the pinned OSM tag snapshot for rendered area IDs', () => {
    expect(groundSurfaceTag(927243539)).toBe('sett');
    expect(groundSurfaceStyle(area(undefined, undefined, 0, 899864603))).toBe('paving');
    expect(GROUND_SURFACE_TAGS[1423061297]).toBe('sett');
    expect(GROUND_SURFACE_TAGS[790975034]).toBe('paving_stones');
  });

  it('limits the mosaic to documented pedestrian places and chooses a local fallback', () => {
    expect(groundSurfaceStyle(area('sett', 'Haštalské náměstí'))).toBe('mosaic');
    expect(groundSurfaceStyle(area('paving_stones', 'Na Příkopě'))).toBe('mosaic');
    expect(groundSurfaceStyle(area('sett', undefined, 0, 927243539))).toBe('mosaic');
    expect(groundSurfaceStyle(area('sett', undefined, 0, 1367828717))).toBe('mosaic');
    expect(groundSurfaceStyle(area('asphalt', 'Na Příkopě'))).toBe('asphalt');
    expect(groundSurfaceStyle(area(undefined, undefined, 0))).toBe('sett');
    expect(groundSurfaceStyle(area(undefined, undefined, 1500))).toBe('paving');
    expect(groundSurfaceStyle({ ...area('sett'), k: 'grass' })).toBeNull();
  });
});
