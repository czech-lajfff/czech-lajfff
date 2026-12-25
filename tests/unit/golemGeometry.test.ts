import { describe, expect, it } from 'vitest';
import { buildGolemGeometry, golemTriangleCount } from '../../src/modes/golemGeometry';

describe('Golem z hliněné geometrie', () => {
  it('má vlastní hliněný mesh s kostmi pro chůzi a zůstává pod rozpočtem', () => {
    const geometry = buildGolemGeometry();
    expect(geometry.getAttribute('aGolemRig').itemSize).toBe(4);
    expect(geometry.getAttribute('color').itemSize).toBe(3);
    expect(golemTriangleCount(geometry)).toBeGreaterThan(100);
    expect(golemTriangleCount(geometry)).toBeLessThanOrEqual(6000);
    geometry.dispose();
  });
});
