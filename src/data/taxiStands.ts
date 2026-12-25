/**
 * Mapped taxi ranks in the Prague game area. Coordinates are OSM node positions; the world snapshot stores local
 * positions rounded to 0.1 m, and headings follow the adjacent drivable OSM way. Queue lengths and hourly demand
 * are game estimates, not observed operating statistics. OSM node IDs are retained for attribution and refreshes.
 * Source: OpenStreetMap nodes tagged amenity=taxi, © OpenStreetMap contributors, ODbL 1.0.
 */
export type TaxiDemandProfile = 'tourist' | 'rail' | 'local';

export interface TaxiStandData {
  id: string;
  osmNode: number;
  lat: number;
  lon: number;
  /** Směr blízké sjízdné ulice v rad; 0 = jih, osa +z. */
  heading: number;
  name: string;
  nameEn: string;
  demand: TaxiDemandProfile;
  /** Herní odhad počtu jízd za hodinu při běžné poptávce, nikoli pražská statistika. */
  ridesPerHour: number;
  /** Kolik obecných taxíků čeká před hráčem při první návštěvě. */
  queueAhead: number;
}

export const TAXI_STANDS: readonly TaxiStandData[] = [
  {
    id: 'franz-kafka', osmNode: 6516178569, lat: 50.0877873, lon: 14.4192354,
    heading: -2.81, name: 'Náměstí Franze Kafky', nameEn: 'Franz Kafka Square',
    demand: 'tourist', ridesPerHour: 8, queueAhead: 2,
  },
  {
    id: 'uhelny-trh', osmNode: 4476444064, lat: 50.0837696, lon: 14.4201215,
    heading: -0.08, name: 'Uhelný trh', nameEn: 'Coal Market',
    demand: 'tourist', ridesPerHour: 5, queueAhead: 1,
  },
  {
    id: 'revolucni-truhlarska', osmNode: 1478812388, lat: 50.0894196, lon: 14.4284024,
    heading: 1.83, name: 'Revoluční × Truhlářská', nameEn: 'Revoluční Street × Truhlářská Street',
    demand: 'tourist', ridesPerHour: 6, queueAhead: 2,
  },
  {
    id: 'masarykovo-nadrazi', osmNode: 4715104951, lat: 50.0872928, lon: 14.4335137,
    heading: 1.57, name: 'Masarykovo nádraží', nameEn: 'Masaryk Railway Station',
    demand: 'rail', ridesPerHour: 10, queueAhead: 2,
  },
  {
    id: 'kobyliske-namesti', osmNode: 1461796967, lat: 50.1236956, lon: 14.4527811,
    heading: 2.98, name: 'Kobyliské náměstí', nameEn: 'Kobylisy Square',
    demand: 'local', ridesPerHour: 3, queueAhead: 1,
  },
] as const;
