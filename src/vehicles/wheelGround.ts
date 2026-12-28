import { Euler, Quaternion } from 'three';
import { drawnSurface } from '../roads/drawnSurface';

/** Posazení vozidla na nakreslený povrch: jen obraz, jízda a kolize dál počítají se svou výškou. */
export interface WheelPose {
  /** otočení v osách vozu (po natočení směrem jízdy) */
  q: Quaternion;
  pitch: number; roll: number;
  /** posun výšky středu proti poloze z jízdy */
  dy: number;
  /** poloha, pro kterou posazení platí */
  x: number; y: number; z: number; h: number; version: number;
}
export const wheelPose = (): WheelPose => ({ q: new Quaternion(), pitch: 0, roll: 0, dy: 0, x: NaN, y: 0, z: 0, h: 0, version: -1 });

/** vůz, jehož náklon řídí něco jiného (vlastní fyzika), nesmí nést staré posazení */
export function resetPose(p: WheelPose): void {
  if (p.x !== p.x) return;
  p.q.identity(); p.pitch = p.roll = p.dy = 0; p.x = NaN; p.version = -1;
}
/** o kolik výš leží na posazeném voze místo (x vlevo, z dopředu) proti vodorovné kabině */
export const poseLift = (p: Pick<WheelPose, 'dy' | 'pitch' | 'roll'> | null | undefined, x: number, z: number): number => p ? p.dy - z * Math.sin(p.pitch) + x * Math.sin(p.roll) : 0;

const euler = new Euler(), held = (v: number, m: number): number => Math.min(m, Math.max(-m, v));
/** největší sklon (stoupání na metr), který auto ve stání i po převzetí přebírá ze země */
export const PARK_MAX_TILT = 0.6;
/** dráha, po které vozidlo doběhne na jinou výšku (nájezd na obrubník, začátek vozovky) */
const RISE = 0.3;

/**
 * Posadí vozidlo na povrch pod koly: `base` je půl rozvoru, `track` půl rozchodu (0 = jednostopé).
 * Změna výšky dobíhá podle ujeté dráhy, stojící vozidlo se nehýbe. `ground` vrací výšku z kolizí.
 * `max` = mez náklonu podélného i příčného (rad); bez ní platí mírnější meze jedoucího provozu.
 */
export function seatOnWheels(p: WheelPose, x: number, y: number, z: number, h: number, base: number, track: number,
  ground: (x: number, z: number) => number, surface: Pick<typeof drawnSurface, 'at' | 'version'> = drawnSurface, max?: number): WheelPose {
  const moved = Math.hypot(x - p.x, z - p.z) + Math.abs(h - p.h) * base;
  if (moved < 1e-3 && Math.abs(y - p.y) < 1e-3 && p.version === surface.version) return p;
  const s = Math.sin(h), c = Math.cos(h);
  const at = (u: number, v: number) => { const wx = x + u * c + v * s, wz = z - u * s + v * c; return surface.at(wx, wz, ground(wx, wz)); };
  let front = at(track, base), back = at(track, -base), roll = 0;
  if (track) {
    const fr = at(-track, base), br = at(-track, -base);
    roll = held(Math.atan2(front + back - fr - br, 4 * track), max ?? 0.15);
    front = (front + fr) / 2; back = (back + br) / 2;
  }
  const pitch = -held(Math.atan2(front - back, 2 * base), max ?? 0.3), dy = held((front + back) / 2 - y, 0.3);
  // nové vozidlo, přemístění a stojící vozidlo, pod kterým se teprve načetla silnice, dosedne hned
  const k = !(moved < 3) || moved < 1e-3 ? 1 : 1 - Math.exp(-moved / RISE);
  p.pitch += (pitch - p.pitch) * k; p.roll += (roll - p.roll) * k; p.dy += (dy - p.dy) * k;
  p.q.setFromEuler(euler.set(p.pitch, 0, p.roll));
  p.x = x; p.y = y; p.z = z; p.h = h; p.version = surface.version;
  return p;
}
