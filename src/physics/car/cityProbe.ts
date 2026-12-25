// Zem města pod koly a karoserií: výška z `Collision.groundAt` (ulice, mosty, podlahy), sklon z okolních bodů.
import type { GroundProbe } from './CarWheels';
import type { Grip } from './carModel';

type GroundAt = (x: number, z: number, yHint: number, out: { y: number; water: boolean; bridge: boolean; level: number }) => { y: number; water: boolean };
/** půlka základny pro sklon (m) a největší sklon, který je ještě vozovka; strmější je hrana a sklon se z ní nebere */
const BASE = 0.4, STEEP = 0.7;

/**
 * `level` je výška vozovky pod autem. Bez ní se patro hledá podle výšky dotazu a pod nízkým mostem by horní rohy karoserie
 * vzaly za zem jeho mostovku.
 */
export function cityProbe(groundAt: GroundAt, gripAt: (x: number, z: number) => Grip, level?: () => number): GroundProbe {
  const g = { y: 0, water: false, bridge: false, level: 0 }, side = { y: 0, water: false, bridge: false, level: 0 };
  const slope = (x: number, z: number, dx: number, dz: number, hint: number): number => {
    const a = (g.y - groundAt(x - dx, z - dz, hint, side).y) / BASE, b = (groundAt(x + dx, z + dz, hint, side).y - g.y) / BASE;
    return Math.abs(a) > STEEP ? Math.abs(b) > STEEP ? 0 : b : Math.abs(b) > STEEP ? a : (a + b) / 2;
  };
  return (x, y, z, ux, uy, uz, max, out) => {
    // průsečík paprsku se zemí: ve svahu stačí jedna oprava polohy
    const hint = level ? level() + 0.3 : y;
    groundAt(x, z, hint, g);
    let dist = (y - g.y) / uy;
    if (ux || uz) { groundAt(x - ux * dist, z - uz * dist, hint, g); dist = (y - g.y) / uy; }
    if (g.water || !(dist <= max) || dist < -0.5) return false;
    const px = x - ux * dist, pz = z - uz * dist, gx = slope(px, pz, BASE, 0, hint), gz = slope(px, pz, 0, BASE, hint), l = 1 / Math.hypot(gx, 1, gz);
    out.dist = dist; out.nx = -gx * l; out.ny = l; out.nz = -gz * l; out.grip = gripAt(px, pz);
    return true;
  };
}
