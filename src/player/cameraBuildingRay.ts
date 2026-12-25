import type { GridIndex } from '../city/spatial';
import { clamp, pointInRing } from '../core/util';

type Point = { x: number; y: number; z: number };

/** Výška nebo bod roviny se změnou výšky na metr v obou směrech. */
type Plane = number | (Point & { dx: number; dz: number });

/** Plný díl budovy mezi dvěma rovinami. Otvory procházejí celým dílem. */
export interface CameraVolume {
  p: ArrayLike<number>;
  holes?: readonly ArrayLike<number>[];
  bottom: Plane;
  top: Plane;
}

const EPS = 1e-8; // metry
const CLEARANCE = 0.4;

/** První dotyk s hranicí prstence, v metrech v půdorysu od (x,z).
 * V soustavě paprsku je u vzdálenost podél něj a v kolmá odchylka.
 * Pro svislé rameno stačí libovolná osa a nulový dosah. */
function boundary(p: ArrayLike<number>, x: number, z: number, ux: number, uz: number, reach: number): number {
  let best = Infinity;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const ax = p[j] - x, az = p[j + 1] - z, bx = p[i] - x, bz = p[i + 1] - z;
    const va = az * ux - ax * uz, vb = bz * ux - bx * uz;
    if (Math.min(va, vb) > EPS || Math.max(va, vb) < -EPS) continue;
    const a = ax * ux + az * uz, b = bx * ux + bz * uz;
    let u: number;
    if (Math.abs(va) <= EPS && Math.abs(vb) <= EPS) {
      // Souběh po zdi, včetně začátku přímo na hraně.
      if (Math.max(a, b) < -EPS) continue;
      u = Math.max(0, Math.min(a, b));
    } else {
      u = a + (b - a) * clamp(va / (va - vb), 0, 1);
    }
    if (u >= -EPS && u <= reach + EPS) best = Math.min(best, clamp(u, 0, reach));
  }
  return best;
}

function height(p: Plane, a: Point): number {
  return typeof p === 'number' ? p : p.y + p.dx * (a.x - p.x) + p.dz * (a.z - p.z);
}

/** Parametr úsečky v uzavřeném objemu. Nejprve ořízneme výškou:
 * vstup střechou či spodkem může být uprostřed půdorysu, bez dotyku zdi. */
function entry(v: CameraVolume, a: Point, b: Point): number {
  const aboveA = a.y - height(v.bottom, a), aboveB = b.y - height(v.bottom, b);
  const belowA = height(v.top, a) - a.y, belowB = height(v.top, b) - b.y;
  if (Math.max(aboveA, aboveB) < 0 || Math.max(belowA, belowB) < 0) return Infinity;
  let lo = 0, hi = 1;
  if (aboveA < 0) lo = aboveA / (aboveA - aboveB);
  if (aboveB < 0) hi = aboveA / (aboveA - aboveB);
  if (belowA < 0) lo = Math.max(lo, belowA / (belowA - belowB));
  if (belowB < 0) hi = Math.min(hi, belowA / (belowA - belowB));
  if (lo > hi) return Infinity;

  const dx = b.x - a.x, dz = b.z - a.z;
  const x = a.x + lo * dx, z = a.z + lo * dz;
  if (pointInRing(x, z, v.p) && !v.holes?.some(h => pointInRing(x, z, h))) return lo;

  const len = Math.hypot(dx, dz), reach = len * (hi - lo);
  const ux = len ? dx / len : 1, uz = len ? dz / len : 0;
  let u = boundary(v.p, x, z, ux, uz, reach);
  for (const hole of v.holes ?? []) u = Math.min(u, boundary(hole, x, z, ux, uz, reach));
  return lo + u / (len || 1);
}

/** Izolovaná sonda pro rameno od oka k žádané poloze kamery, před korekcí terénu.
 * hit i distance jsou metry ve 3D. Chybějící dlaždice nevytváří překážku. */
export function cameraBuildingRay(eye: Point, camera: Point, index: GridIndex<CameraVolume>) {
  const dx = camera.x - eye.x, dz = camera.z - eye.z;
  const length = Math.hypot(dx, camera.y - eye.y, dz);
  // Celá úsečka včetně rohů buněk; GridIndex odstraní opakované výskyty téhož dílu.
  const volumes = index.query(eye.x + dx / 2, eye.z + dz / 2, Math.max(Math.abs(dx), Math.abs(dz)) / 2 + EPS);
  let first = Infinity;
  for (const volume of volumes) first = Math.min(first, entry(volume, eye, camera));
  const hit = first === Infinity ? null : first * length;
  // Minimum 1,2 m by při blízkém nárazu poslalo kameru za stěnu.
  return { hit, distance: hit === null ? length : Math.max(0, hit - CLEARANCE), candidates: volumes.length };
}
