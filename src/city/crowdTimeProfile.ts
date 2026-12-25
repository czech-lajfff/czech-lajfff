import { lerp } from '../core/util';
import { toLocal } from '../geo/proj';

// Pražské hodiny. Koeficienty upravují běžný denní rytmus hry, viz docs/HUSTOTA-CHODCU.md.
const HOURS = [0, 7, 11, 16, 20, 24] as const;
type Curve = readonly [number, number, number, number, number, number];

interface PilotPlace {
  point: readonly [lat: number, lon: number];
  fullRadius: number;
  radius: number;
  curve: Curve;
  weekendScale: number;
}

const PLACES = [
  // Kanceláře na Brumlovce
  { point: [50.04898, 14.45639], fullRadius: 120, radius: 300, curve: [0.42, 0.66, 1, 1, 0.46, 0.42], weekendScale: 0.72 },
  // Obytné bloky u Čechova náměstí ve Vršovicích
  { point: [50.06748, 14.45332], fullRadius: 100, radius: 290, curve: [1, 0.95, 0.90, 0.90, 1.15, 1], weekendScale: 1 },
  // Návštěvnické cesty uprostřed Stromovky
  { point: [50.10626, 14.41457], fullRadius: 170, radius: 380, curve: [0.50, 0.74, 1, 1, 0.74, 0.50], weekendScale: 1 },
] as const satisfies readonly PilotPlace[];

const regions = PLACES.map(({ point: [lat, lon], ...profile }) => ({ center: toLocal(lat, lon), ...profile }));

function atHour(curve: Curve, hour: number): number {
  const localHour = ((hour % 24) + 24) % 24;
  for (let i = 1; i < HOURS.length; i++) {
    if (localHour < HOURS[i]) {
      const t = (localHour - HOURS[i - 1]) / (HOURS[i] - HOURS[i - 1]);
      return lerp(curve[i - 1], curve[i], t);
    }
  }
  return 1;
}

/** Mimo pilot zůstává původní rytmus. Na okraji každé oblasti násobek plynule míří k jedné; o státním svátku se pilot chová jako o víkendu. */
export function crowdTimeMultiplier(x: number, z: number, hour: number, weekday: number, holiday = false): number {
  for (const { center: [cx, cz], fullRadius, radius, curve, weekendScale } of regions) {
    const distance = Math.hypot(x - cx, z - cz);
    if (distance >= radius) continue;
    const weight = Math.min(1, (radius - distance) / (radius - fullRadius));
    const scale = weekday === 6 || weekday === 0 || holiday ? weekendScale : 1;
    return lerp(1, atHour(curve, hour) * scale, weight);
  }
  return 1;
}
