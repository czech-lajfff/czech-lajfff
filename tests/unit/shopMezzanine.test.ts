import { describe, expect, it } from 'vitest';
import { shopOpeningsGLSL } from '../../src/world/facade';

describe('mezipatro obchodních parterů', () => {
  it('potlačí sklo i rám u souvislé fronty a zachová úzký pás běžné výlohy', () => {
    expect(shopOpeningsGLSL).toContain('shopMezz = step(3.08, v) * step(v, 3.46) * step(cx, mezzHalf) * wall * (1.0 - shopFull)');
    expect(shopOpeningsGLSL).toContain('shopMezzFrame *= shopMezz;');
    expect(shopOpeningsGLSL).toContain('min(0.58, bay * 0.27)');
  });

  it('nedělí římsu štukových průčelí v Karlově a Nerudově sklem ani rámem', () => {
    expect(shopOpeningsGLSL).toMatch(/shopMezz = [^;]+\* step\(style, 0\.5\);/);
    expect(shopOpeningsGLSL).toContain('shopMezzFrame *= shopMezz;');
  });
});
