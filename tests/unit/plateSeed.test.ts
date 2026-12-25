// Registrační značky: na jednom místě má každé služební vozidlo jinou a stejné vozidlo vždy stejnou.
import { expect, it } from 'vitest';
import { plateSeed } from '../../src/vehicles/plateSeed';
import { MAINTENANCE_KINDS } from '../../src/activities/maintenanceLogic';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { isServiceKind } from '../../src/vehicles/beacons';

/** text značky podle shaderu `plateInk` (carMaterials.ts) v přesnosti grafické karty */
function plate(seed: number): string {
  const f = Math.fround;
  return Array.from({ length: 7 }, (_, i) => {
    const v = f(f(Math.sin(f(f(seed * f(91.7)) + f(i * f(17.3))))) * f(4375.85)), r = v - Math.floor(v);
    return i < 1 ? `${1 + Math.floor(r * 9)}` : i < 2 ? 'A' : i < 3 ? 'BC'[+(r >= 0.5)] : `${Math.floor(r * 10)}`;
  }).join('');
}
// tatáž skladba klíče jako v konstruktoru `Vehicle`; hasičské auto mise je dodávka s karoserií `fire`
const SERVICE: [string, string][] = [
  ...Object.keys(BODY_SPECS).filter((k) => isServiceKind(k)).map((k): [string, string] => [`${k}|${k}|`, '#ffffff']), ['van|fire|', '#aa2525'], ['taxi|taxi|', '#f2c418'], ['van|van|', '#ffffff'],
  ...MAINTENANCE_KINDS.map((k): [string, string] => [`van|van|${k}`, '#e8762d']),
];

it('všechna služební vozidla na jednom místě mají různé značky', () => {
  for (let i = 0; i < 400; i++) { const x = i * 37.3 - 6000, z = 4000 - i * 21.7; expect(new Set(SERVICE.map(([type, color]) => plate(plateSeed(type, color, x, z)))).size, `${x},${z}`).toBe(SERVICE.length); }
});
it('dvě barvy téhož druhu na jednom místě mají různou značku, stejné vozidlo stejnou', () => {
  expect(plate(plateSeed('car|sedan|', '#ffffff', 10, 20))).not.toBe(plate(plateSeed('car|sedan|', '#0d0e10', 10, 20)));
  expect(plateSeed('car|sedan|', '#FFFFFF', 10, 20)).toBe(plateSeed('car|sedan|', '#ffffff', 10, 20));
  for (let i = 0; i < 500; i++) { const s = plateSeed('car', '#fff', i * 91, -i * 17); expect(Number.isInteger(s) && s > 0 && s <= 7919).toBe(true); }
});
