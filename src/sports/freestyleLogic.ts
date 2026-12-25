// Jednotné skóre triků a volného běhu po městě. Čistá logika: bez scény, času stránky a uložení.
import type { MoveState } from '../player/moveState';

export type FlowTrick = 'vault' | 'climb' | 'pullup' | 'catch' | 'gap' | 'drop' | 'roll';
export type RideTrick = 'ollie' | 'grind' | 'kickflip' | 'shuvit' | 'hop' | 'barspin' | 'tailwhip';
export type FreestyleTrick = FlowTrick | RideTrick;
export type FreestyleDiscipline = 'parkour-flow' | 'skateboard' | 'scooter';

/** Kolik sekund kombo čeká na další trik v plynulém pohybu. */
export const COMBO_WINDOW = 4;
/** Pod touto rychlostí (m/s) se čekání krátí třikrát: skóre odměňuje plynulost, ne přestávky. */
export const FLOW_SPEED = 2.5;
const MAX_MULTIPLIER = 8;

export interface Bank { readonly points: number; readonly tricks: number }

export class FreestyleCombo {
  points = 0;
  left = 0;
  last: FreestyleTrick | null = null;
  tricks = 0;
  private readonly seen = new Map<FreestyleTrick, number>();

  get active(): boolean { return this.tricks > 0; }
  /** Násobí různé triky, ne počet opakování. */
  get multiplier(): number { return Math.min(MAX_MULTIPLIER, Math.max(1, this.seen.size)); }
  get total(): number { return this.points * this.multiplier; }

  /** Opakovaný trik má v témže kombu poloviční, třetinovou… hodnotu, takže se nevyplatí skákat na místě. */
  add(trick: FreestyleTrick, points: number): void {
    if (!Number.isFinite(points) || points <= 0) return;
    const times = (this.seen.get(trick) ?? 0) + 1;
    this.seen.set(trick, times);
    this.points += Math.round(points / times);
    this.tricks++;
    this.last = trick;
    this.left = COMBO_WINDOW;
  }

  /** `hold` = trik právě probíhá (let, výlez), čekání stojí. Vrátí připsané kombo, když čas vyprší. */
  tick(dt: number, speed: number, hold: boolean): Bank | null {
    if (!this.active || hold || !(dt > 0)) return null;
    this.left -= dt * (speed < FLOW_SPEED ? 3 : 1);
    return this.left <= 0 ? this.bank() : null;
  }

  bank(): Bank | null {
    if (!this.active) return null;
    const result = { points: this.total, tricks: this.tricks };
    this.drop();
    return result;
  }

  drop(): void {
    this.points = this.left = this.tricks = 0;
    this.last = null;
    this.seen.clear();
  }
}

export interface FlowSample {
  readonly move: MoveState;
  readonly onGround: boolean;
  readonly x: number; readonly y: number; readonly z: number;
  /** Vodorovná rychlost v m/s. */
  readonly speed: number;
  /** Výška země (nebo hladiny) přímo pod postavou. */
  readonly floor: number;
}

export interface FlowEvent { readonly trick: FlowTrick; readonly points: number }
export type FlowResult = 'bail' | readonly FlowEvent[];

const NONE: readonly FlowEvent[] = [];
/** Mezera se počítá, až když je pod letem aspoň takhle hluboko. */
const GAP_DEPTH = 0.8;
const GAP_MIN = 1.8;
const DROP_MIN = 1.5;

/** Čte pohyb pěší postavy a pozná v něm přeskok, výlez, zachycení, mezeru, seskok a kotoul. */
export class FlowReader {
  private previous: FlowSample | null = null;
  private climb: { y: number; running: boolean; hung: boolean } | null = null;
  private vaulting = false;
  private air: { x: number; y: number; z: number; floor: number } | null = null;

  reset(): void { this.previous = this.climb = this.air = null; this.vaulting = false; }

  get busy(): boolean { return this.vaulting || this.climb !== null || this.air !== null; }

  sample(s: FlowSample): FlowResult {
    const p = this.previous;
    this.previous = s;
    if (!p) return NONE;
    // Přemístění (dveře, načtení) není trik.
    if (Math.hypot(s.x - p.x, s.z - p.z) > 3 || Math.abs(s.y - p.y) > 4) { this.climb = this.air = null; this.vaulting = false; return NONE; }
    if (s.move === 'hardLand') {
      this.climb = this.air = null;
      return p.move === 'hardLand' ? NONE : 'bail';
    }
    const events: FlowEvent[] = [];
    const hanging = s.move === 'hang' || s.move === 'shimmy', hung = p.move === 'hang' || p.move === 'shimmy';

    if (hanging && !hung) {
      this.air = null;
      events.push({ trick: 'catch', points: 60 });
    }
    if (s.move === 'vault') { this.vaulting = true; this.air = null; return events; }
    if (this.vaulting) { this.vaulting = false; events.push({ trick: 'vault', points: 80 }); }
    if (s.move === 'climb') {
      this.climb ??= { y: p.y, running: p.speed > FLOW_SPEED, hung };
      this.air = null;
      return events;
    }
    if (this.climb) {
      const c = this.climb, rise = s.y - c.y;
      this.climb = null;
      if (rise > 0.3) events.push(c.hung ? { trick: 'pullup', points: 120 }
        : { trick: 'climb', points: c.running ? 80 : 50 });
    }

    if (hanging) return events;
    if (!s.onGround) {
      this.air ??= { x: p.x, y: p.y, z: p.z, floor: Math.min(p.y, s.floor) };
      this.air.floor = Math.min(this.air.floor, s.floor);
    } else if (this.air) {
      const a = this.air, far = Math.hypot(s.x - a.x, s.z - a.z), drop = a.y - s.y;
      this.air = null;
      if (far >= GAP_MIN && a.floor < Math.min(a.y, s.y) - GAP_DEPTH) events.push({ trick: 'gap', points: Math.round(80 + 40 * far) });
      if (drop >= DROP_MIN) events.push({ trick: 'drop', points: Math.round(Math.min(160, 30 + 25 * drop)) });
      if (s.move === 'roll') events.push({ trick: 'roll', points: 100 });
    }
    return events;
  }
}
