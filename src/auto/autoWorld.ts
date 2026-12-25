// Fakta pro samostatný život ze skutečných dat simulace (#259): silniční graf, MHD, podniky, památky, úvazek a počasí.
import { nextShifts, type Employment } from '../activities/workPlan';
import { LANDMARKS } from '../data/landmarks';
import type { TransitData } from '../data/types';
import { toLocal } from '../geo/proj';
import { advanceAlcohol, type Alcohol } from '../player/alcohol';
import { fitForWork } from '../player/condition';
import type { RoadGraph } from '../roads/RoadGraph';
import { RESERVE_CENTS, type AutoFacts, type FoodPlaces, type Sight } from './autoDay';
import { Travel, TransitNet, type Walk } from './autoTravel';
import { autoWet } from './autoWeather';

/** Pietní místa jako cíl procházky nenabízíme (stejně jako taxi a úkoly). */
export const autoSights = (): Sight[] => LANDMARKS.filter((l) => !l.noGameplayTarget && l.kind !== 'shop' && l.kind !== 'transport')
  .map((l) => { const [x, z] = toLocal(l.lat, l.lon); return { id: l.id, x, z }; });

export function graphWalk(graph: Pick<RoadGraph, 'routeXZ'>): Walk {
  return (from, to) => {
    const route = graph.routeXZ(from.x, from.z, to.x, to.z, 'foot');
    if (!route) return null;
    // kousek mezi bodem a sítí se jde také, jen rovně
    const p = route.points, n = p.length;
    const ends = Math.hypot(p[0] - from.x, p[1] - from.z) + Math.hypot(p[n - 2] - to.x, p[n - 1] - to.z);
    return { meters: route.length + ends, points: [from.x, from.z, ...p, to.x, to.z] };
  };
}

export function autoFacts(world: { graph: Pick<RoadGraph, 'routeXZ'>; transit: Pick<TransitData, 'routes'>; food: FoodPlaces | null },
  person: { employment: Employment | null; alcohol: Alcohol; flat?: AutoFacts['flat']; reserveCents?: number }): AutoFacts {
  const travel = new Travel(graphWalk(world.graph), new TransitNet(world.transit));
  return {
    flat: person.flat, reserveCents: person.reserveCents ?? RESERVE_CENTS, food: world.food, sights: autoSights(), wet: autoWet,
    shifts: (now) => nextShifts(person.employment, now, 3),
    trip: (from, to, start, opts) => travel.trip(from, to, start, opts),
    fit: (energy, ms) => !fitForWork({ level: energy }, advanceAlcohol(person.alcohol, ms)),
  };
}

export function readFoodPlaces(raw: unknown): FoodPlaces | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || r.version !== 1) return null;
  const list = (v: unknown): v is [number, number, number][] => Array.isArray(v) && v.every((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite));
  const { cafe, restaurant, pub, fast_food } = r;
  return list(cafe) && list(restaurant) && list(pub) && list(fast_food) ? { cafe, restaurant, pub, fast_food } : null;
}
