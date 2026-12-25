// Před vraty stanic záchranných složek se neparkuje, aby služební vůz vyjel rovnou na ulici.
/** vchod a místo výjezdu na ulici (x, z, x, z) stanic nejvýš 20 m od ulice; podle public/data/services.json, shodu hlídá test */
export const STATION_GATES: readonly (readonly [number, number, number, number])[] = [
  [-889.8, 2606.3, -901.7, 2609.8], // ambulance node/12516837756
  [3405.1, -4505.3, 3409.8, -4492.1], // police node/285439253
  [5193.5, 1844.5, 5193.6, 1852.5], // police node/305899396
  [1247.2, -2506.1, 1261.6, -2507.7], // police node/4206686665
  [-889.1, 3005.4, -878.8, 3008.8], // police node/6192287734
  [1970.1, 5131.3, 1968.6, 5126.2], // fire way/1130880048
  [570.3, 1237.6, 561.3, 1237.1], // fire way/34119286
  [-3452.5, 3161.7, -3451.0, 3168.7], // fire way/364692590
  [1598.8, -2236.7, 1585.3, -2238.4], // fire way/371625421
  [5646.9, 2433.0, 5649.8, 2423.5], // fire way/43920867
];
/** volno na každou stranu od výjezdu podél ulice (m) */
const CLEAR = 8;

/** Leží stání na straně stanice před jejím výjezdem? */
export function atStationGate(x: number, z: number): boolean {
  return STATION_GATES.some(([doorX, doorZ, driveX, driveZ]) => {
    const dx = doorX - driveX, dz = doorZ - driveZ, l = Math.hypot(dx, dz), ax = x - driveX, az = z - driveZ;
    const toDoor = (ax * dx + az * dz) / l;
    return toDoor > 0 && toDoor < l + 3 && Math.abs(ax * dz - az * dx) / l < CLEAR;
  });
}

/** Stání po trojicích x, z, směr bez těch před vraty; beze změny vrátí původní pole. */
export function withoutStationGates(cars: Float32Array): Float32Array {
  const keep: number[] = [];
  for (let i = 0; i < cars.length; i += 3) if (!atStationGate(cars[i], cars[i + 1])) keep.push(cars[i], cars[i + 1], cars[i + 2]);
  return keep.length === cars.length ? cars : new Float32Array(keep);
}
