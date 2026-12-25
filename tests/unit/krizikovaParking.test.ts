import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { alignKrizikovaSlots } from '../../src/data/krizikovaParking.mjs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../src/geo/proj';
// @ts-expect-error pipeline je čisté JS bez deklarací typů
import { parkingSlots } from '../../tools/lib/parking.mjs';

const [ax, az] = toLocal(50.0920647, 14.4488558), [bx, bz] = toLocal(50.0927322, 14.4518919);
const length = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / length, uz = (bz - az) / length;

it('stará i přestavěná data: všechna auta v severním pásu míří šikmo a žádný roh nepřekročí obrubu', () => {
  let checked = 0;
  for (const tx of [3, 4]) {
    const cars = decodeTile(Uint8Array.from(readFileSync(`public/data/world/t_${tx}_-2.bin`)).buffer).cars!;
    const original = cars.slice();
    alignKrizikovaSlots(cars);
    for (let i = 0; i < cars.length; i += 3) {
      const along = (original[i] - ax) * ux + (original[i + 1] - az) * uz;
      const depth = (original[i + 1] - az) * ux - (original[i] - ax) * uz;
      if (along < 2.3 || along > length - 2.3 || depth < 0 || depth > 4.7) {
        expect(cars.subarray(i, i + 3)).toEqual(original.subarray(i, i + 3));
        continue;
      }
      const [x, z, h] = cars.subarray(i, i + 3), sin = Math.sin(h), cos = Math.cos(h);
      expect(Math.acos(-ux * sin - uz * cos) * 180 / Math.PI).toBeCloseTo(60, 0);
      // Konzervativní obálka i pro vůz délky 5 m a šířky 1,92 m.
      for (const a of [-2.5, 2.5]) for (const b of [-.96, .96]) {
        const px = x + a * sin + b * cos, pz = z + a * cos - b * sin;
        expect((pz - az) * ux - (px - ax) * uz).toBeGreaterThan(.1);
      }
      checked++;
    }
    const once = cars.slice();
    alignKrizikovaSlots(cars);
    expect(cars).toEqual(once);
  }
  expect(checked).toBeGreaterThan(20);
});

it('pipeline řeší jen severní stranu doloženého úseku a neotáčí sousední ulice', () => {
  const p = [2052.4, -526.7, 1966.4, -498.3];
  const slots = (side: number, id: number) => parkingSlots(p, side, 3.6, () => false, id);
  const old = slots(-1, 0), corrected = old.slice();
  alignKrizikovaSlots(corrected);
  expect(slots(-1, 4353208)).toEqual(corrected);
  expect(corrected).not.toEqual(old);
  expect(slots(1, 4353208)).toEqual(slots(1, 0));
});
