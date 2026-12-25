import { toLocal } from '../geo/proj';
import type { LodgingKind, Property } from './lodgingLogic';

const DEFAULT_SUPPLY = { source: 'default' } as const;

const APARTMENT_PILOT = [
  { label: 'lodging.district.newTown', center: toLocal(50.07964, 14.41765), radius: 265, weight: 3 },
  { label: 'lodging.district.zizkov', center: toLocal(50.08425, 14.44982), radius: 300, weight: 2 },
  { label: 'lodging.district.smichov', center: toLocal(50.07620, 14.40660), radius: 235, weight: 1 },
] as const;

const SUPPLY = {
  apartment: { source: 'ipr-reference', districts: APARTMENT_PILOT },
  hotel: DEFAULT_SUPPLY,
  hostel: DEFAULT_SUPPLY,
  guest_house: DEFAULT_SUPPLY,
  botel: DEFAULT_SUPPLY,
  camp_site: DEFAULT_SUPPLY,
} as const satisfies Record<LodgingKind, { source: 'default' } | { source: 'ipr-reference'; districts: typeof APARTMENT_PILOT }>;

export interface LodgingOffer {
  p: Property;
  x: number;
  z: number;
  dist: number;
}

/** Váhy jsou počty míst v místní nabídce, viz docs/UBYTOVANI.md. Vně pilotu platí běžný výpis. */
export function lodgingSupplyAt(kind: LodgingKind, x: number, z: number) {
  const profile = SUPPLY[kind];
  if (profile.source === 'default') return profile;
  const district = profile.districts.find(({ center: [cx, cz], radius }) => Math.hypot(x - cx, z - cz) <= radius);
  return district ? { source: profile.source, district } as const : DEFAULT_SUPPLY;
}

/** Nabídky vstupují v pořadí podle skutečné vzdálenosti. V místním výběru mají volné termíny přednost. */
export function localApartmentOffers(offers: readonly LodgingOffer[], x: number, z: number, available: (p: Property) => boolean) {
  const supply = lodgingSupplyAt('apartment', x, z);
  if (supply.source === 'default') return supply;
  const { district } = supply, [cx, cz] = district.center;
  const free: LodgingOffer[] = [], full: LodgingOffer[] = [];
  for (const offer of offers) {
    if (offer.p.kind !== 'apartment' || Math.hypot(offer.x - cx, offer.z - cz) > district.radius) continue;
    (available(offer.p) ? free : full).push(offer);
  }
  if (!free.length) return DEFAULT_SUPPLY;
  return { ...supply, apartments: [...free, ...full].slice(0, district.weight) };
}
