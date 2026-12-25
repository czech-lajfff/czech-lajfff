// Chodník podél ulice jako výška nad terénem (bez three.js: sdílí ho worker při umístění kontejnerů a jejich podesta).
import type { RoadRec } from '../data/types';
import { carriageLift, SIDEWALK_LIFT } from '../roads/surfaceLevels';
import { SIDEWALK_MIN_W, SIDEWALK_W } from '../roads/walkGauge';
import { isBuildingPassage } from '../world/passageRoad';
import { SIDEWALK_ROADS } from './pedLogic';

/** zasahuje obálka čáry do čtverce ±r kolem bodu? */
export function near(p: ArrayLike<number>, x: number, z: number, r: number): boolean {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
  return x0 < x + r && x1 > x - r && z0 < z + r && z1 > z - r;
}

/** silnice, které mohou mít chodník pod kontejnery na (x, z) */
export const roadsNear = (roads: readonly RoadRec[], x: number, z: number, reach = 3): RoadRec[] => roads.filter((r) => SIDEWALK_ROADS.has(r.t) && !r.bridge && !r.tunnel && !isBuildingPassage(r) && near(r.p, x, z, r.w / 2 + 3 + reach));

/** o kolik je chodník podél vozovky nad terénem (m), mimo něj 0; bez ohledu na to, zda ho ulice na té straně opravdu má */
export function walkLift(roads: readonly RoadRec[], x: number, z: number): number {
  let lift = 0;
  for (const r of roads) {
    if (!SIDEWALK_ROADS.has(r.t) || r.bridge || r.tunnel) continue;
    const p = r.p, hw = r.w / 2, end = hw + (SIDEWALK_W[r.t.replace('_link', '')] ?? SIDEWALK_MIN_W);
    let d = Infinity;
    for (let i = 2; i < p.length; i += 2) {
      const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
    if (d < hw) return 0; // na vozovce (křižovatka)
    if (d < end) lift = Math.max(lift, carriageLift(r.t) + SIDEWALK_LIFT);
  }
  return lift;
}
