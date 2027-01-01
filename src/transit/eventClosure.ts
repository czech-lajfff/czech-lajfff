// Výluka MHD při uzavírce trati závodu: které úseky linky jsou zavřené a na které zastávce před nimi vůz končí. Bez světa.
import type { Polyline } from '../core/util';

export interface Course {
  /** osa trati s kilometrem */
  points: readonly { x: number; z: number; km: number }[];
  /** je teď trať na kilometru zavřená? */
  closed: (km: number) => boolean;
  /** mění se s každou změnou uzavírky */
  key: string;
}

/** jak blízko ose trati je kolej nebo pruh už mezi běžci (m), krok po trase a mezera, přes kterou se úseky spojí */
const REACH = 6.5, STEP = 4, JOIN = 60, CELL = 32;
/** vůz končí tak daleko před zavřeným úsekem, když mezi ním a tratí žádná zastávka není (m) */
const SHORT = 6;

export class EventClosure {
  private cells = new Map<number, number[][]>();
  private course: Course | null = null;
  /** místa linky na trati: [metr linky, kilometry trati…] */
  private hits = new Map<Polyline, number[][]>();
  private cache = new Map<Polyline, number[]>();
  /** roste při každé změně zavřených úseků, pro mezipaměti odvozené z `ranges` */
  revision = 0;

  get active(): boolean { return this.course !== null; }

  set(course: Course | null): void {
    if (course?.points !== this.course?.points) { this.hits.clear(); this.cells.clear(); if (course) this.index(course); }
    if (course?.key !== this.course?.key || course?.points !== this.course?.points) { this.cache.clear(); this.revision++; }
    this.course = course;
  }

  private index({ points }: Course): void {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], l = Math.hypot(b.x - a.x, b.z - a.z);
      if (l > 60) continue; // přerušená trať
      const seg = [a.x, a.z, b.x, b.z, a.km, b.km], own = new Set<number>();
      for (let k = 0, n = Math.ceil(l / 8) || 1; k <= n; k++) for (const dx of [-REACH, REACH]) for (const dz of [-REACH, REACH])
        own.add(this.cell(a.x + (b.x - a.x) * k / n + dx, a.z + (b.z - a.z) * k / n + dz));
      for (const c of own) { const list = this.cells.get(c); if (list) list.push(seg); else this.cells.set(c, [seg]); }
    }
  }
  private cell(x: number, z: number): number { return (Math.floor(x / CELL) + 4096) * 8192 + Math.floor(z / CELL) + 4096; }

  /** spočítá linku proti trati; volá se po jedné za snímek. Vrátí, jestli bylo co počítat */
  prepare(track: Polyline): boolean {
    if (!this.course || this.hits.has(track)) return false;
    const out: number[][] = [];
    for (let s = 0; s <= track.length; s += STEP) {
      const [x, z] = track.sample(s), kms: number[] = [];
      for (const [ax, az, bx, bz, ka, kb] of this.cells.get(this.cell(x, z)) ?? []) {
        const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(x - ax - dx * t, z - az - dz * t) > REACH) continue;
        const km = Math.round((ka + (kb - ka) * t) * 10) / 10;
        if (!kms.includes(km)) kms.push(km);
      }
      if (kms.length) out.push([s, ...kms]);
    }
    this.hits.set(track, out);
    this.cache.delete(track);
    this.revision++;
    return true;
  }

  /** zavřené úseky linky [od, do, …] v metrech trasy */
  ranges(track: Polyline): readonly number[] {
    const { course } = this;
    if (!course) return NONE;
    let out = this.cache.get(track);
    if (!out) {
      out = [];
      for (const [s, ...kms] of this.hits.get(track) ?? []) {
        if (!kms.some(course.closed)) continue;
        if (out.length && s - out[out.length - 1] <= JOIN) out[out.length - 1] = s; else out.push(s, s);
      }
      this.cache.set(track, out);
    }
    return out;
  }
}
const NONE: readonly number[] = [];

/** Kde kvůli uzavírce skončí směna hráče: `last` = poslední zastávka před nejbližším zavřeným úsekem před vozem (−1 žádná), `at` = nejzazší metr trasy. */
export function shiftEnd(ranges: readonly number[], stopS: readonly number[], s: number): { last: number; at: number } | null {
  for (let i = 0; i < ranges.length; i += 2) {
    const at = ranges[i] - SHORT;
    if (ranges[i] <= s) continue;
    let last = -1;
    while (last + 1 < stopS.length && stopS[last + 1] < ranges[i]) last++;
    return { last, at: Math.max(at, last >= 0 ? stopS[last] : at) };
  }
  return null;
}

/** Je místo trasy v zavřeném úseku? */
export const closedAt = (ranges: readonly number[], s: number): boolean => {
  for (let i = 0; i < ranges.length; i += 2) if (s >= ranges[i] && s <= ranges[i + 1]) return true;
  return false;
};

/**
 * Kam smí vůz dojet: `hold` = místo, kde končí jízda před nejbližším zavřeným úsekem, `ended` = už tam stojí.
 * Vůz, který uzavírka zastihla uvnitř, úsek dojede. Infinity = před vozem nic zavřeného není.
 */
export function closureStop(ranges: readonly number[], stopS: readonly number[], car: { s: number; next: number; dwell: number; speed: number }): { hold: number; ended: boolean } {
  for (let i = 0; i < ranges.length; i += 2) {
    if (ranges[i] <= car.s) continue;
    let last = -1;
    while (last + 1 < stopS.length && stopS[last + 1] < ranges[i]) last++;
    // poslední zastávka před tratí je ještě před vozem: normálně v ní zastaví
    if (car.next <= last) return { hold: Infinity, ended: false };
    const hold = last >= 0 && car.s <= stopS[last] + 1 ? car.s : Math.max(car.s, ranges[i] - SHORT);
    return { hold, ended: car.dwell <= 0 && car.speed < 0.2 && hold - car.s < 1 };
  }
  return { hold: Infinity, ended: false };
}
