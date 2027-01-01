import { clamp, lerp, mulberry32, pointInRing, Polyline } from '../core/util';
import { GridIndex } from '../city/spatial';
import type { TileData } from '../data/types';

// OSM identifikátory již obsažené v dlaždici světa. Geometrii nekopírujeme do zdrojového kódu.
const CEMETERY = 27376003;
const EXIT_PATH = 1569568061;
const VISITOR_PATHS = new Set([1312434307, 1312434308, 1569568054, 1569568055,
  1569568057, 1569568059, EXIT_PATH, 1569568062]);

export const KLAUSEN_EXIT = [-299.3, -276.5] as const;
export const LOCKED_GATE = [-291.0, -204.3] as const;

export interface CemeteryWall { ax: number; az: number; bx: number; bz: number; arcaded: boolean }

export interface CemeteryLayout {
  ring: number[];
  perimeter: Polyline;
  paths: Polyline[];
  exit: number | null;
}

export function cemeteryLayout(tile: Pick<TileData, 'areas' | 'roads'>): CemeteryLayout | undefined {
  const area = tile.areas.find((a) => a.id === CEMETERY && a.k === 'cemetery');
  if (!area || area.p.length < 6) return;
  // Souřadnice v binárních datech jsou v decimetrech, float32 jen přidává chybu reprezentace.
  const coords = (p: ArrayLike<number>) => Array.from(p, (v) => Math.round(v * 10) / 10);
  const ring = coords(area.p);
  const perimeter = new Polyline([...ring, ...ring.slice(0, 2)]);
  const paths = tile.roads.filter((r) => VISITOR_PATHS.has(r.id)).map((r) =>
    ({ id: r.id, line: new Polyline(coords(r.p)) }));
  const mappedExit = paths.find((p) => p.id === EXIT_PATH)?.line.project(...KLAUSEN_EXIT);
  const opening = perimeter.project(...KLAUSEN_EXIT);
  return { ring, perimeter, paths: paths.map((p) => p.line),
    exit: mappedExit && mappedExit.d < 1 && opening.d < 1 ? opening.s : null };
}

// Jediná mezera v exteriéru je na mapovaném výstupu vedle Klausové synagogy.
// Pokud cesta v datech chybí, necháváme zeď uzavřenou.
export function cemeteryWalls({ ring, perimeter, exit }: CemeteryLayout): CemeteryWall[] {
  const walls: CemeteryWall[] = [];
  for (let i = 0; i < perimeter.cum.length - 1; i++) {
    const a = perimeter.cum[i], b = perimeter.cum[i + 1];
    if (b - a < 0.06) continue;
    const px = ring[i * 2], pz = ring[i * 2 + 1];
    const j = (i * 2 + 2) % ring.length;
    const qx = ring[j], qz = ring[j + 1];
    // OSM 295285610, omítaná zeď se slepými arkádami v ulici U Starého hřbitova.
    const arcaded = px >= -304 && px <= -278.8 && pz <= -296.5 && pz >= -339.8
      && qx >= -304 && qx <= -278.8 && qz <= -288.6 && qz >= -339.8 && qz > pz;
    const add = (s0: number, s1: number) => {
      if (s1 - s0 < 0.04) return;
      const t0 = (s0 - a) / (b - a), t1 = (s1 - a) / (b - a);
      walls.push({ ax: lerp(px, qx, t0), az: lerp(pz, qz, t0), bx: lerp(px, qx, t1), bz: lerp(pz, qz, t1), arcaded });
    };
    if (exit === null) add(a, b);
    else {
      add(a, Math.min(b, exit - 0.72));
      add(Math.max(a, exit + 0.72), b);
    }
  }
  return walls;
}

export const CEMETERY_CENTER = [-293, -269] as const;
const CELL = 24;
const WALL_DISTANCE = 155;
const WALL_HEIGHT = 65;
export const STONE_TRIANGLES = 10;

export function cemeteryVisible(dx: number, dz: number, dy: number): boolean {
  return dx * dx + dz * dz < WALL_DISTANCE ** 2 && dy < WALL_HEIGHT;
}

export function cemeteryStoneLod(dx: number, dz: number, dy: number, inside: boolean): 0 | 1 | 2 {
  const d2 = dx * dx + dz * dz;
  if (inside && dy < 10 && d2 < 26 ** 2) return 0;
  return dy < 30 && d2 < 48 ** 2 ? 1 : 2;
}

export interface StoneCell { x: number; z: number; stones: GraveStone[] }

/** Střed buňky určuje LOD, vlastní obálka sloučeného meshe určuje viditelnost ve frustu. */
export function cemeteryStoneCells(stones: GraveStone[]): StoneCell[] {
  const cells = new Map<number, StoneCell>();
  for (const stone of stones) {
    const i = Math.floor(stone.x / CELL), j = Math.floor(stone.z / CELL);
    const key = i + j * 32;
    let cell = cells.get(key);
    if (!cell) cells.set(key, cell = { x: (i + 0.5) * CELL, z: (j + 0.5) * CELL, stones: [] });
    cell.stones.push(stone);
  }
  return [...cells.values()];
}

export interface GraveStone { x: number; z: number; w: number; h: number; d: number; yaw: number; tx: number; tz: number; variant: number; tone: number; sparse: boolean }
interface StoneClearance { ax: number; az: number; dx: number; dz: number; lengthSquared: number; radius: number }

function stoneClearances({ perimeter, paths }: CemeteryLayout): GridIndex<StoneClearance> {
  const index = new GridIndex<StoneClearance>(8);
  const add = ({ pts }: Polyline, radius: number) => {
    // Mřížka jen vyřazuje vzdálené úseky, o hranici pořád rozhoduje přesná projekce.
    const pad = radius + 0.001;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3];
      const dx = bx - ax, dz = bz - az, lengthSquared = dx * dx + dz * dz || 1;
      index.add('cemetery', { ax, az, dx, dz, lengthSquared, radius },
        Math.min(ax, bx) - pad, Math.min(az, bz) - pad, Math.max(ax, bx) + pad, Math.max(az, bz) + pad);
    }
  };
  add(perimeter, 1.05);
  for (const path of paths) add(path, 1.24);
  return index;
}

function clearOfPaths(index: GridIndex<StoneClearance>, candidates: StoneClearance[], x: number, z: number): boolean {
  candidates.length = 0;
  index.query(x, z, 0, candidates, false);
  for (const { ax, az, dx, dz, lengthSquared, radius } of candidates) {
    const t = clamp(((x - ax) * dx + (z - az) * dz) / lengthSquared, 0, 1);
    if (Math.hypot(x - (ax + dx * t), z - (az + dz * t)) <= radius) return false;
  }
  return true;
}

/** Modelová hustota, ne soupis hrobů: nepravidelné rozestupy, siluety a náklony bez jmen a nápisů. */
export function cemeteryStones(layout: CemeteryLayout): GraveStone[] {
  const rng = mulberry32(27376003), out: GraveStone[] = [];
  const step = 1.19, clearances = stoneClearances(layout), candidates: StoneClearance[] = [];
  for (let j = 0; j < 174; j++) for (let i = 0; i < 95; i++) {
    const x = -349 + (i + rng() * 0.76 + (j % 2) * 0.5) * step;
    const z = -378 + (j + rng() * 0.73) * step;
    if (!pointInRing(x, z, layout.ring) || !clearOfPaths(clearances, candidates, x, z) || rng() < 0.09) continue;
    out.push({
      x, z, w: 0.28 + rng() * 0.53, h: 0.22 + rng() ** 0.82 * 1.08, d: 0.12 + rng() * 0.18,
      yaw: 0.65 + (rng() - 0.5) * 1.93, tx: (rng() - 0.5) * 0.65, tz: (rng() - 0.5) * 0.62,
      variant: Math.floor(rng() * 4), tone: Math.floor(rng() * 6), sparse: rng() < 0.14,
    });
  }
  return out;
}
