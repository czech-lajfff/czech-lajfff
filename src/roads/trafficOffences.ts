import { WAY } from '../data/roadCodec.mjs';
import { signalColor, ctrlOffset, type SignalColor, type SignalStop } from './signals';

export type Offence = 'speed' | 'red' | 'wrongWay' | 'sidewalk' | 'pedestrian';
type Point = { x: number; z: number };

/** Limit zobrazíme jen při průjezdu po správné úrovni a uvnitř pásu vozovky. */
export function roadLimitAtSample(distance: number, halfWidth: number, vehicleY: number, roadY: number, sameLayer: boolean, limit: number): number | null {
  if (!sameLayer || !Number.isFinite(distance) || distance < 0 || distance > halfWidth ||
    !Number.isFinite(vehicleY) || !Number.isFinite(roadY) || Math.abs(vehicleY - roadY) > 1.5 ||
    !Number.isFinite(limit) || limit <= 0) return null;
  return limit;
}

/** Herní tolerance není zvýšení zákonného limitu. */
export function speedBand(kmh: number, limit: number): 0 | 1 | 2 | 3 | 4 {
  const over = kmh - limit;
  return limit <= 0 || over <= 3 ? 0 : over < 10 ? 1 : over < 20 ? 2 : over < 40 ? 3 : 4;
}

/** Posun po ose úseku, ne natočení stojícího auta. */
export function wrongWay(forward: boolean, backward: boolean, progress: number, distance: number): boolean {
  return forward !== backward && (forward ? -progress : progress) > Math.max(0.05, distance * 0.7);
}

/** Pouze vnitřek vykreslovaného pásu, ne obrubník nebo pouhá blízkost pěší cesty. */
export function pedestrianSurface(cls: string, flags: number, half: number, lateral: number, nearJunction: boolean): 'pedestrian' | 'sidewalk' | null {
  if (cls === 'pedestrian') return Math.abs(lateral) < half ? 'pedestrian' : null;
  const base = cls.replace('_link', '');
  if (nearJunction || base === 'motorway' || base === 'trunk') return null;
  const width = base === 'primary' ? 2.6 : base === 'secondary' ? 2.4 : base === 'tertiary' ? 2.2 : 1.9;
  const beyond = Math.abs(lateral) - half;
  return beyond > 0.2 && beyond < width - 0.2 && (flags & (lateral > 0 ? WAY.SIDEWALK_R : WAY.SIDEWALK_L)) ? 'sidewalk' : null;
}

/** Okamžik projetí příčného pásu v povoleném směru (0..1 mezi vzorky). */
export function crossStop(a: Point, b: Point, stop: SignalStop): number | null {
  const fx = Math.sin(stop.h), fz = Math.cos(stop.h);
  const along = (p: Point) => (p.x - stop.x) * fx + (p.z - stop.z) * fz;
  const before = along(a), after = along(b);
  if (before >= 0 || after < 0) return null;
  const t = -before / (after - before);
  const u = -(a.x + t * (b.x - a.x) - stop.x) * fz + (a.z + t * (b.z - a.z) - stop.z) * fx;
  return u >= stop.u0 && u <= stop.u1 ? t : null;
}

/** Čteme fázi stejného řadiče jako dopravní AI přesně v okamžiku průjezdu. */
export function crossedRed(a: Point & { time: number }, b: Point & { time: number }, stop: SignalStop,
  signalAt: (stop: SignalStop, time: number) => SignalColor | 'off' =
    (s, time) => signalColor(time, ctrlOffset(s.ctrl), s.group)): boolean {
  const f = crossStop(a, b, stop);
  return f !== null && signalAt(stop, a.time + f * (b.time - a.time)) === 'red';
}
