import { gardenSeason } from './gardenSeason';
import type { Seat, SeatWeather } from './seatLogic';

type GardenHours = { weekday: number; weekend: number; close: number };

export const BEER_HOURS = {
  letna: { weekday: 11, weekend: 11, close: 23 },
  riegrovy: { weekday: 14, weekend: 12, close: 22 },
} satisfies Record<string, GardenHours>;

export type BeerGardenId = keyof typeof BEER_HOURS;
export type BeerGardenState = 'season' | 'weather' | 'hours' | 'open';

/** Jen nezakryté sezónní posezení. Zimní program má vlastní datovaný kalendář. */
export function beerGardenState(id: BeerGardenId, date: Date, hour: number, w: SeatWeather): BeerGardenState {
  if (!gardenSeason(date)) return 'season';
  const hours = BEER_HOURS[id], wd = date.getDay();
  if (hour < (wd === 0 || wd === 6 ? hours.weekend : hours.weekday) || hour >= hours.close) return 'hours';
  // Zbytek interpolace počasí pod 3 % není viditelný déšť.
  if (w.temp < 12 || Math.max(w.rain, w.snow) >= 0.03) return 'weather';
  return 'open';
}

/** Podíl míst: teplý podvečer téměř plno, po otevření a před koncem řidčeji. */
export function beerGardenOccupancy(id: BeerGardenId, date: Date, hour: number, w: SeatWeather): number {
  if (beerGardenState(id, date, hour, w) !== 'open') return 0;
  const peak = Math.exp(-(((hour - 19) / 2.5) ** 2));
  const comfort = 0.4 + 0.6 * Math.min(1, (w.temp - 12) / 8);
  return (0.28 + 0.69 * peak) * comfort;
}

/** Sedák modelu picnic_table: tři místa na každé lavici, obličej dovnitř. */
export function beerTableSeats(x: number, z: number, h: number): Seat[] {
  const c = Math.cos(h), s = Math.sin(h);
  return [-0.62, 0.62].flatMap((b) => [-0.55, 0, 0.55].map((a) => ({
    x: x + a * c + b * s, z: z - a * s + b * c, heading: h + (b > 0 ? Math.PI : 0), top: 0.47,
  })));
}
