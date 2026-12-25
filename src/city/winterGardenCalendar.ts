// Jednorázový advent 2026. Každý řádek má doložené datum, čas i vstupné (viz docs/visuals/zimni-zahradky.md).
import type { BeerGardenId } from './beerGardenLogic';
import type { SeatWeather } from './seatLogic';

const YEAR = 2026, MONTH = 12;

interface WinterGardenEvent {
  readonly site: BeerGardenId;
  readonly day: number;
  readonly open: number;
  readonly close: number;
  /** Skutečné vstupné do programu, nikoli herní transakce. */
  readonly price: number;
  readonly kind: 'music' | 'scent' | 'craft';
  readonly layout: 'kiosk' | 'garland' | 'tent';
}

const EVENTS: readonly WinterGardenEvent[] = [
  { site: 'letna', day: 5, open: 15, close: 18, price: 0, kind: 'music', layout: 'kiosk' },
  { site: 'letna', day: 12, open: 15, close: 18, price: 0, kind: 'music', layout: 'kiosk' },
  { site: 'letna', day: 13, open: 13, close: 17, price: 0, kind: 'music', layout: 'kiosk' },
  { site: 'riegrovy', day: 13, open: 14, close: 16, price: 1200, kind: 'scent', layout: 'garland' },
  { site: 'riegrovy', day: 19, open: 14, close: 17, price: 250, kind: 'craft', layout: 'tent' },
  { site: 'letna', day: 19, open: 15, close: 18, price: 0, kind: 'music', layout: 'kiosk' },
  { site: 'letna', day: 20, open: 15, close: 16, price: 0, kind: 'music', layout: 'kiosk' },
];

export type WinterGardenLayout = WinterGardenEvent['layout'];

export function winterEventsOn(date: Date): readonly WinterGardenEvent[] {
  return date.getFullYear() === YEAR && date.getMonth() + 1 === MONTH
    ? EVENTS.filter((e) => e.day === date.getDate()) : [];
}

export function winterEventAt(events: readonly WinterGardenEvent[], site: BeerGardenId, hour: number): WinterGardenEvent | undefined {
  return events.find((e) => e.site === site && hour >= e.open && hour < e.close);
}

/** Venku ubývá hostů chladem a při viditelných srážkách se vyprázdní. Pod střechou je úbytek menší. */
export function winterGardenOccupancy(w: SeatWeather, covered: boolean): number {
  const wet = Math.max(w.rain, w.snow) >= 0.03;
  const comfort = Math.max(0, Math.min(1, (w.temp + 6) / 14));
  return covered ? (0.50 + 0.36 * comfort) * (wet ? 0.8 : 1) : wet ? 0 : 0.68 * comfort;
}
