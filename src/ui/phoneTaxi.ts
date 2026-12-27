import { isGameplayTarget, type Landmark } from '../data/landmarks';
import { toLocal } from '../geo/proj';
import { fmtDist } from '../i18n';

/** Nabídka taxi v telefonu: cíl, vzdálenost a jízdné za jednu jízdu. */
export interface TaxiOffer {
  landmark: Landmark;
  /** vzdálenost v kilometrech s objížďkou 1,35× (stejná jednotka jako tarif) */
  km: number;
  /** jízdné v zaokrouhlených korunách (60 Kč + 36 Kč/km) */
  fare: number;
}

/** Vzdálenost taxi v jednotkách podle jazyka (do 1 km metry, dál kilometry). */
export const taxiDistance = (km: number): string => fmtDist(km * 1000);

/** Taxi nabízí jen hratelné cíle dál než 0,3 km, seřazené od nejbližšího. */
export function taxiOffers(from: { x: number; z: number }, landmarks: readonly Landmark[]): TaxiOffer[] {
  return landmarks
    .filter(isGameplayTarget)
    .map((landmark) => {
      const [x, z] = toLocal(landmark.lat, landmark.lon);
      const km = (Math.hypot(x - from.x, z - from.z) * 1.35) / 1000;
      return { landmark, km, fare: Math.round(60 + 36 * km) };
    })
    .filter((offer) => offer.km > 0.3)
    .sort((a, b) => a.km - b.km);
}

const tripNames = new Map([
  ['orloj', 'Old Town Astronomical Clock'],
  ['karluv-most', 'Charles Bridge'],
  ['stm-vez', 'Old Town Bridge Tower'],
  ['mm-vez', 'Lesser Town Bridge Tower'],
  ['lanovka', 'Petřín funicular'],
  ['petrin', 'Petřín Lookout Tower'],
]);

/** Místní název zůstává stejný jako na mapě i při hledání podle anglického Výletu. */
export function taxiDestination(place: Pick<Landmark, 'id' | 'name'>, lang: string): string {
  const name = lang === 'en' && tripNames.get(place.id);
  return name ? `${name} (${place.name})` : place.name;
}
