// Z čeho rostou dovednosti (#241). Jeden bod = metr běhu; druhá úroveň stojí 5 000 bodů, desátá 405 000.
// Čistá tabulka a stopař jízdy; Game sem posílá jen polohu vozidla, nárazy a dokončené práce.
import type { RatingKind } from '../missions/rating';
import type { Practice } from './skills';

export type Gain = readonly [skill: Practice | 'strength', points: number];

/** Druhá úroveň řízení po 20 km, desátá po 1 620 km bez nehody. */
const DRIVE_PER_METRE = 0.25;
/** Desátá úroveň pilotáže po 22,5 hodiny ve vzduchu. */
const FLY_PER_SECOND = 5;
const LANDING = 400;
/** Plavecká technika: druhá úroveň po 1 km. */
export const SWIM_PER_METRE = 5;
/** Po nárazu se kilometry nepočítají, dokud řidič neujede kilometr v klidu. */
export const CRASH_PENALTY_METRES = 1000;
const CRASH_SPEED = 3;

/** Jeden dokončený úkon podle druhu práce (`missions.record`); záchranáři a policie jich za směnu zapíšou víc. */
const WORK: Partial<Record<RatingKind, readonly Gain[]>> = {
  courier: [['strength', 60]],
  waste: [['strength', 600]],
  fire: [['strength', 300]],
  ambulance: [['firstAid', 900], ['strength', 100]],
  taxi: [['speech', 150]],
  police: [['speech', 200]],
  inspector: [['speech', 200]],
};
/** Pěší směny a průvodcování; ostatní práce dovednost nemění. */
const SHIFT: Record<string, readonly Gain[]> = {
  stall: [['speech', 500]],
  leaflets: [['speech', 400]],
  upkeep: [['strength', 500]],
  windows: [['strength', 300]],
  guide: [['speech', 700]],
};

/** Hodnocení 1–5 hvězd násobí body 0,4 až 1,2: odbytá práce učí méně, ale něco ano. */
const quality = (stars: number): number => 0.2 + 0.2 * Math.min(5, Math.max(1, Number.isFinite(stars) ? stars : 1));

export const workGains = (kind: RatingKind, stars: number): Gain[] =>
  (WORK[kind] ?? []).map(([skill, points]) => [skill, points * quality(stars)]);
export const shiftGains = (job: string): readonly Gain[] => Object.hasOwn(SHIFT, job) ? SHIFT[job] : [];

export interface DriveSample { id: unknown; kind: 'road' | 'plane'; x: number; z: number; airborne: boolean }

/** Sleduje jedno vozidlo hráče; přenesení, výměna vozu ani stání body nedávají. */
export class DriveLog {
  private last: DriveSample | null = null;
  private penalty = 0;
  private air = 0;

  /** metry, které zbývají do konce „trestného“ kilometru po nehodě */
  get recovering(): number { return this.penalty; }

  crash(speed: number): void { if (speed >= CRASH_SPEED) this.penalty = CRASH_PENALTY_METRES; }

  step(now: DriveSample | null, dt: number): Gain | null {
    const before = this.last;
    this.last = now;
    if (!now || !before || now.id !== before.id || now.kind !== before.kind || !(dt > 0)) { this.air = 0; return null; }
    if (now.kind === 'plane') {
      if (now.airborne) { this.air += dt; return ['piloting', dt * FLY_PER_SECOND]; }
      // Přistání se počítá až po minutě letu, poskakování po dráze ne.
      const landed = before.airborne && this.air >= 60;
      if (before.airborne) this.air = 0;
      return landed ? ['piloting', LANDING] : null;
    }
    const metres = Math.hypot(now.x - before.x, now.z - before.z);
    if (!Number.isFinite(metres) || metres > 90 * dt + 1) return null;
    const clean = Math.max(0, metres - this.penalty);
    this.penalty = Math.max(0, this.penalty - metres);
    return clean > 0 ? ['driving', clean * DRIVE_PER_METRE] : null;
  }
}
