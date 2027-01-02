// Ocelové zábradlí železničních desek (Nuselské schody, Otakarova): jen na vnějších hranách nad volným prostorem,
// ne mezi souběžnými deskami ani přes výhybky, a vždy mimo průjezdný profil vlaků.
import type { DeckSeg } from './bridgeEdges';

/** nejmenší vzdálenost zábradlí od osy koleje (m); polovina šířky vozu je asi 1,5 m */
export const RAIL_GAUGE_CLEAR = 1.8;
/** o kolik je zábradlí vysunuté za hranu desky (m) */
export const RAIL_RAIL_OUT = .1;
const STEP = .5;

/** vzdálenost bodu od úseku a výška desky v nejbližším místě */
function nearest(s: DeckSeg, x: number, z: number): { d: number; y: number; inside: boolean } {
  const dx = s.bx - s.ax, dz = s.bz - s.az, raw = ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1);
  const t = Math.max(0, Math.min(1, raw));
  return { d: Math.hypot(x - s.ax - dx * t, z - s.az - dz * t), y: s.ha + (s.hb - s.ha) * t, inside: raw >= 0 && raw <= 1 };
}

/** Přiblíží se úsek a–b (ve výškách ya, yb) k ose koleje `o` na méně než `RAIL_GAUGE_CLEAR`? Půdorys přesně po celé délce, výška opatrně po celých rozsazích. */
function fouls(o: DeckSeg, ax: number, az: number, ya: number, bx: number, bz: number, yb: number): boolean {
  if (Math.max(Math.min(ya, yb) - Math.max(o.ha, o.hb), Math.min(o.ha, o.hb) - Math.max(ya, yb)) >= 3) return false;
  const dx = bx - ax, dz = bz - az, ex = o.bx - o.ax, ez = o.bz - o.az, cross = dx * ez - dz * ex;
  if (cross !== 0) {
    const t = ((o.ax - ax) * ez - (o.az - az) * ex) / cross, u = ((o.ax - ax) * dz - (o.az - az) * dx) / cross;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return true;
  }
  // mimo křížení leží nejbližší dvojice bodů vždy v některém ze čtyř konců
  const own = { ax, az, bx, bz, ha: ya, hb: yb } as DeckSeg;
  return Math.min(nearest(o, ax, az).d, nearest(o, bx, bz).d, nearest(own, o.ax, o.az).d, nearest(own, o.bx, o.bz).d) < RAIL_GAUGE_CLEAR;
}

/** Části úseku (t0, t1), kam patří zábradlí; `side` jako u ostatních parapetů: kladná strana je (uz, −ux). */
export function railDeckRuns(seg: DeckSeg, side: 1 | -1, decks: readonly DeckSeg[], ground: (x: number, z: number) => number, drop = 1): [number, number][] {
  const dx = seg.bx - seg.ax, dz = seg.bz - seg.az, len = Math.hypot(dx, dz), out: [number, number][] = [];
  if (len < 1e-6) return out;
  const nx = (dz / len) * side, nz = (-dx / len) * side, off = seg.hw + RAIL_RAIL_OUT;
  const others = decks.filter((o) => o !== seg
    && Math.min(o.ax, o.bx) - 8 < Math.max(seg.ax, seg.bx) && Math.max(o.ax, o.bx) + 8 > Math.min(seg.ax, seg.bx)
    && Math.min(o.az, o.bz) - 8 < Math.max(seg.az, seg.bz) && Math.max(o.az, o.bz) + 8 > Math.min(seg.az, seg.bz));
  const open = (t: number): boolean => {
    const y = seg.ha + (seg.hb - seg.ha) * t, x = seg.ax + dx * t, z = seg.az + dz * t;
    // za hranou musí být volno, ne zem náspu
    if (ground(x + nx * (off + .5), z + nz * (off + .5)) > y - drop) return false;
    for (const o of others) {
      if (o.way === seg.way) continue;
      // souběžná deska do pěti metrů: jedna mostovka, mezi deskami zábradlí není
      for (const far of [.5, 1.5, 2.5, 3.5, 4.5]) {
        const deck = nearest(o, x + nx * (seg.hw + far), z + nz * (seg.hw + far));
        if (deck.inside && deck.d <= o.hw && Math.abs(deck.y - y) < 1) return false;
      }
    }
    return true;
  };
  const n = Math.max(1, Math.ceil(len / STEP));
  const at = (t: number): [number, number, number] => [seg.ax + dx * t + nx * off, seg.az + dz * t + nz * off, seg.ha + (seg.hb - seg.ha) * t];
  const clear = (k: number): boolean => !others.some((o) => fouls(o, ...at(k / n), ...at((k + 1) / n)));
  let start = -1;
  for (let k = 0; k <= n; k++) {
    const free = k < n && open((k + .5) / n) && clear(k);
    if (free && start < 0) start = k;
    if (free || start < 0) continue;
    // metrový zbytek uprostřed úseku by byl osamocený kousek
    if (start === 0 || k === n || ((k - start) / n) * len >= 2) out.push([start / n, k / n]);
    start = -1;
  }
  return out;
}

/** Díly zábradlí, které navazují (i přes lom osy) na řadu dlouhou aspoň tolik, kolik díl žádá. */
export function longRailRuns<T extends DeckSeg>(pieces: readonly T[], min: (piece: T) => number): T[] {
  const chain = pieces.map((_, i) => i), root = (i: number): number => chain[i] === i ? i : chain[i] = root(chain[i]);
  const ends = (s: DeckSeg) => [[s.ax, s.az], [s.bx, s.bz]];
  for (let i = 0; i < pieces.length; i++) for (let j = 0; j < i; j++)
    if (ends(pieces[i]).some(([x, z]) => ends(pieces[j]).some(([u, v]) => Math.hypot(x - u, z - v) < .35))) chain[root(i)] = root(j);
  const length = new Map<number, number>();
  pieces.forEach((s, i) => length.set(root(i), (length.get(root(i)) ?? 0) + Math.hypot(s.bx - s.ax, s.bz - s.az)));
  return pieces.filter((s, i) => length.get(root(i))! >= min(s));
}
