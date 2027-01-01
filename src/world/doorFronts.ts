import { LAZANSKY, palaceDoor } from './lazanskyPalace';
import { WIEHL, WIEHL_DOOR, WIEHL_DOOR_EDGE } from './wiehl';
import { ringArea } from '../core/util';
import { arcadeOpenings } from './arcades';
import { buildingStyle, isCornerProfile, type PlacedBuilding } from './buildingGeometry';
import { districtBandProfile } from './districtFacadeProfiles';
import { bayCount, cladStyle, HALL_STYLE, iprPlainFacade, lowFacadeShell, MIN_PORTAL_WALL, MIN_STUCCO_WALL, parterOpenings, wallRuns } from './facade';
import { isChurchBuilding, isHiddenBuilding } from './landmarkRules';
import { modernFacadeProfile } from './modernFacadeProfile';
import { SHOP_MAX_BAYS, SHOP_PACK_MIN, saskaStairFront, shopFrontOpenings, shopFrontsForRing } from './shopFrontPlan';
import { surveyedDoorAxes, surveyedFacade } from './surveyedFacade';
import { roofWingFronts } from './roofWingFronts';
import { splitWingEdge } from './roofWings';
import { cutsFacadeOpening, passageFacadeCuts } from './passageShape';

/** Střed dveří nakreslených na fasádě: bod na stěně a normála ven z domu. */
export interface DrawnDoor { x: number; z: number; nx: number; nz: number }
/** Dveře mají práh u země, okna a výlohy výš. */
const DOOR_SILL = 0.1;
/** Bod nabídky „E“ před dveřmi (m), stejně daleko od stěny jako jinde (Places.snap). */
export const DOOR_STEP = 0.9;
/** Dům bez bodu zájmu v tomto okolí (m) vchod do hry nemá. */
const POI_REACH = 18;

const doorCentres = (packed: number | undefined, length: number, shop: boolean, hall: boolean): number[] =>
  (packed !== undefined && packed >= SHOP_PACK_MIN ? shopFrontOpenings(packed) : parterOpenings(length, shop, hall))
    .filter(o => o.y0 < DOOR_SILL).map(o => (o.u0 + o.u1) / 2);

/** Středy nakreslených dveří jednoho domu ze stejných os, z nichž worker staví fasádu. Domy bez běžného parteru nic. */
export function drawnDoors(b: PlacedBuilding): DrawnDoor[] {
  const { rec } = b, p = rec.p, n = p.length / 2, out: DrawnDoor[] = [];
  if (rec.minH || b.wall || isHiddenBuilding(rec) || isChurchBuilding(rec) || lowFacadeShell(rec) || b.iprRoof && iprPlainFacade(b.iprRoof.eave, b.base)) return out;
  const profile = modernFacadeProfile(rec.id);
  if (profile && isCornerProfile(profile.code)) return out;
  const runs = wallRuns(p), side = ringArea(p) > 0 ? 1 : -1, arcades = b.arcades ?? [];
  const arc = arcades.length ? arcadeOpenings(p, arcades).spans : undefined;
  const fronts = roofWingFronts(rec, runs) ?? (b.shopPoints
    ? shopFrontsForRing(p, runs, b.shopPoints, arcades, b.coveredPassages ?? [], b.shopFullRuns, b.passage?.opens[0]) : undefined);
  const facadeCuts = b.passage && b.streetHeight
    ? passageFacadeCuts(p, b.passage.opens[0], runs.start, b.streetHeight, b.base) : undefined;
  const style = buildingStyle(rec), hall = cladStyle(rec, style.kind, style.roofShape, style.area) === HALL_STYLE;
  const edgeOf = (i: number) => {
    const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], dx = p[j * 2] - ax, dz = p[j * 2 + 1] - az, len = Math.hypot(dx, dz) || 1;
    return { len, at: (u: number, depth = 0): DrawnDoor => {
      const nx = side * dz / len, nz = -side * dx / len;
      return { x: ax + dx / len * u - nx * depth, z: az + dz / len * u - nz * depth, nx, nz };
    } };
  };
  for (let i = 0; i < n; i++) {
    const runLen = runs.len[i];
    if (runLen < MIN_PORTAL_WALL || profile && !(b.shopEdges?.has(i) && districtBandProfile(rec.id))) continue;
    const { len, at } = edgeOf(i), open = [...arc?.get(i) ?? [], ...b.passage?.opens[0][i] ?? []];
    const j = (i + 1) % n, ax = p[2 * i], az = p[2 * i + 1];
    if (rec.whole && splitWingEdge(rec.id, ax, az, p[2 * j], p[2 * j + 1])) continue;
    const historical = open.length === 0 && surveyedFacade(rec.id, ax, az, p[2 * j], p[2 * j + 1]);
    if (historical) {
      for (const axis of surveyedDoorAxes(historical, ax, az)) out.push(at(axis * len));
      continue;
    }
    if (rec.id === WIEHL) {
      if (i === WIEHL_DOOR_EDGE) out.push(at((WIEHL_DOOR[0] + WIEHL_DOOR[1]) / 2));
      continue;
    }
    if (rec.id === LAZANSKY) {
      const { nx, nz } = at(0);
      if (len > 5 && (nx < -0.9 || nz > 0.9)) {
        const d = palaceDoor(len, nx < -0.9);
        if (d !== undefined) out.push(at(side > 0 ? len - d : d));
        continue;
      }
    }
    const packed = saskaStairFront(rec.id, i, runLen) ?? fronts?.walls.get(i);
    const bays = bayCount(runLen);
    const radius = runLen / (packed !== undefined && packed >= SHOP_PACK_MIN ? Math.min(SHOP_MAX_BAYS, bays) : bays) / 2;
    const cuts = facadeCuts?.(i);
    for (const centre of doorCentres(packed, runLen, !!b.shopEdges?.has(i) && !b.shopPoints, hall && runLen >= MIN_STUCCO_WALL)) {
      const u = centre - runs.start[i];
      // nad podloubím a průchodem fasáda v přízemí není
      if (cuts && cutsFacadeOpening(cuts, centre, radius, 0)) continue;
      if (u > 0.3 && u < len - 0.3 && !open.some(([a, z]) => u > a && u < z)) out.push(at(u));
    }
  }
  // zadní stěna podloubí má vlastní osy od začátku úseku
  for (const a of arcades) for (const u of doorCentres(fronts?.backs.get(a), a.t1 - a.t0, false, false)) out.push(edgeOf(a.edge).at(a.t0 + u, a.depth));
  return out;
}

/**
 * Nakreslené dveře domů s bodem zájmu poblíž pro hlavní vlákno: [index budovy, x, z, nx, nz]…
 * Dveře, před kterými stojí jiný dům (společná zeď, i uvnitř podloubí souseda), vidět nejsou a vynechají se.
 */
export function packDrawnDoors(placed: readonly PlacedBuilding[], pois: readonly { x: number; z: number }[], inOther: (x: number, z: number, self: number) => boolean): Float32Array {
  const out: number[] = [];
  for (const [i, b] of placed.entries()) {
    const p = b.rec.p;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let k = 0; k < p.length; k += 2) { x0 = Math.min(x0, p[k]); x1 = Math.max(x1, p[k]); z0 = Math.min(z0, p[k + 1]); z1 = Math.max(z1, p[k + 1]); }
    if (!pois.some(q => q.x > x0 - POI_REACH && q.x < x1 + POI_REACH && q.z > z0 - POI_REACH && q.z < z1 + POI_REACH)) continue;
    for (const d of drawnDoors(b)) if (!inOther(d.x + d.nx * DOOR_STEP, d.z + d.nz * DOOR_STEP, i)) out.push(i, d.x, d.z, d.nx, d.nz);
  }
  return Float32Array.from(out);
}

/**
 * Nakreslené dveře, před kterými bod leží: do strany nejvýš `side` m a před stěnou nejvýš `ahead` m (zadní stěna podloubí).
 * Dál by značka ukazovala na dveře, u kterých nabídka neplatí.
 */
export function nearestDrawnDoor(fronts: ArrayLike<number> | undefined, x: number, z: number, side = 2, ahead = 5): DrawnDoor | null {
  let best: DrawnDoor | null = null, score = Infinity;
  for (let i = 0; i + 4 < (fronts?.length ?? 0); i += 5) {
    const dx = x - fronts![i + 1], dz = z - fronts![i + 2], nx = fronts![i + 3], nz = fronts![i + 4];
    const forward = dx * nx + dz * nz, across = Math.abs(dx * nz - dz * nx);
    if (forward < 0 || forward > ahead || across > side || across + forward * 0.5 >= score) continue;
    score = across + forward * 0.5;
    best = { x: fronts![i + 1], z: fronts![i + 2], nx, nz };
  }
  return best;
}

/** Nakreslené dveře jedné budovy (null = všech) do `reach` m od bodu, od nejbližších. */
export function doorsOfBuilding(fronts: ArrayLike<number> | undefined, building: number | null, x: number, z: number, reach: number): DrawnDoor[] {
  const out: { door: DrawnDoor; dist: number }[] = [];
  for (let i = 0; i + 4 < (fronts?.length ?? 0); i += 5) {
    if (building !== null && fronts![i] !== building) continue;
    const door = { x: fronts![i + 1], z: fronts![i + 2], nx: fronts![i + 3], nz: fronts![i + 4] }, dist = Math.hypot(door.x - x, door.z - z);
    if (dist <= reach) out.push({ door, dist });
  }
  return out.sort((a, b) => a.dist - b.dist).map(({ door }) => door);
}
