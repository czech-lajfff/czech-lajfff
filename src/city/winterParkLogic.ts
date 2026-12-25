// Zimní život čte jen stávající dlaždice a historii počasí; žádné nové podklady ani náhodná čísla za snímek.
import { clamp, hash01, pointInRing } from '../core/util';
import type { AreaKind, AreaRec, TileData } from '../data/types';

export const WINTER_COVER = 0.16;
export const SNOW_HISTORY_H = 72;
export interface SnowHour { hours: number; snow: number; temp: number; rain: number; cover?: number }

/** Stáří nepřerušené pokrývky a obleva od jejího vzniku. Pokrývka právě teď je vždy směrodatná. */
export function snowSeason(cover: number, history: readonly SnowHour[]) {
  let pack = 0, age = 0, thaw = 0;
  // První měření může zachytit už ležící sníh. Nepřičítáme mu ale žádné nepozorované hodiny.
  let measuredSnow = (history[0]?.cover ?? 0) >= WINTER_COVER;
  for (const h of history) {
    const melt = Math.max(0, h.temp - 0.5) * (1 - h.snow) + 2.5 * h.rain;
    if (h.cover === undefined) {
      pack = clamp(pack + h.hours * (h.snow * (h.temp < 1.5 ? 0.35 : 0.05) - 0.12 * melt), 0, 1);
    } else {
      pack = h.cover;
      if (h.snow > 0 && h.temp < 1.5) measuredSnow = true;
    }
    if (pack < (age > 0 ? 0.045 : WINTER_COVER) || (h.cover !== undefined && !measuredSnow)) {
      age = 0; thaw = 0;
      if (pack < 0.045) measuredSnow = h.snow > 0 && h.temp < 1.5;
    } else { age += h.hours; thaw += melt * h.hours; }
  }
  return { cover, age, thaw };
}

/** První stavby následující den, pak přibývají. Čtyři stupně tání omezují přestavby dávky. */
export function snowmanTier(s: ReturnType<typeof snowSeason>, seed: number, day: number, hour: number): number {
  const beforeMidnight = s.age - hour;
  if (s.cover < 0.07 || beforeMidnight <= 0) return 0;
  const sinceDay = Math.floor(beforeMidnight / 24);
  const chance = Math.min(0.52, 0.34 + 0.10 * sinceDay);
  if (hash01(seed ^ 0x9b16) >= chance) return 0;
  // Nejmladší sněhuláci vznikají v různou denní dobu, vzniklé kusy v noci zůstanou.
  if (sinceDay === 0 && hour < 8 + 4 * hash01(seed ^ day)) return 0;
  const integrity = Math.min(s.cover / 0.28, 1 - s.thaw / (9 + 12 * hash01(seed ^ 0x5ba3)));
  return clamp(Math.ceil(4 * integrity), 0, 4);
}

export function snowballDensity(cover: number, temp: number, hour: number, weekend: boolean, daylight: boolean, isPark: boolean): number {
  if (cover < WINTER_COVER || !daylight) return 0;
  const mild = clamp((temp + 13) / 9, 0, 1) * clamp((5 - temp) / 4, 0, 1);
  const afternoon = hour >= 12 && hour < 16 ? 1 : 0.50;
  return 0.54 * mild * afternoon * (weekend ? 1 : 0.68) * (isPark ? 1 : 0.22);
}

const MONUMENTS = new Set(['historic', 'artwork', 'attraction']);
const NOT_LAWN = new Set<AreaKind>(['water', 'flowerbed', 'playground', 'forest', 'scrub', 'square', 'plaza', 'railway',
  'construction', 'cemetery', 'industrial', 'brownfield', 'vineyard', 'orchard', 'allotments', 'parking', 'parking_gravel', 'pitch_turf', 'pitch_clay', 'pitch_rubber', 'pitch_hard', 'pitch_sand']);

function inArea(x: number, z: number, a: Pick<AreaRec, 'p' | 'holes'>): boolean {
  return pointInRing(x, z, a.p) && !a.holes?.some((h) => pointInRing(x, z, h));
}

function nearLine(x: number, z: number, p: ArrayLike<number>, r: number, closed = false): boolean {
  for (let b = closed ? 0 : 2, a = b === 0 ? p.length - 2 : 0; b < p.length; a = b, b += 2) {
    const ax = p[a], az = p[a + 1], bx = p[b], bz = p[b + 1];
    if (x + r < Math.min(ax, bx) || x - r > Math.max(ax, bx) || z + r < Math.min(az, bz) || z - r > Math.max(az, bz)) continue;
    const dx = bx - ax, dz = bz - az, d2 = dx * dx + dz * dz;
    const f = d2 ? clamp(((x - ax) * dx + (z - az) * dz) / d2, 0, 1) : 0;
    if ((x - ax - f * dx) ** 2 + (z - az - f * dz) ** 2 < r * r) return true;
  }
  return false;
}

type Layout = Pick<TileData, 'areas' | 'roads' | 'rails' | 'buildings' | 'trees' | 'hedges' | 'furn' | 'pois'>;
/** Zelená plocha včetně bezpečného odstupu od cest, obrub, překážek a děr v ploše. */
export function winterLawn(x: number, z: number, r: number, home: Layout, nearby: readonly Layout[]): 'park' | 'grass' | null {
  let green: 'park' | 'grass' | null = null;
  for (const a of home.areas) {
    if ((a.k !== 'park' && a.k !== 'grass') || a.wooded || !inArea(x, z, a) ||
      nearLine(x, z, a.p, r, true) || a.holes?.some((h) => nearLine(x, z, h, r, true))) continue;
    if (a.k === 'park') { green = 'park'; break; }
    green = 'grass';
  }
  if (!green) return null;
  for (const tile of nearby) {
    for (const a of tile.areas) if ((a.wooded || NOT_LAWN.has(a.k)) && (inArea(x, z, a) || nearLine(x, z, a.p, r, true))) return null;
    for (const p of tile.pois) if (MONUMENTS.has(p.k) && (x - p.x) ** 2 + (z - p.z) ** 2 < (r + 4) ** 2) return null;
    for (const a of tile.buildings) {
      if (inArea(x, z, a) || nearLine(x, z, a.p, r, true) || a.holes?.some((h) => nearLine(x, z, h, r, true))) return null;
    }
    // Rezerva na chodník, pás stání a rozšíření u křižovatky; platí i pro úzké pěšiny v parku.
    for (const road of tile.roads) if (!road.tunnel && !road.bridge &&
      nearLine(x, z, road.p, r + road.w * 0.5 + 2.8 + (road.pkL || road.pkR ? 2 : 0) + (road.pkT ? 1 : 0))) return null;
    for (const rail of tile.rails) if (!rail.tunnel && !rail.bridge && nearLine(x, z, rail.p, r + 3)) return null;
    for (let i = 0; i < tile.trees.length; i += 2) {
      if ((x - tile.trees[i]) ** 2 + (z - tile.trees[i + 1]) ** 2 < (r + 0.6) ** 2) return null;
    }
    for (let i = 0; i < tile.hedges.length; i += 6) {
      if (nearLine(x, z, tile.hedges.subarray(i, i + 4), r + 0.7)) return null;
    }
    for (let i = 0; i < (tile.furn?.length ?? 0); i += 4) {
      if ((x - tile.furn![i]) ** 2 + (z - tile.furn![i + 1]) ** 2 < (r + 1.3) ** 2) return null;
    }
  }
  return green;
}

/** Pravidelná síť omezuje hustotu, posunutí uvnitř buňky skryje mřížku. */
export function winterCandidate(i: number, j: number, step: number, attempt: number) {
  const seed = Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(step, 83492791);
  const n = seed ^ Math.imul(attempt + 1, 0x9e3779b1);
  return { seed, x: (i + 0.15 + 0.7 * hash01(n)) * step, z: (j + 0.15 + 0.7 * hash01(n ^ 0x854a)) * step };
}
