import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { AREA_COLORS, GROUND_COLOR, PATH_COLOR } from '../../src/world/groundPaint';
import { GROUND_SURFACE_COLORS } from '../../src/world/groundSurface';
import { paintedWater } from '../../src/world/ultra/water/riverBed';

const share = (hex: string, over?: string, k = 0): number => {
  const c = new Color(hex);
  if (over) c.lerp(new Color(over), k);
  return paintedWater(c.r, c.g, c.b);
};

describe('dno řeky v Ultra', () => {
  it('pozná namalovanou vodu i na rozmazaném okraji', () => {
    expect(share(AREA_COLORS.water)).toBe(1);
    expect(share(AREA_COLORS.water, GROUND_COLOR, 0.1)).toBe(1);
    // mokrý břeh je v malbě ztmavený na 62 %
    const wet = `#${new Color(GROUND_COLOR).getHexString().replace(/../g, (h) => Math.round(parseInt(h, 16) * 0.62).toString(16).padStart(2, '0'))}`;
    for (const k of [0.25, 0.5, 0.75]) expect(share(AREA_COLORS.water, wet, k), `podíl břehu ${k}`).toBeGreaterThan(0.9);
  });

  it('ostatní povrchy země nechá být', () => {
    const others = Object.entries({ ...AREA_COLORS, ...GROUND_SURFACE_COLORS, GROUND_COLOR, PATH_COLOR }).filter(([k]) => k !== 'water' && k !== 'asphalt') /* asfalt má vlastní materiál */;
    for (const [name, hex] of others) expect(share(hex), name).toBe(0);
  });
});
