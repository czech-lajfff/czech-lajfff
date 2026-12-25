// Kde kolečka prkna nejedou: tráva, hlína, štěrk, písek a sníh mimo cesty. Stejné plochy a pořadí jako kresba země (groundPaint.ts). Testy tests/unit/softGround.test.ts.
import type { AreaRec, RoadRec } from '../data/types';
import { SIDEWALK_MIN_W, SIDEWALK_W } from '../roads/walkGauge';
import { pointInRing } from '../core/util';
import { groundSurfaceStyle } from './groundSurface';
import skateparks from '../data/skateparks.json';

const SOFT = new Set(['park', 'grass', 'forest', 'cemetery', 'orchard', 'scrub', 'vineyard', 'allotments', 'flowerbed', 'construction', 'brownfield', 'railway',
  'parking_gravel', 'pitch', 'pitch_turf', 'pitch_clay', 'pitch_sand', 'playground']);
/** zpevněné plochy, které se kreslí přes zeleň pod nimi */
const HARD_OVER = new Set(['parking', 'pitch_hard', 'pitch_rubber']);
/** hřiště jen pro prkna: bez údaje o povrchu je mapa vede jako obecné `pitch`, ale jezdí se na nich; u víceúčelových platí kresba země */
const SKATE = new Set(skateparks.sites.filter((s) => s.leisure === 'pitch' && s.sports.length === 1 && s.sports[0] === 'skateboard' && s.osm.startsWith('way/')).map((s) => Number(s.osm.slice(4))));
/** pěší cesty se kreslí jen ve své šířce, ostatní silnice mají i chodník */
const WALKS = new Set(['footway', 'path', 'track', 'bridleway', 'cycleway', 'steps', 'pedestrian', 'crossing', 'corridor', 'platform']);
const DIRT = new Set(['path', 'track', 'bridleway']);
/** pruh pro parkování mezi vozovkou a chodníkem (m) */
const PARKING = 2.2;
/** od tohoto pokrytí je sníh mimo cesty překážka */
const SNOW = 0.3;

export interface GroundTile { data: { areas: readonly AreaRec[]; roads: readonly RoadRec[] } }

const inside = (a: AreaRec, x: number, z: number): boolean => pointInRing(x, z, a.p) && !a.holes?.some((h) => pointInRing(x, z, h));

/** vzdálenost bodu od osy cesty na druhou */
function off2(p: ArrayLike<number>, x: number, z: number): number {
  let best = Infinity;
  for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az, l2 = dx * dx + dz * dz;
    const u = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    best = Math.min(best, (x - ax - dx * u) ** 2 + (z - az - dz * u) ** 2);
  }
  return best;
}

/** `unpaved` = nejbližší cesta má podle OSM nezpevněný povrch; null = neví se a rozhodne druh cesty */
export function softGround(tiles: Iterable<GroundTile>, x: number, z: number, snowCover: number, unpaved: (x: number, z: number) => boolean | null): boolean {
  let walk = null as RoadRec | null, soft = false, hard = false;
  for (const { data } of tiles) {
    for (const r of data.roads) {
      if (r.tunnel && !r.bp) continue;
      const side = WALKS.has(r.t) ? 0 : (SIDEWALK_W[r.t.replace(/_link$/, '')] ?? SIDEWALK_MIN_W) + (r.pkL || r.pkR ? PARKING : 0);
      if (off2(r.p, x, z) > (r.w / 2 + side) ** 2) continue;
      if (side || !DIRT.has(r.t) && r.t !== 'footway' && r.t !== 'cycleway') return false; // ulice, pěší zóna a schody jsou zpevněné vždy
      if (!walk || !DIRT.has(r.t)) walk = r;
    }
    if (!walk) for (const a of data.areas) {
      if (!SOFT.has(a.k) && !HARD_OVER.has(a.k) && a.k !== 'square' && a.k !== 'plaza' || !inside(a, x, z)) continue;
      const style = groundSurfaceStyle(a);
      if (HARD_OVER.has(a.k) || a.k === 'pitch' && SKATE.has(a.id)) hard = true;
      else if (SOFT.has(a.k) || style === 'grass' || style === 'unpaved') soft = true;
    }
  }
  if (walk) return unpaved(x, z) ?? DIRT.has(walk.t);
  return snowCover >= SNOW || soft && !hard;
}
