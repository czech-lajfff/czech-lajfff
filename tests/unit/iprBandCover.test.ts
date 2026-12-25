import { describe, expect, it } from 'vitest';
import type { IprFace } from '../../src/data/ipr3d';
import { IPR_BAND_COVER, IPR_BAND_SEAM, IPR_COVER, fitIprRoof } from '../../src/world/iprRoof';

const face = (...points: IprFace['points']): IprFace => ({ kind: 1, points });

// Plochá střecha IPR nad pruhem z ∈ [0, d] obrysu OSM w × l; zbytek obrysu doplní výplň podél okraje z = d.
function fit(d: number, w = 10, l = 6) {
  const rec = { id: 1, h: 10, p: Float32Array.of(0, 0, w, 0, w, l, 0, l) };
  return fitIprRoof(rec, [face([0, 9, d], [w, 9, d], [0, 9, 0]), face([0, 9, 0], [w, 9, d], [w, 9, 0])], 0);
}

describe('krytí obrysu střechou IPR (D192)', () => {
  it('meze', () => {
    expect([IPR_BAND_COVER, IPR_COVER, IPR_BAND_SEAM]).toEqual([0.5, 0.75, 2.5]);
  });

  it('od 75 % krytí doplní výplň až do spáry 5 m jako dřív', () => {
    expect(fit(4.8)?.seamWidth).toBeCloseTo(1.2);
    expect(fit(16, 10, 20)?.seamWidth).toBeCloseTo(4);
    expect(fit(14.8, 10, 20)).toBeNull();
  });

  it('pod 75 % vydá střechu jen s úzkým pásem výplně', () => {
    const roof = fit(4);
    expect(roof?.seamWidth).toBeCloseTo(2);
    expect(Math.min(...roof!.near.flatMap(t => t.map(p => p[1])))).toBeCloseTo(9);
    // Pás 2,6 m už je chybějící křídlo, ne posun obrysu.
    expect(fit(3.4)).toBeNull();
  });

  it('pod 50 % krytí střechu nevydá', () => {
    expect(fit(2.8, 10, 5.5)).toBeNull();
    expect(fit(2.8)).toBeNull();
  });
});
