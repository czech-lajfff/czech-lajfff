import { describe, expect, it } from 'vitest';
import { WET_SURFACE_FACTOR, surfaceDryingRate } from '../../src/city/surfaceWater';
import { stepSurface } from '../../src/city/realWeather';

describe('mokré povrchy', () => {
  it('rozlišuje povrch: asfalt a kámen drží film, tráva se neleskne', () => {
    expect(WET_SURFACE_FACTOR.asphalt).toBeGreaterThan(WET_SURFACE_FACTOR.cobble);
    expect(WET_SURFACE_FACTOR.cobble).toBeGreaterThan(WET_SURFACE_FACTOR.granite);
    expect(WET_SURFACE_FACTOR.ballast).toBeGreaterThan(0);
    expect(WET_SURFACE_FACTOR.grass).toBe(0);
  });

  it('teplo, sluneční svit a vítr zrychlují osychání, mraky omezují účinek Slunce', () => {
    const coldNight = surfaceDryingRate(4, 1, -0.2, 0.9);
    const cloudyDay = surfaceDryingRate(18, 2, 0.8, 0.95);
    const sunnyDay = surfaceDryingRate(24, 6, 0.8, 0.05);
    expect(cloudyDay).toBeGreaterThan(coldNight);
    expect(sunnyDay).toBeGreaterThan(cloudyDay);
    expect(surfaceDryingRate(18, 2, 0.8, 0.95)).toBeLessThan(surfaceDryingRate(18, 2, 0.8, 0.05));
  });

  it('srážky nasytí povrch, za teplého slunného a větrného počasí ubývá voda rychleji', () => {
    const rain = { cloud: 1, fog: 0, rain: 0.8, snow: 0, wind: 0.1 };
    const wet = { wet: 0, snowCover: 0 };
    stepSurface(wet, rain, 18, 0.5, 0.2, 2);
    expect(wet.wet).toBeGreaterThan(0.7);

    const calm = { wet: 0.9, snowCover: 0 }, sunny = { wet: 0.9, snowCover: 0 };
    const clear = { cloud: 0, fog: 0, rain: 0, snow: 0, wind: 0 };
    stepSurface(calm, clear, 8, 3, 0, 0.5);
    stepSurface(sunny, clear, 24, 3, 0.8, 7);
    expect(sunny.wet).toBeLessThan(calm.wet);
    expect(sunny.wet).toBeGreaterThan(0);
  });

  it('sníh na zemi taje i během sněžení: v horku nepřibývá a v teplu ubývá, v mrazu přibývá', () => {
    const heavySnow = { cloud: 1, fog: 0, rain: 0, snow: 1, wind: 0.3 };
    const hot = { wet: 0, snowCover: 0 };
    stepSurface(hot, heavySnow, 30, 1, 0.2, 2);
    expect(hot.snowCover).toBe(0);
    const covered = { wet: 0, snowCover: 0.8 };
    stepSurface(covered, heavySnow, 10, 1, 0.2, 2);
    expect(covered.snowCover).toBeLessThan(0.8);
    const frost = { wet: 0, snowCover: 0 };
    stepSurface(frost, heavySnow, -8, 1, 0, 2);
    expect(frost.snowCover).toBeCloseTo(0.35);
  });

  it('sníh taje už při každé kladné teplotě: při 0,25 °C odděleně od čistého přírůstku sněžení', () => {
    const heavySnow = { cloud: 1, fog: 0, rain: 0, snow: 1, wind: 0.3 };
    const noSnow = { ...heavySnow, snow: 0 };
    const meltOnly = { wet: 0, snowCover: 0.5 };
    const withSnow = { wet: 0, snowCover: 0.5 };
    stepSurface(meltOnly, noSnow, 0.25, 1, 0, 2);
    stepSurface(withSnow, heavySnow, 0.25, 1, 0, 2);
    expect(meltOnly.snowCover).toBeCloseTo(0.5 - 0.12 * 0.25, 10);
    // čistý přírůstek sněžení je 0,35 za hodinu; rozdíl proti němu je právě tání
    expect(withSnow.snowCover - 0.5 - 0.35).toBeCloseTo(meltOnly.snowCover - 0.5, 10);
    expect(withSnow.snowCover).toBeCloseTo(0.5 + 0.35 - 0.12 * 0.25, 10);
    const atZero = { wet: 0, snowCover: 0.5 };
    stepSurface(atZero, noSnow, 0, 1, 0, 2);
    expect(atZero.snowCover).toBe(0.5);
  });
});
