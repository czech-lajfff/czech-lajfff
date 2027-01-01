import { addresses } from '../data/roofWingAddresses.json';
import { splits } from '../data/roofWingsLinks.json';
import type { HouseNumberRec } from '../data/types';
import { bayCount, MIN_PORTAL_WALL, snapFacade, wallRuns } from './facade';
import { splitWingEdge } from './roofWings';
import { packShopFront, projectShopPoint, SHOP_HOME, SHOP_MAX_BAYS, SHOP_WINDOW, type shopFrontsForRing } from './shopFrontPlan';

type Outline = { id: number; p: ArrayLike<number>; whole?: ArrayLike<number> };
const byId = new Map(Object.entries(splits).map(([key, { id }]) => [id, addresses[key as keyof typeof splits]]));

/** Nejbližší původní fasáda k bodu adresy. Vnitřní řez není kandidát na vstup. */
function nearestEdge(p: ArrayLike<number>, x: number, z: number, splitId?: number) {
  let best: { edge: number; x: number; z: number; u: number; len: number; distance: number } | undefined;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length, ax = p[i], az = p[i + 1], bx = p[j], bz = p[j + 1];
    if (splitId !== undefined && splitWingEdge(splitId, ax, az, bx, bz)) continue;
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
    if (len < MIN_PORTAL_WALL) continue;
    const u = projectShopPoint(x - ax, z - az, dx, dz);
    const px = ax + dx * u / len, pz = az + dz * u / len, distance = Math.hypot(px - x, pz - z);
    if (!best || distance < best.distance) best = { edge: i / 2, x: px, z: pz, u, len, distance };
  }
  return best;
}

function entrance(rec: Outline) {
  const address = rec.whole && byId.get(rec.id);
  if (!address) return;
  const outer = nearestEdge(rec.whole!, address.x, address.z);
  if (!outer) return;
  const part = nearestEdge(rec.p, outer.x, outer.z, rec.id);
  if (part && part.distance < 0.02) return { ...part, address };
}

export function roofWingHouseNumber(rec: Outline, building: number): HouseNumberRec | undefined {
  const entry = entrance(rec);
  return entry && { building, edge: entry.edge, u: entry.u / entry.len, y: 2.15, red: entry.address.red, blue: entry.address.blue };
}

/** Oba díly mají obytná okna, ale domovní portál jen fasáda s adresou. */
export function roofWingFronts(rec: Outline, runs: ReturnType<typeof wallRuns>): ReturnType<typeof shopFrontsForRing> | undefined {
  if (!rec.whole || !byId.has(rec.id)) return;
  const { p } = rec, n = p.length / 2, entry = entrance(rec), walls = new Map<number, number>();
  const first = (edge: number) => {
    while (runs.start[edge] > 0) edge = (edge + n - 1) % n;
    return edge;
  };
  const doorRun = entry && first(entry.edge);
  for (let edge = 0; edge < n; edge++) {
    const a = edge * 2, b = (a + 2) % p.length;
    if (splitWingEdge(rec.id, p[a], p[a + 1], p[b], p[b + 1])) continue;
    const len = snapFacade(runs.len[edge]);
    if (len < MIN_PORTAL_WALL) continue;
    const count = Math.min(SHOP_MAX_BAYS, bayCount(len));
    const door = entry && first(edge) === doorRun
      ? Math.min(count - 1, Math.floor((runs.start[entry.edge] + entry.u) / len * count)) : -1;
    const cells = Array.from({ length: count }, (_, axis) => ({ kind: axis === door ? SHOP_HOME : SHOP_WINDOW } as const));
    walls.set(edge, packShopFront(len, cells, false, true));
  }
  return { walls, backs: new Map() };
}
