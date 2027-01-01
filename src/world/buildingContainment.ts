import { pointInRing, ringArea } from '../core/util';
import { ARCADE_H, arcadeFloorAt } from './arcades';
import type { BuildingInfo } from './Buildings';
import { wallTop, type HeightFn, type WallOpening } from './cityWalls';
import { inPassage, PASSAGE_H } from './passageShape';

/** Jeden výskyt v dlaždici, nikoli OSM id: i dvě části téhož domu mohou mít různé výšky a díry. */
export interface Footprint {
  info: BuildingInfo;
  bottom: number;
  topAt?: (x: number, z: number) => number;
  wall?: WallOpening[];
  /** osy průchodů skrz stěny domu a poloviční šířka volného pruhu */
  cuts?: Map<ArrayLike<number>, number>;
  /** půdorysy chodeb mezi podloubími a podél cesty za podloubím */
  halls?: number[][];
}

export function buildingBottom({ base, rec }: BuildingInfo, height: HeightFn): number {
  if (!rec.minH) return base - 3; // zapuštění fasády do svahu jako v buildingGeometry
  // Worker posílá minimum terénu na obrysu. Je-li dodaná pata už zvednutá
  // (např. podchod), nepočítat světlost podruhé.
  const bottom = base + rec.minH;
  let ground = Infinity;
  for (let i = 0; i < rec.p.length; i += 2) {
    ground = Math.min(ground, height(rec.p[i], rec.p[i + 1]));
  }
  return Math.fround(ground + rec.minH) === Math.fround(base) ? base : bottom;
}

// Chodba odpovídá obdélníku od fasády po zadní stěnu arcadeSegments.
// Pilíře stejně jako mobiliář kontroluje resolve s poloměrem postavy.
function inArcade({ rec: { p }, arcades }: BuildingInfo, x: number, z: number): boolean {
  const sign = ringArea(p) > 0 ? 1 : -1;
  for (const { edge, t0, t1, depth } of arcades!) {
    const i = edge * 2, j = (i + 2) % p.length;
    const dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], len = Math.hypot(dx, dz);
    const u = (x - p[i]) * dx + (z - p[i + 1]) * dz;
    const v = ((z - p[i + 1]) * dx - (x - p[i]) * dz) * sign;
    if (len && u >= t0 * len && u <= t1 * len && v >= 0 && v <= depth * len) return true;
  }
  return false;
}

export const CUT_HALF = 1.6;

// Starší výřez bez PassagePlan: jen pás kolem osy, která skutečně proťala
// stěnu tohoto domu. Vynechaná stěna neotevírá celý dům ani ulici vedle.
function inCut(lines: Map<ArrayLike<number>, number>, x: number, z: number): boolean {
  for (const [p, half] of lines) for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1];
    const a = x - p[i], b = z - p[i + 1];
    const t = Math.max(0, Math.min(1, (a * dx + b * dz) / (dx * dx + dz * dz || 1)));
    if ((a - t * dx) ** 2 + (b - t * dz) ** 2 <= half ** 2) return true;
  }
  return false;
}

export function containsBody({ info, bottom, topAt, wall, cuts, halls }: Footprint, x: number, z: number, y: number, height: HeightFn, body = 1.8): boolean {
  const { rec, base, passage } = info, top = topAt?.(x, z) ?? info.collisionTop ?? info.top;
  const head = y + body;
  if (!wall && (head < bottom || y > top - 0.2 || bottom >= top)) return false;
  if (!pointInRing(x, z, rec.p) || rec.holes?.some(h => pointInRing(x, z, h))) return false;
  if (wall) return y < wallTop(height, x, z, rec.h) - 0.2 && !wall.some(o => pointInRing(x, z, o.quad));
  if (info.arcades?.length && head < arcadeCrown(info, x, z, height) && (inArcade(info, x, z) || halls?.some((q) => pointInRing(x, z, q)))) return false;
  if (passage && head < height(x, z) + PASSAGE_H && inPassage(passage, x, z)) return false;
  if (cuts && head < height(x, z) + PASSAGE_H && inCut(cuts, x, z)) return false;
  return true;
}

/** Koruna podloubí v místě chodce: stejná pata pole jako kresba, jinak stará výška base + ARCADE_H. */
function arcadeCrown(info: BuildingInfo, x: number, z: number, height: HeightFn): number {
  const p = info.rec.p;
  let crown = info.base + ARCADE_H;
  for (const s of info.arcades ?? []) {
    const i = s.edge * 2, j = (i + 2) % p.length;
    const dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], len = Math.hypot(dx, dz) || 1;
    const u = ((x - p[i]) * dx + (z - p[i + 1]) * dz) / len - s.t0;
    crown = Math.max(crown, arcadeFloorAt(p, s, Math.max(0, Math.min(s.t1 - s.t0, u)), info.base, height) + ARCADE_H);
  }
  return crown;
}
