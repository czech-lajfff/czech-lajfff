import type { DeckSeg } from './Bridges';
import { deckFrame } from './bridgeEdges';
import type { Seg } from './Collision';
import openings from './walkRailOpenings.json';

/** Střed dílu [x, z, výška paty], který zůstává průchozí, protože by přehradil cestu (tools/build-walk-rail-openings.ts). */
export type WalkOpening = readonly number[];

/** Vykreslený díl zábradlí lávky, pěší rampy nebo schodů: čára je `offset` stranou od `span`, `side` míří ven z desky. */
export interface WalkRail { span: DeckSeg; offset: number; side: 1 | -1; drop?: number }

/** Pád, od kterého zábradlí musí zastavit (u menšího srázu se dá sejít). */
export const WALK_RAIL_DROP = 1;

// Kolize plných parapetů (solidParapets.ts) začíná až od srázu 2 m, takže lávky s nižším srázem
// šly projít do strany. Tady stojí zábrana jen tam, kde je zábradlí nakreslené a za ním není
// o co se opřít: sousední deska, podesta nebo rameno schodů chůzi neuzavřou.
export function walkRailGuards(rails: readonly WalkRail[], support: (x: number, z: number, maxY: number) => number,
  open: readonly WalkOpening[] = openings): Seg[] {
  const out: Seg[] = [];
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
  for (const { span: s, offset, side, drop = WALK_RAIL_DROP } of rails) {
    const { ux, uz, length } = deckFrame(s.ax, s.az, s.bx, s.bz);
    if (length < 0.001) continue;
    const beyond = offset + side * 0.8;
    const n = Math.max(1, Math.ceil(length / 0.5));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, y = lerp(s.ha, s.hb, t);
      const x = lerp(s.ax, s.bx, t) + uz * beyond, z = lerp(s.az, s.bz, t) - ux * beyond;
      if (y - support(x, z, y + 0.6) <= drop) continue;
      const a = k / n, b = (k + 1) / n, ha = lerp(s.ha, s.hb, a), hb = lerp(s.ha, s.hb, b);
      if (opened(lerp(s.ax, s.bx, t) + uz * offset, lerp(s.az, s.bz, t) - ux * offset, y)) continue;
      out.push({
        ax: lerp(s.ax, s.bx, a) + uz * offset, az: lerp(s.az, s.bz, a) - ux * offset,
        bx: lerp(s.ax, s.bx, b) + uz * offset, bz: lerp(s.az, s.bz, b) - ux * offset,
        // noGrip: zábradlí stojí na desce, kdo je víc než metr pod patou (podchod, podjezd), o něj nezavadí.
        base: ha, endBase: hb, top: ha + 1, topB: hb + 1, deckGuard: true, noGrip: true, id: -1,
      });
    }
  }
  return out;
}
