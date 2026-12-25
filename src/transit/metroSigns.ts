import type { BuildingRec, RoadRec } from '../data/types';
import { FOOT_ROADS } from '../city/pedLogic';
import { pointInRing, ringArea } from '../core/util';
import { parterOpenings, wallRuns } from '../world/facade';
import { onRoad } from './tramClearance';

/** nejdál od mapovaného vchodu, kam se značka posune (m); velké nádražní haly mají vchod i desítky metrů uvnitř */
export const SIGN_REACH = 60;
/** nejmenší odstup sloupku od zdi: kotouč má poloměr 0,45 m a otáčí se za kamerou */
export const SIGN_WALL = 0.6;
/** odstup od obrubníku */
const SIGN_CURB = 0.4;
/** volný prostor po stranách dveří a před nimi */
const DOOR_SIDE = 0.4, DOOR_FRONT = 2.5;
/** rozestup dvou značek téže stanice */
const SIGN_GAP = 2;
/** vchody z nitra velké haly (posun nad `SHARE_FROM` m) stojí u společné značky, je-li do `SHARE` m od jejich místa */
const SHARE_FROM = 10, SHARE = 20;
/** spodní hrana, pod kterou se značka (3,55 m) vejde */
const SIGN_TOP = 3.8;
/** o kolik dál smí být místo na chodníku než místo jinde */
const OFF_WALK = 6;
const STEP = 0.75;

export interface SignSpot { x: number; z: number }
export interface SignSurroundings {
  buildings: readonly BuildingRec[];
  roads: readonly RoadRec[];
  /** další překážky (průjezdný profil tramvají, voda) */
  blocked?: (x: number, z: number) => boolean;
  /** značky stejné stanice, které už místo mají */
  taken?: readonly SignSpot[];
}

const solid = (b: BuildingRec): boolean => (b.minH ?? 0) < SIGN_TOP;

/** leží bod uvnitř hmoty domu (dvůr je venku)? */
export function insideBuilding(buildings: readonly BuildingRec[], x: number, z: number): boolean {
  return buildings.some((b) => solid(b) && pointInRing(x, z, b.p) && !b.holes?.some((h) => pointInRing(x, z, h)));
}

function pathDistance(p: ArrayLike<number>, x: number, z: number, closed: boolean): number {
  let best = Infinity;
  const n = p.length;
  for (let i = closed ? 0 : 2; i < n; i += 2) {
    const k = (i + n - 2) % n, ax = p[k], az = p[k + 1], dx = p[i] - ax, dz = p[i + 1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

/** stojí bod před dveřmi domu (bytovými i do obchodu)? Rozteč dveří je stejná jako ve fasádě. */
export function beforeDoor(b: BuildingRec, x: number, z: number): boolean {
  const p = b.p, n = p.length / 2, runs = wallRuns(p), sign = ringArea(p) > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], dx = p[j * 2] - ax, dz = p[j * 2 + 1] - az, len = Math.hypot(dx, dz);
    if (len < 0.5) continue;
    const u = ((x - ax) * dx + (z - az) * dz) / len, out = sign * ((x - ax) * dz - (z - az) * dx) / len;
    if (out < 0 || out > DOOR_FRONT || u < -DOOR_SIDE || u > len + DOOR_SIDE) continue;
    const s = runs.start[i] + u;
    for (const shop of [false, true]) for (const o of parterOpenings(runs.len[i], shop)) {
      if (o.y0 < 0.3 && s > o.u0 - DOOR_SIDE && s < o.u1 + DOOR_SIDE) return true;
    }
  }
  return false;
}

/** chodník: pěší cesta, nebo pruh podél vozovky */
function onWalk(roads: readonly RoadRec[], x: number, z: number): boolean {
  return roads.some((r) => {
    if (r.tunnel || r.bridge) return false;
    const d = pathDistance(r.p, x, z, false) - r.w / 2;
    return FOOT_ROADS.has(r.t) ? d < 0.5 : d > 0 && d < 3;
  });
}

const reaches = (p: ArrayLike<number>, x: number, z: number, r: number): boolean => {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
  return x > x0 - r && x < x1 + r && z > z0 - r && z < z1 + r;
};

/**
 * Místo značky metra: vchod zmapovaný uvnitř domu (stanice v přízemí, přístřešek nad schody) má značku venku před zdí,
 * co nejblíž a pokud možno na chodníku, ne ve vozovce, před dveřmi ani v jiné značce. Vchod mimo domy zůstává na místě,
 * null = v dosahu není volno.
 */
export function placeMetroSign(x: number, z: number, around: SignSurroundings): SignSpot | null {
  if (!insideBuilding(around.buildings, x, z)) return { x, z };
  const buildings = around.buildings.filter((b) => solid(b) && reaches(b.p, x, z, SIGN_REACH + 3));
  const roads = around.roads.filter((r) => reaches(r.p, x, z, SIGN_REACH + r.w / 2 + 3));
  const free = (px: number, pz: number): boolean => !insideBuilding(buildings, px, pz) &&
    !buildings.some((b) => reaches(b.p, px, pz, SIGN_WALL) && (pathDistance(b.p, px, pz, true) < SIGN_WALL || b.holes?.some((h) => pathDistance(h, px, pz, true) < SIGN_WALL))) &&
    // dvůr domu nemá přístup z ulice
    !buildings.some((b) => b.holes?.some((h) => pointInRing(px, pz, h))) &&
    !onRoad(roads, px, pz, SIGN_CURB) && !around.taken?.some((s) => Math.hypot(s.x - px, s.z - pz) < SIGN_GAP) && !around.blocked?.(px, pz) &&
    !buildings.some((b) => reaches(b.p, px, pz, DOOR_FRONT) && beforeDoor(b, px, pz));
  let best: SignSpot | null = null, score = Infinity;
  for (let d = STEP; d <= SIGN_REACH && d < score; d += STEP) {
    const n = Math.ceil((Math.PI * 2 * d) / STEP);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (!free(px, pz)) continue;
      const s = d + (onWalk(roads, px, pz) ? 0 : OFF_WALK);
      if (s < score) { score = s; best = { x: px, z: pz }; }
      if (s === d) break;
    }
  }
  if (!best || Math.hypot(best.x - x, best.z - z) < SHARE_FROM) return best;
  const at = best, shared = around.taken?.filter((s) => Math.hypot(s.x - at.x, s.z - at.z) < SHARE && !insideBuilding(buildings, s.x, s.z))
    .sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z))[0];
  return shared ? { x: shared.x, z: shared.z } : best;
}
