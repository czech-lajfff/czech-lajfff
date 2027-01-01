// Počty jsou model poptávky, nikoli živá informace o obsazenosti z PID.
import { stopDemand } from './stopCrowd';

export function cabinCount(length: number, hour: number, seed: number): number {
  const capacity = length > 20 ? 10 : 6;
  return Math.round(capacity * stopDemand(hour) * (0.65 + 0.35 * ((seed >>> 0) % 97) / 96));
}

/** polovina místa, které člověk zabere podél vozu (m) */
export const RIDER_HALF = 0.25;

/** Posune místo z měchu (a od jeho kraje) do nejbližšího článku; `bodies` jsou skříně článků bez měchů. */
export function clearOfJoints(z: number, bodies: readonly { z0: number; z1: number }[]): number {
  let best = z, gap = Infinity;
  for (const b of bodies) {
    const inside = Math.min(b.z1 - RIDER_HALF, Math.max(b.z0 + RIDER_HALF, z)), d = Math.abs(inside - z);
    if (d < gap) { gap = d; best = inside; }
  }
  return best;
}

/** Od konců (kabina řidiče) a od osy (neprůhledné pozadí interiéru) necháváme odstup. */
export function cabinSeat(length: number, index: number, seed: number, bodies: readonly { z0: number; z1: number }[] = []) {
  const row = (index * 0.618034 + (seed % 31) / 31) % 1;
  return { x: index % 2 ? -0.75 : 0.75, z: clearOfJoints((row - 0.5) * (length - 4), bodies), standing: index >= (length > 20 ? 6 : 3) };
}

/** Ultra: spoj, jehož zaplnění se počítá */
export interface RideLoad {
  hour: number;
  /** sobota, neděle a svátek */ weekend: boolean;
  /** interval linky ve špičce (s, z jízdních řádů PID); častější linky vozí víc lidí */ headway: number;
  night: boolean;
  /** ujetá část trasy 0–1 */ along: number;
  seed: number;
}

/** Poptávka uvnitř vozů o víkendu: bez ranní špičky, nejvíc lidí jezdí odpoledne. */
const WEEKEND: readonly number[] = [0.24, 0.12, 0.06, 0.06, 0.1, 0.14, 0.18, 0.24, 0.34, 0.46, 0.55, 0.58, 0.58, 0.6, 0.64, 0.66, 0.66, 0.64, 0.6, 0.52, 0.44, 0.38, 0.34, 0.3];

/**
 * Počet cestujících na jedno sedadlo: 1 = tolik lidí, kolik je sedadel, víc = i stojící.
 * Model podle hodiny, dne, četnosti linky a polohy na trase (u konečných se vůz plní a vyprazdňuje), ne měření PID.
 */
export function rideFill(r: RideLoad): number {
  const x = ((r.hour % 24) + 24) % 24, i = Math.floor(x), day = r.weekend ? WEEKEND[i] + (WEEKEND[(i + 1) % 24] - WEEKEND[i]) * (x - i) : stopDemand(x);
  // noční linky jezdí zřídka, o to jsou plnější
  const demand = r.night ? (r.weekend ? 0.8 : 0.45) : day;
  const line = r.night ? 1 : Math.max(0.4, Math.min(1.1, 1.3 - 0.0011 * r.headway));
  const ends = Math.min(1, 0.3 + 4 * Math.max(0, Math.min(r.along, 1 - r.along)));
  return 1.35 * demand * line * ends * (0.75 + 0.5 * ((r.seed >>> 0) % 97) / 96);
}

/** místo cestujícího: sedadlo, nebo místo k stání */
export interface RideSlot { standing: boolean; slot: number }

/**
 * Pořadí, v jakém se vůz zaplňuje: lidé si sedají rozptýleně, zhruba každý sedmý zůstane stát u dveří a na poslední
 * volná sedadla už se nikdo nehrne. Žádné místo není v seznamu dvakrát, přidání člověka ostatní nepřesadí.
 */
export function rideSlots(seats: number, stands: number, seed: number): RideSlot[] {
  let s = (seed >>> 0) % 2147483646 + 1;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const free = (n: number, spread: boolean) => {
    const list = Array.from({ length: n }, (_, i) => i);
    if (spread) for (let i = n - 1; i > 0; i--) { const k = Math.floor(rnd() * (i + 1)); [list[i], list[k]] = [list[k], list[i]]; }
    return list;
  };
  // místa k stání jsou seřazená od dveří do uličky
  const sit = free(seats, true), stand = free(stands, false), out: RideSlot[] = [];
  while (sit.length || stand.length) {
    const up = stand.length > 0 && (!sit.length || rnd() < (sit.length < seats * 0.12 ? 0.7 : 0.14));
    out.push(up ? { standing: true, slot: stand.shift()! } : { standing: false, slot: sit.pop()! });
  }
  return out;
}

/** Blízká zastávka zná skutečné nástupy a výstupy; po projetí dalších zastávek
 * bez simulovaného nástupiště převládne zase hodinový model. Klíčem je spoj, ne linka. */
export class CabinLoad {
  private observed = new WeakMap<object, { stop: number; delta: number }>();
  delta(car: object, next: number) {
    const obs = this.observed.get(car);
    if (!obs || next < obs.stop) return 0;
    return Math.sign(obs.delta) * Math.max(0, Math.abs(obs.delta) - (next - obs.stop));
  }
  change(car: object, next: number, by: number) {
    this.observed.set(car, { stop: next, delta: Math.max(-3, Math.min(3, this.delta(car, next) + by)) });
  }
}
