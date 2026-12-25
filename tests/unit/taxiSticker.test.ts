import { describe, expect, it } from 'vitest';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { carBodyGeometry, splitCarGlass } from '../../src/vehicles/carGeometry';
import { carShell } from '../../src/vehicles/ultra/carShell';
import { PRICES, type OwnBody } from '../../src/vehicles/ownCar';
import { STICKER_SPOTS } from '../../src/vehicles/taxiSticker';
import { glassMesh, screenHit } from '../lib/sticker-spot';

describe('nálepka taxi na čelním skle', () => {
  it('má místo na každém osobním voze z nabídky, na dodávce ne', () => {
    expect(Object.keys(STICKER_SPOTS).sort()).toEqual(Object.keys(PRICES).filter((b) => b !== 'van').sort());
  });

  it.each(Object.keys(STICKER_SPOTS) as OwnBody[])('%s: celý kruh leží na skle vpravo ve směru jízdy, v obou podobách vozu', (body) => {
    const spec = BODY_SPECS[body];
    for (const [i, g] of [splitCarGlass(carBodyGeometry(spec, 0, '#307ba0', false)).glass, carShell(spec).glass].entries()) {
      const mesh = glassMesh(g), [x, y, z, , , nz] = STICKER_SPOTS[body]![i];
      expect(x).toBeLessThan(-0.5);
      for (const [dx, dy] of [[0, 0], [0.045, 0], [-0.045, 0], [0, 0.045 * nz], [0, -0.045 * nz]]) expect(screenHit(mesh, spec, x + dx, y + dy), `${body} ${i} ${dx} ${dy}`).toBeDefined();
      expect(screenHit(mesh, spec, x, y)!.point.z).toBeCloseTo(z, 2);
    }
  }, 30_000);
});
