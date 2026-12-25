// Cesty mezi městem a letištěm (silnice mimo herní oblast nejsou, proto přesun s prolínačkou).
// Spoje podle PID GTFS: trolejbus 59 Nádraží Veleslavín – Letiště (tarif PID), Airport Express (AE)
// Hlavní nádraží – Letiště/Terminál 1 (zvláštní tarif 200 Kč, fare TAE), taxi podle herního tarifu.
import { TICKETS } from '../activities/Economy';
import { t } from '../i18n';

export type TravelMode = 'bus' | 'ae' | 'taxi';

/** cíle cesty zpět do města */
/** cílové zastávky ve městě; label přes getter (jazyk rozhraní) */
export const CITY_STOPS: Record<TravelMode, { lat: number; lon: number; readonly label: string }> = {
  bus: { lat: 50.096149, lon: 14.347055, get label() { return t('air.stop.bus'); } },
  ae: { lat: 50.084492, lon: 14.433417, get label() { return t('air.stop.ae'); } },
  taxi: { lat: 50.08745, lon: 14.42095, get label() { return t('air.stop.taxi'); } },
};

/** zastávka Letiště (PID GTFS U1090Z1P, před terminály 1 a 2) = místo příjezdu autobusem, AE i taxi */
export const AIRPORT_ARRIVAL = { lat: 50.106087, lon: 14.271953 };

/** zvláštní tarif Airport Express (PID GTFS fare_attributes: TAE 200 CZK) */
export const AE_FARE = 200;
/** herní tarif taxi (stejný jako v telefonu): nástupní sazba + Kč/km, silniční vzdálenost ≈ 1,3 × vzdušná */
const TAXI_BASE = 60;
const TAXI_PER_KM = 36;
/** letiště ↔ centrum: silniční vzdálenost (km), vzdušná je ~12 km */
const AIRPORT_ROAD_KM = 17;

/** cena cesty: bus = jízdenka PID 90 min (není-li platná), AE = zvláštní tarif, taxi = tarif × km */
export function travelPrice(mode: TravelMode, from: { x: number; z: number }, dir: 'airport' | 'city', hasTicket: boolean, to?: { x: number; z: number }): number {
  if (mode === 'bus') return hasTicket ? 0 : TICKETS.find((t) => t.kind === '90')!.price;
  if (mode === 'ae') return AE_FARE;
  // taxi: z města na letiště podle vzdálenosti k letišti, zpět pevně (centrum)
  const km = to ? (Math.hypot(to.x - from.x, to.z - from.z) * 1.3) / 1000 : AIRPORT_ROAD_KM;
  void dir;
  return Math.round(TAXI_BASE + TAXI_PER_KM * km);
}

/** popis spoje pro telefon (v jazyce rozhraní) */
export const travelLabel = (m: TravelMode): string => t(`air.travel.${m}`);
