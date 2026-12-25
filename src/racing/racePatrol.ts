// Odkud při razii na srazu vyjede policejní vůz (#1144): z ulice nedaleko, pokud možno mimo záběr, ať je tu dřív, než
// se všichni rozutečou. Čistá logika nad silničním grafem, jedno místo za krok.
import { WAY } from '../data/roadCodec.mjs';
import type { RoadGraph } from '../roads/RoadGraph';

export interface PatrolStart { x: number; z: number; /** délka cesty ke srazu (m) */ length: number; score: number }

const RINGS = [90, 130, 170], SIDES = 12, SNAP = 60;
/** kratší příjezd by vypadal, že vůz vyrostl vedle srazu; delší než `far` už nikoho nezastihne (m) */
const NEAR = 110, FAR = 700;
/** hledání trasy nesmí projít celé město, když ze slepého místa cesta nevede */
const EXPAND = 1500;
/** kolik nejlepších míst se smí zkusit: vyslání vozu může být při uzavírce drahé */
const TRIES = 4;

/** Nejlepší místa od nejvhodnějšího; dokud hledá, dává null. `seen` = místo je hráči na očích. */
export function* patrolStarts(g: RoadGraph, site: { x: number; z: number }, seed: number, seen: (x: number, z: number) => boolean): Generator<null, PatrolStart[], void> {
  const drivable = (e: number) => (g.d.ways.flags[g.wayOf(e)] & WAY.AI) !== 0, out: PatrolStart[] = [];
  // sraz může stát jen u vjezdu, kam běžný provoz nejezdí
  const to = g.nearest(site.x, site.z, 'car', SNAP, drivable) ?? g.nearest(site.x, site.z, 'car', SNAP);
  if (!to) return out;
  for (const r of RINGS) for (let k = 0; k < SIDES; k++) {
    const a = ((k + (seed % SIDES)) * 2 * Math.PI) / SIDES, x = site.x + Math.sin(a) * r, z = site.z + Math.cos(a) * r;
    const at = g.nearest(x, z, 'car', SNAP, (e) => drivable(e) && g.d.edges.len[e] >= 12), way = at && g.route(at, to, 'car', EXPAND);
    if (at && way && way.length <= FAR) out.push({ x: at.x, z: at.z, length: way.length, score: way.length + (way.length < NEAR ? 400 : 0) + (seen(at.x, at.z) ? 200 : 0) });
    yield null;
  }
  return out.sort((p, q) => p.score - q.score).slice(0, TRIES);
}
