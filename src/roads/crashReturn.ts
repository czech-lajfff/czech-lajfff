// Návrat auta z provozu po střetu na trasu (#1347): čistá logika bez enginu.
import type { CrashedCar } from '../physics/car/CrashedCar';

/** odchylka od polohy v pruhu: dopředu, vpravo (m) a natočení (rad) */
export interface LaneOffset { along: number; side: number; turn: number }
export interface CrashState {
  body: CrashedCar;
  /** loose = hýbe s ním fyzika, wait = řidič stojí, return = vrací se do pruhu, wreck = nepojízdné */
  phase: 'loose' | 'wait' | 'return' | 'wreck';
  /** směr pruhu, jak ho sleduje auto na trase; natočení po střetu se přičítá */
  laneH: number;
  off: LaneOffset;
  /** ujetá část návratu a jeho celá délka (m) */
  done: number; length: number;
  /** nejsilnější náraz (m/s) */
  hit: number;
  /** odvalení kol od střetu je v `AiCar.roll`; naklonění karoserie pro kresbu */
  pitch: number; roll: number;
}

/** silnější náraz (m/s) auto znehybní */
export const WRECK_FROM = 14;
/** jak dlouho po střetu řidič stojí (s) */
export const CRASH_WAIT = 4;

/** Vrátí se auto samo? Musí být pojízdné, blízko pruhu a zhruba po směru. */
export const canReturn = (o: LaneOffset, upright: boolean, hit: number): boolean =>
  upright && hit < WRECK_FROM && Math.abs(o.along) < 8 && Math.abs(o.side) < 7 && Math.abs(o.turn) < 1.2;
/** délka návratu do pruhu: směr jízdy se od pruhu neodchýlí o víc než asi 14° a auto před svým místem necouvá */
export const returnLength = (o: LaneOffset): number => Math.max(8, Math.abs(o.along) * 2, Math.abs(o.side) * 6, Math.abs(o.turn) * 10);

/** Zbylá odchylka po ujetí `done` metrů; natočení odpovídá skutečnému směru pohybu. */
export function returnOffset(o: LaneOffset, done: number, length: number): LaneOffset {
  const u = Math.max(0, Math.min(1, done / length)), k = 1 - u * u * (3 - 2 * u), slope = -6 * u * (1 - u) / length;
  return { along: o.along * k, side: o.side * k, turn: o.turn * k - Math.atan(o.side * slope) };
}

/** Nejmenší vzdálenost os dvou kapslí a normála od první ke druhé. */
export function capsuleGap(a: { x: number; z: number; h: number; half: number }, b: { x: number; z: number; h: number; half: number }): { d: number; nx: number; nz: number } {
  let best = { d: Infinity, nx: 0, nz: 1 };
  const scan = (p: typeof a, q: typeof a, sign: number): void => {
    const fx = Math.sin(p.h), fz = Math.cos(p.h);
    for (let k = -2; k <= 2; k++) {
      const x = q.x + Math.sin(q.h) * q.half * k / 2, z = q.z + Math.cos(q.h) * q.half * k / 2;
      const t = Math.max(-p.half, Math.min(p.half, (x - p.x) * fx + (z - p.z) * fz)), dx = x - p.x - fx * t, dz = z - p.z - fz * t, d = Math.hypot(dx, dz);
      if (d < best.d) best = { d, nx: sign * dx / (d || 1), nz: sign * dz / (d || 1) };
    }
  };
  scan(a, b, 1); scan(b, a, -1);
  return best;
}
