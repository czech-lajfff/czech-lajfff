import type { DeckSeg } from './Bridges';
import { deckFrame } from './bridgeEdges';
import type { Seg } from './Collision';

/**
 * Na vnější straně lomu desky se zábrany dvou sousedních dílů téže cesty nepotkají a v nakreslené zídce
 * zůstane průhledný klín (Vysočanská u 5320, −2856). Kolize ho uzavře hned, kresbu opraví samostatná změna.
 * Jediná výjimka z pravidla „kolize jen u nakresleného“, nejvýš na šířku mezery.
 */
const MIN_GAP = .15, MAX_GAP = 1.2, DROP = 1;

/** Nakreslený kus zábrany, který dosahuje aspoň k jednomu vrcholu osy své cesty. */
export interface KinkPiece { way: number; side: 1 | -1; span: DeckSeg; offset: number; atStart: boolean; atEnd: boolean }

export function kinkGuards(pieces: readonly KinkPiece[], guards: readonly Seg[],
  support: (x: number, z: number, maxY: number) => number): Seg[] {
  const key = (x: number, z: number) => `${Math.round(x / 2)},${Math.round(z / 2)}`;
  const cells = new Map<string, Seg[]>();
  for (const g of guards) for (const k of new Set([key(g.ax, g.az), key(g.bx, g.bz)])) (cells.get(k) ?? cells.set(k, []).get(k)!).push(g);
  // mezera se zavírá jen tam, kde u obou konců už kolize stojí
  const guarded = (x: number, z: number, y: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (cells.get(key(x + i * 2, z + j * 2))?.some((g) =>
      (Math.hypot(g.ax - x, g.az - z) < .2 && Math.abs(g.base - y) < .6) || (Math.hypot(g.bx - x, g.bz - z) < .2 && Math.abs((g.endBase ?? g.base) - y) < .6))) return true;
    return false;
  };
  const end = (p: KinkPiece, at: 'a' | 'b') => {
    const s = p.span, { ux, uz } = deckFrame(s.ax, s.az, s.bx, s.bz);
    return { x: (at === 'a' ? s.ax : s.bx) + uz * p.offset, z: (at === 'a' ? s.az : s.bz) - ux * p.offset, y: at === 'a' ? s.ha : s.hb };
  };
  const vertex = (p: KinkPiece, x: number, z: number) => `${p.way}:${p.side}:${x.toFixed(2)},${z.toFixed(2)}`;
  const next = new Map<string, KinkPiece>();
  for (const p of pieces) if (p.atStart) next.set(vertex(p, p.span.ax, p.span.az), p);
  const out: Seg[] = [];
  for (const p of pieces) {
    const q = p.atEnd ? next.get(vertex(p, p.span.bx, p.span.bz)) : undefined;
    if (!q) continue;
    const a = end(p, 'b'), b = end(q, 'a'), dx = b.x - a.x, dz = b.z - a.z, gap = Math.hypot(dx, dz);
    if (gap < MIN_GAP || gap > MAX_GAP || Math.abs(a.y - b.y) > .6) continue;
    // na vnitřní straně lomu se díly překrývají, klín je jen tam, kde druhý začíná až za koncem prvního
    const { ux, uz } = deckFrame(p.span.ax, p.span.az, p.span.bx, p.span.bz);
    if (dx * ux + dz * uz <= 0) continue;
    if (!guarded(a.x, a.z, a.y) || !guarded(b.x, b.z, b.y)) continue;
    // ven ze desky: stejná strana, na které stojí díly
    let nx = -dz / gap, nz = dx / gap;
    const off = Math.sign(p.offset) || p.side;
    if (nx * uz * off - nz * ux * off < 0) { nx = -nx; nz = -nz; }
    const y = (a.y + b.y) / 2, mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    if (y - support(mx + nx * .8, mz + nz * .8, y + .6) <= DROP) continue;
    out.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, base: a.y, endBase: b.y, top: a.y + 1, topB: b.y + 1, deckGuard: true, id: -1 });
  }
  return out;
}
