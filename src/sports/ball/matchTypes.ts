// Společné typy čistých simulací míčových her. Souřadnice jsou místní: x napříč, z podél hřiště, y výška nad zemí.
import type { PitchRec } from '../../data/types';

export interface Vec3 { x: number; y: number; z: number }
export type Side = 0 | 1;
export const other = (s: Side): Side => (1 - s) as Side;
export const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));

/** Míč patří fyzice (Rapier) nebo zkušebnímu integrátoru; simulace jej čte a při kopu mu nastaví rychlost. */
export interface MatchBall { p: Vec3; v: Vec3; /** simulace v tomto kroku míč změnila a fyzika má stav převzít */ dirty: boolean }

export type Gesture = 'none' | 'kick' | 'header' | 'save' | 'cheer' | 'sad';
/** Hráč zápasu. Prvního hráče domácích vede člověk: polohu mu zapisuje aplikace. */
export interface Athlete {
  side: Side; slot: number; keeper: boolean; human: boolean;
  x: number; z: number; heading: number; speed: number;
  gesture: Gesture; gestureLeft: number;
  /** celá délka gesta a poslední dotyk: výška míče (m), strana −1 vpravo … 1 vlevo a síla 0–1; jen pro pózu */
  gestureTotal: number; touch: { y: number; side: number; power: number };
}

/** Vstup člověka pro jeden krok; `aim` je místní směr pohledu. */
export interface HumanInput { primary: boolean; secondary: boolean; power: number; aim: number }
export const NO_INPUT: HumanInput = { primary: false, secondary: false, power: 0, aim: 0 };

/** Stejná čísla při stejném semínku: zápas v testu je opakovatelný. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function toLocal(p: PitchRec, x: number, z: number): { x: number; z: number } {
  const c = Math.cos(p.h), s = Math.sin(p.h), dx = x - p.x, dz = z - p.z;
  return { x: c * dx - s * dz, z: s * dx + c * dz };
}
export function toWorld(p: PitchRec, x: number, z: number): { x: number; z: number } {
  const c = Math.cos(p.h), s = Math.sin(p.h);
  return { x: p.x + c * x + s * z, z: p.z - s * x + c * z };
}

export function gesture(a: Athlete, g: Gesture, seconds: number, touch?: Partial<Athlete['touch']>): void {
  a.gesture = g; a.gestureLeft = a.gestureTotal = seconds;
  if (touch) a.touch = { y: 0.11, side: 0, power: 0.7, ...touch };
}
/** Radost nebo zklamání po rozhodnutí; rozjetý zákrok brankáře se kvůli ní neutne. */
export function react(a: Athlete, g: 'cheer' | 'sad', seconds: number): void { if (a.gesture !== 'save') gesture(a, g, seconds); }
/** Slavící nebo zklamaný hráč zůstane stát na místě. */
export const lingers = (a: Athlete): boolean => a.gesture === 'cheer' || a.gesture === 'sad';

/** Pohyb s omezeným zrychlením; hráč se otáčí po směru běhu, vestoje k `face`. */
export function runTo(a: Athlete, x: number, z: number, max: number, dt: number, face?: { x: number; z: number }, sidestep = false): void {
  if (a.human) return;
  const dx = x - a.x, dz = z - a.z, d = Math.hypot(dx, dz);
  const want = d < 0.12 ? 0 : Math.min(max, d * 3.2);
  a.speed += clamp(want - a.speed, -9 * dt, 5.5 * dt);
  const go = Math.min(d, a.speed * dt);
  if (d > 1e-4) { a.x += dx / d * go; a.z += dz / d * go; }
  const look = !(sidestep && face) && a.speed > 0.7 && d > 0.2 ? Math.atan2(dx, dz) : face ? Math.atan2(face.x - a.x, face.z - a.z) : a.heading;
  const turn = Math.atan2(Math.sin(look - a.heading), Math.cos(look - a.heading));
  a.heading += clamp(turn, -9 * dt, 9 * dt);
}

/** Hráči se neprolínají; člověkem vedenou postavu simulace neposouvá. */
export function separate(all: readonly Athlete[], min = 0.62): void {
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
    if (d >= min) continue;
    const nx = d > 1e-3 ? dx / d : 1, nz = d > 1e-3 ? dz / d : 0, push = min - d;
    const wa = a.human ? 0 : b.human ? 1 : 0.5;
    a.x -= nx * push * wa; a.z -= nz * push * wa; b.x += nx * push * (b.human ? 0 : 1 - wa); b.z += nz * push * (b.human ? 0 : 1 - wa);
  }
}

/** Zkušební míč bez Rapieru: tíže, odraz a tření. Používá ho jednotkový a bezokenní test, ne aplikace. */
export function integrateBall(b: MatchBall, dt: number, radius: number, restitution: number, gravity = 9.81): void {
  b.v.y -= gravity * dt;
  b.p.x += b.v.x * dt; b.p.y += b.v.y * dt; b.p.z += b.v.z * dt;
  if (b.p.y < radius && b.v.y < 0) { b.p.y = radius; b.v.y = b.v.y < -0.6 ? -b.v.y * restitution : 0; }
}
