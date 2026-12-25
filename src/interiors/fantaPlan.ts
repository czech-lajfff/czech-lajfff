// Měřítko vychází z herního průčelí, proporce a členění z fotografií (docs/visuals/fantova-hala.md).
import { TOWERS } from '../world/landmarkRules';

export const FANTA_HALL = 'fanta-hall';
export const FANTA_WIDTH = 25;
export const FANTA_DEPTH = 19.5;
export const FANTA_FRONT = 8.5; // +z odpovídá průčelí; přední stěna uzavírá půlelipsu
export const FANTA_SPAWN = { x: 0, z: 6.7 };
export const FANTA_EXIT = { x: 0, z: 7.65 };
export const FANTA_CAFE = { x: -8.7, z: 2.8 };
export const FANTA_VIEW = { x: 0, z: -6.6 };
const FANTA_BAYS = 12;

const tower = TOWERS.find(t => t.key === 'fantaStation')!;
const c = Math.cos(tower.a), s = Math.sin(tower.a);
// Druhé křídlo prostředních dveří, pod markýzou, před modelem (líc −15,7 m).
export const FANTA_DOOR = { x: tower.c[0] + 1.1 * c + 17 * s, z: tower.c[1] + 1.1 * s - 17 * c, heading: Math.PI - tower.a };

const FANTA_HALL_HOURS = { open: 3.5, close: 1.25 };
const FANTA_CAFE_HOURS = { open: 8, close: 20 };

export const fantaHallOpen = (hour: number) => hour >= FANTA_HALL_HOURS.open || hour < FANTA_HALL_HOURS.close;
export const fantaCafeOpen = (hour: number) => hour >= FANTA_CAFE_HOURS.open && hour < FANTA_CAFE_HOURS.close;

export type HallPoint = { x: number; z: number };
export type FantaResume = HallPoint & { heading: number };

export const FANTA_RIM: HallPoint[] = Array.from({ length: FANTA_BAYS + 1 }, (_, i) => {
  const a = i * Math.PI / FANTA_BAYS;
  return { x: FANTA_WIDTH * .5 * Math.cos(a), z: FANTA_FRONT - FANTA_DEPTH * Math.sin(a) };
});
export const FANTA_VOID = { x: 0, z: .4, rx: 4.1, rz: 4.4 };
export const FANTA_TABLES = [-1, 1].flatMap(sign => [-3.6, -.35, 5].map(z => ({ x: sign * (z < -3 ? 6.9 : 8), z })));
// Za pultem zůstává mezi nábytkem a zakřivenou stěnou průchod pro kapsli hráče.
export const FANTA_COUNTER = { x0: -10.4, x1: -9.4, z0: .6, z1: 4.2 };
export const FANTA_FURNITURE = [FANTA_COUNTER, ...FANTA_TABLES.map(({ x, z }) => ({ x0: x - .48, x1: x + .48, z0: z - 1.02, z1: z + 1.02 }))];

export const FANTA_EDGES = FANTA_RIM.map((p, i) => {
  const q = FANTA_RIM[(i + 1) % FANTA_RIM.length];
  const dx = q.x - p.x, dz = q.z - p.z, length = Math.hypot(dx, dz);
  return { ...p, nx: dz / length, nz: -dx / length };
});

export function sanitizeFantaResume(raw: unknown): FantaResume | undefined {
  if (!raw || typeof raw !== 'object') return;
  const { x, z, heading } = raw as Partial<FantaResume>;
  if (typeof x !== 'number' || typeof z !== 'number' || typeof heading !== 'number' ||
      !Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(heading)) return;
  // Poloměr postavy jako v Player.update s tolerancí pro polohu po projekci kolize.
  const radius = .35 - .00001;
  if (FANTA_EDGES.some(e => (x - e.x) * e.nx + (z - e.z) * e.nz < radius)) return;
  const v = FANTA_VOID;
  if (Math.hypot((x - v.x) / (v.rx + radius), (z - v.z) / (v.rz + radius)) < 1) return;
  if (FANTA_FURNITURE.some(b => Math.hypot(Math.max(0, b.x0 - x, x - b.x1), Math.max(0, b.z0 - z, z - b.z1)) < radius)) return;
  return { x, z, heading: heading % (2 * Math.PI) };
}

/** Rozptýlené denní světlo a jas oken; bez stínů a bez dalších průchodů. */
export const fantaDaylight = (elevation: number, cloud: number) =>
  Math.max(0, Math.min(1, (elevation + .10) * 2.6)) * (1 - .54 * cloud);
