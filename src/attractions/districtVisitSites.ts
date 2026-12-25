import { t, tIn } from '../i18n';
import type { Landmark } from '../data/landmarks';
import type { VenueInfo } from './calendar';
import { savarinHours, celniceHours } from './districtVisitHours';

export const DISTRICT_IDS = ['savarin', 'celnice'] as const;
export type DistrictId = (typeof DISTRICT_IDS)[number];
export function isDistrictVisit(id: string): id is DistrictId {
  return DISTRICT_IDS.some(key => id === key);
}

const SITES = {
  // Dveře v uliční frontě na úrovni adresního bodu 296515036, fotocíl paláce v místě muzea 14101344575.
  savarin: { door: [50.0849067, 14.4249566], photo: [50.0848023, 14.4248902], poi: 14101344575, price: 350,
    hours: savarinHours, source: 'https://mucha.eu/', kind: 'museum', reward: 120 },
  // Uliční strana staré celnice (obrys 31026724), v úrovni OSM POI muzea.
  celnice: { door: [50.0878515, 14.4300109], photo: [50.0878515, 14.4300109], poi: 4986978223, price: 390,
    hours: celniceHours, source: 'https://muzeumkomunismu.cz/visitor-info/', kind: 'museum', reward: 120 },
} as const;

export const DISTRICT_DOORS = DISTRICT_IDS.map(venue => {
  const [lat, lon] = SITES[venue].door;
  return { venue, lat, lon, snap: true, interior: venue };
});

/** Vlastní pokladna nahrazuje obecný OSM vchod přesně u těchto dvou expozic. */
export const DISTRICT_MUSEUM_POIS: ReadonlySet<number> = new Set([SITES.savarin.poi, SITES.celnice.poi]);

function venue(id: DistrictId): VenueInfo {
  const s = SITES[id];
  return {
    get name() { return t(`district.${id}.name`); },
    get visitorInfo() { return t(`district.${id}.info`); },
    price: s.price, hours: s.hours, source: s.source,
    get ticket() { return tIn('cs', `district.${id}.ticket`); },
    get ticketEn() { return tIn('en', `district.${id}.ticket`); },
  };
}

export const DISTRICT_VENUES = { savarin: venue('savarin'), celnice: venue('celnice') };

export function districtLandmark(id: DistrictId): Landmark {
  const { photo: [lat, lon], kind, reward } = SITES[id];
  return { id, lat, lon, kind, photo: reward,
    get name() { return t(`district.${id}.name`); },
    get info() { return t(`district.${id}.info`); },
  };
}
