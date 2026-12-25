import { mulberry32 } from '../core/util';
import type { RoadGraph } from '../roads/RoadGraph';
import type { Objective, Offer, Point, Rating } from './MissionRunner';
import { ambulanceCallTier } from './career';
import { chooseEmsCase, type EmsCaseDef, type EmsConditions } from './emsCases';
import { nearestByRoad, pickIncident, type IncidentSite } from './incidentSites';

/** Příjmy ve výřezu. Bod leží na veřejné či areálové komunikaci u nemocnice (docs/MISSION-EMS.md). */
export const hospitals = [
  { x: -4143, z: -464, label: 'ems.uvn' },
  { x: 180, z: -603, label: 'ems.frantisek' },
  { x: 3075, z: -3020, label: 'ems.bulovka' },
  { x: -40.6, z: 1553.9, label: 'ems.vfn' },
  { x: 4055.7, z: 1256.7, label: 'ems.vinohrady' },
  { x: -5678, z: 1458, label: 'ems.motol' },
] as const;
export type Hospital = typeof hospitals[number];

/** Převoz hráče po úrazu: nejbližší příjem vzdušnou čarou. */
export function nearestEmsHospital(x: number, z: number): Hospital {
  const distance = (p: Hospital) => Math.hypot(x - p.x, z - p.z);
  return hospitals.reduce((a, b) => distance(a) <= distance(b) ? a : b);
}

/** Záchranář v pražské platové sféře 2025: 81 132 Kč/měs. / 174 h ≈ 466 Kč/h (docs/ECONOMY.md). */
export const AMBULANCE_HOURLY_RATE = 466;

/** Mzda za skutečně odpracovaný čas výjezdu v sekundách, zaokrouhlená na celé koruny jako ostatní práce. */
export function ambulanceWage(seconds: number): number {
  return Number.isFinite(seconds) && seconds > 0 ? Math.round(AMBULANCE_HOURLY_RATE * seconds / 3600) : 0;
}

/** `clock` je čas jízdy pro lhůtu, `worked` odpracovaný čas podle hodin. Odpracovaná mzda je chráněná; čas, chybné rozhodnutí a škoda sníží jen hvězdy. */
export function ambulanceRating(clock: number, limit: number, mistakes = 0, worked = clock): Rating {
  const pay = ambulanceWage(worked);
  return { stars: Math.max(1, (clock <= limit * 0.8 ? 5 : 4) - mistakes), pay, tip: 0, protectedPay: pay };
}

export type EmsStep = 'drive' | 'check' | 'decide' | 'lift' | 'push' | 'load' | 'board' | 'transport' | 'unload' | 'bring' | 'handover';
const TRANSPORT: readonly EmsStep[] = ['lift', 'push', 'load', 'board', 'transport', 'unload', 'bring', 'handover'];
const ON_SITE: readonly EmsStep[] = ['board'];
/** Doba držení akce v sekundách; vyšetření má vlastní časy v emsCases. */
const HOLD: Partial<Record<EmsStep, number>> = { lift: 6, load: 6, unload: 5, handover: 8 };
const IN_VEHICLE: ReadonlySet<EmsStep> = new Set(['drive', 'transport']);

/** Pořadí kroků případu; `transport` = zvolený převoz, jinak ošetření na místě. */
export function emsSteps(kind: EmsCaseDef, transport: boolean): EmsStep[] {
  return ['drive', ...kind.checks.map((): EmsStep => 'check'), 'decide', ...(transport ? TRANSPORT : ON_SITE)];
}

export interface EmsPlaces { scene: Point; patient: Point; loading: Point; hospital: Point; desk: Point }

/** Cíle pro MissionRunner; `kept` ponechá už splněné kroky beze změny (Runner.replan). */
export function emsObjectives(kind: EmsCaseDef, steps: readonly EmsStep[], places: EmsPlaces, kept: readonly Objective[] = []): Objective[] {
  const zone = (p: Point, radius: number) => ({ x: p.x, z: p.z, radius });
  return steps.map((step, i): Objective => {
    if (i < kept.length) return kept[i];
    switch (step) {
      case 'drive': return { kind: 'goTo', at: zone(places.scene, 14), maxSpeed: 0.8 };
      case 'transport': return { kind: 'goTo', at: zone(places.hospital, 14), maxSpeed: 0.8 };
      case 'check': return { kind: 'interactHold', at: zone(places.patient, 2.5), seconds: kind.checks[i - 1].seconds };
      case 'lift': return { kind: 'interactHold', at: zone(places.patient, 2.8), seconds: HOLD.lift! };
      case 'load': case 'unload': return { kind: 'interactHold', at: zone(places.loading, 4), seconds: HOLD[step]! };
      case 'handover': return { kind: 'interactHold', at: zone(places.desk, 4), seconds: HOLD.handover! };
      default: return { kind: 'confirm' };
    }
  });
}

export const emsFootSteps = (steps: readonly EmsStep[]): number[] =>
  steps.flatMap((step, i) => IN_VEHICLE.has(step) ? [] : [i]);

/** Časová rezerva výjezdu: jízda průměrnou městskou rychlostí 25 km/h s rezervou a práce na místě a při předání. */
export function emsLimit(meters: number, urgent: boolean): number {
  return Math.round(((urgent ? 540 : 660) + meters / (25 / 3.6) * (urgent ? 1.5 : 1.8)) / 30) * 30;
}

/** Délka příjezdu k pacientovi po silnici. */
const RANGE = { min: 500, max: 3500 };

export interface EmsCall {
  readonly site: IncidentSite;
  readonly hospital: Hospital;
  readonly kind: EmsCaseDef;
  readonly steps: readonly EmsStep[];
  readonly spec: Pick<Offer, 'objectives' | 'limit' | 'base' | 'footSteps'>;
}

/** Stejné semínko, místo a podmínky dají stejnou výzvu. Bez dosažitelného místa či příjmu nabídka nevznikne. */
export function emsDispatch(seed: number, rank: number, from: Point, conditions: EmsConditions, graph: RoadGraph,
  avoid?: (p: Point) => boolean): EmsCall | null {
  const rand = mulberry32(seed);
  const kind = chooseEmsCase(rand(), ambulanceCallTier(rank), conditions);
  const site = pickIncident(graph, from, Math.floor(rand() * 0x100000000), RANGE, avoid);
  if (!site) return null;
  const hospital = nearestByRoad(graph, site, hospitals);
  if (!hospital) return null;
  const steps = emsSteps(kind, true);
  // Místo pacienta a nakládky se upřesní po příjezdu, kdy jsou načtené budovy a mobiliář.
  const places = { scene: site, patient: site, loading: site, hospital: hospital.site, desk: hospital.site };
  return { site, hospital: hospital.site, kind, steps, spec: { objectives: emsObjectives(kind, steps, places),
    footSteps: emsFootSteps(steps), limit: emsLimit(site.meters + hospital.meters, kind.urgent), base: 0 } };
}
