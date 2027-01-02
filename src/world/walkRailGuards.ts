import type { DeckSeg } from './Bridges';
import { deckFrame } from './bridgeEdges';
import type { Seg } from './Collision';
import extras from './walkRailExtra.json';
import { walkRailParts, walkRailSegments } from './walkRailData';
import openings from './walkRailOpenings.json';

/** Střed dílu [x, z, výška paty], který zůstává průchozí, protože by přehradil cestu (tools/build-walk-rail-openings.ts). */
export type WalkOpening = readonly number[];

/** Vykreslený díl zábradlí lávky, pěší rampy nebo schodů: čára je `offset` stranou od `span`, `side` míří ven z desky. */
export interface WalkRail { span: DeckSeg; offset: number; side: 1 | -1 }

/** Pád, od kterého zábradlí musí zastavit (u menšího srázu se dá sejít). */
export const WALK_RAIL_DROP = 1;

/** Nejdelší úsek po sloučení sousedních dílů: delší by zbytečně plnil mřížku kolizí i kusy fyziky. */
export const WALK_RAIL_RUN = 8;

// Kolize plných parapetů (solidParapets.ts) začíná až od srázu 2 m, takže lávky s nižším srázem
// šly projít do strany. Tady stojí zábrana jen tam, kde je zábradlí nakreslené a za ním není
// o co se opřít: sousední deska, podesta nebo rameno schodů chůzi neuzavřou.
/** Které půlmetrové díly stojí, po zábradlích jako dvojice [od, do]; sousední díly tvoří jeden úsek. */
export function walkRailRuns(rails: readonly WalkRail[], support: (x: number, z: number, maxY: number) => number,
  open: readonly WalkOpening[] = openings, longest = WALK_RAIL_RUN): number[][] {
  const cells = new Map<string, WalkOpening[]>();
  for (const o of open) {
    const key = `${Math.floor(o[0])},${Math.floor(o[1])}`;
    (cells.get(key) ?? cells.set(key, []).get(key)!).push(o);
  }
  const opened = (x: number, z: number, y: number) => {
    for (let i = Math.floor(x - .15); i <= Math.floor(x + .15); i++)
      for (let j = Math.floor(z - .15); j <= Math.floor(z + .15); j++)
        if (cells.get(`${i},${j}`)?.some(([ox, oz, oy]) => Math.abs(ox - x) < .15 && Math.abs(oz - z) < .15 && Math.abs(oy - y) < .5)) return true;
    return false;
  };
  const lerp = (p: number, q: number, t: number) => p + (q - p) * t;
  return rails.map(({ span: s, offset, side }) => {
    const runs: number[] = [];
    const { ux, uz, length } = deckFrame(s.ax, s.az, s.bx, s.bz);
    if (length < 0.001) return runs;
    const beyond = offset + side * 0.8;
    const n = walkRailParts(length);
    const stands = (t: number) => {
      const y = lerp(s.ha, s.hb, t);
      const x = lerp(s.ax, s.bx, t) + uz * beyond, z = lerp(s.az, s.bz, t) - ux * beyond;
      return y - support(x, z, y + 0.6) > WALK_RAIL_DROP
        && !opened(lerp(s.ax, s.bx, t) + uz * offset, lerp(s.az, s.bz, t) - ux * offset, y);
    };
    let from = -1;
    for (let k = 0; k <= n; k++) {
      const keep = k < n && stands((k + 0.5) / n);
      if (from >= 0 && (!keep || (k + 1 - from) * length / n > longest)) { runs.push(from, k); from = -1; }
      if (keep && from < 0) from = k;
    }
    return runs;
  });
}

export function walkRailGuards(rails: readonly WalkRail[], support: (x: number, z: number, maxY: number) => number,
  open: readonly WalkOpening[] = openings, extra: readonly (readonly number[])[] = extras, longest = WALK_RAIL_RUN): Seg[] {
  return walkRailSegments(rails, walkRailRuns(rails, support, open, longest), extra);
}
