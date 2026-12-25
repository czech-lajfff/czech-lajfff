import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { FLATS } from '../../src/activities/flatLogic';
import { decodeTile, tileFile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { PRICES, type OwnBody } from '../../src/vehicles/ownCar';
import { resolveCapsule } from '../../src/vehicles/vehicleCollision';

// Stání a stromy bereme z publikovaných dlaždic; lampy vznikají za běhu a hlídá je flat.mjs.
it('stání bytů leží v datech a kmeny nepřekrývají žádnou prodávanou karoserii', () => {
  for (const flat of FLATS) {
    const { x, z } = flat.parking;
    const tiles = [];
    for (let tz = Math.floor((z - 6) / TILE_SIZE); tz <= Math.floor((z + 6) / TILE_SIZE); tz++)
      for (let tx = Math.floor((x - 6) / TILE_SIZE); tx <= Math.floor((x + 6) / TILE_SIZE); tx++)
        tiles.push(decodeTile(readFileSync(new URL(`../../public/data/world/${tileFile(tx, tz)}`, import.meta.url))));
    const spots = tiles.flatMap(tile => {
      const matches: number[] = [], cars = tile.cars ?? [];
      for (let i = 0; i + 2 < cars.length; i += 3)
        if (Math.round(cars[i] * 10) === Math.round(x * 10) && Math.round(cars[i + 1] * 10) === Math.round(z * 10)) matches.push(cars[i + 2]);
      return matches;
    });
    expect(spots, flat.id).toHaveLength(1);
    for (const body of Object.keys(PRICES) as OwnBody[]) {
      const spec = BODY_SPECS[body];
      const shape = { x, z, heading: spots[0], halfLength: spec.capsuleHalf, radius: spec.capsuleRadius, base: 0.5, height: spec.height - 0.5 };
      for (const tile of tiles) for (let i = 0; i + 1 < tile.trees.length; i += 2) {
        const tx = tile.trees[i], tz = tile.trees[i + 1];
        if (Math.hypot(tx - x, tz - z) > 6) continue;
        expect(resolveCapsule(shape, [], [{ x: tx, z: tz, radius: 0.19, base: 0, top: 2.4 }]).hit,
          `${flat.id}, ${body}, strom ${tx}, ${tz}`).toBe(false);
      }
    }
  }
});
