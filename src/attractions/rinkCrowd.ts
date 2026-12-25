// Kudy se na kluzišti jezdí a kde stojí diváci: čistá logika v souřadnicích plochy (u napříč, v podél, střed 0, 0).
// Každá dráha je ovál rovnoběžný s mantinelem a všichni v ní jedou stejně rychle proti směru hodin, takže se
// bruslaři nikdy nesrazí. U mantinelu jezdí pomalu začátečníci a děti s hrazdičkou, uvnitř zkušenější.
import type { BodyKind } from '../people/archetypes';

export interface RinkLane { /** poloměr oblouku a současně odstup od podélné osy (m) */ r: number; /** m/s */ speed: number }
export interface SkaterSlot { /** odstup od osy dráhy doleva, tedy od mantinelu (m) */ inner: number; /** drží se za ruku s předchozím bruslařem */ pair?: boolean; lane: number; /** výchozí místo na dráze 0–1 */ at: number; kind: BodyKind; /** dítě s hrazdičkou */ frame: boolean }
export interface SpectatorSpot { u: number; v: number; /** natočení v souřadnicích plochy */ heading: number; /** pořadí dvojice a místo v ní */ pair: number; second: boolean; kind: BodyKind }

/** odstup osy krajní dráhy od mantinelu: rameno a kus místa na pády */
const EDGE = 0.85;
/** poloměr nejkratší dráhy */
const INNER = 2;
const SPEEDS = [0.65, 1.6, 2.2, 2.8, 3.2, 3.4];
/** šířka vlnky, kterou bruslař kolem své dráhy opisuje */
export const LANE_SWAY = 0.12;

export function rinkLanes(w: number): RinkLane[] {
  const n = w > 8 ? 6 : 4, r0 = w - EDGE;
  // v těsném oblouku se jezdí pomaleji (dostředivé zrychlení nejvýš 1,6 m/s²)
  return Array.from({ length: n }, (_, i) => { const r = r0 - i * (r0 - INNER) / (n - 1); return { r, speed: Math.min(SPEEDS[i], Math.sqrt(1.6 * r)) }; });
}

const straight = (w: number, l: number): number => 2 * Math.max(0, l - w);
export const laneLength = (w: number, l: number, r: number): number => 2 * straight(w, l) + 2 * Math.PI * r;

/** místo a směr po ujetí `s` metrů */
export function lanePoint(w: number, l: number, r: number, s: number): { u: number; v: number; heading: number } {
  const d = straight(w, l), a = d / 2, arc = Math.PI * r, P = 2 * (d + arc);
  let q = ((s % P) + P) % P;
  if (q < d) return { u: r, v: a - q, heading: Math.PI };
  if ((q -= d) < arc) { const t = q / r; return { u: r * Math.cos(t), v: -a - r * Math.sin(t), heading: Math.atan2(-Math.sin(t), -Math.cos(t)) }; }
  if ((q -= arc) < d) return { u: -r, v: -a + q, heading: 0 };
  const t = (q - d) / r;
  return { u: -r * Math.cos(t), v: a + r * Math.sin(t), heading: Math.atan2(Math.sin(t), Math.cos(t)) };
}

const ORDER4 = [0, 1, 2, 0, 1, 3, 2], ORDER6 = [0, 1, 2, 3, 0, 4, 1, 2, 5, 3];
const KINDS: readonly BodyKind[] = ['adult', 'child', 'adult', 'adult', 'child', 'senior', 'adult'];
/** nejvýš tolik hrazdiček na jedné ploše */
export const MAX_FRAMES = 4;
/** dvojic za ruce na jedné ploše a odstup druhého z dvojice */
export const MAX_PAIRS = 3;
export const PAIR_GAP = 0.62;
/** začátečník bez hrazdičky jede na dosah mantinelu */
const NEAR_WALL = -0.28;

/**
 * Prvních `n` bruslařů; `kids` = děti ještě nejsou doma (večer jezdí jen dospělí). V nejkratší dráze jezdí dvojice za
 * ruce: vnitřní soused tam nikomu nepřekáží.
 */
export function skaterSlots(w: number, n: number, kids: boolean): SkaterSlot[] {
  const lanes = rinkLanes(w).length, order = lanes === 6 ? ORDER6 : ORDER4, used = order.map(() => 0), out: SkaterSlot[] = [];
  for (let i = 0; out.length < n; i++) {
    const lane = order[i % order.length], j = used[lane]++, frame = kids && lane === 0 && j % 2 === 0 && j / 2 < MAX_FRAMES;
    // zlatý řez rozprostře libovolný počet lidí po dráze bez shluků
    const at = (j * 0.618034 + lane * 0.37) % 1, couple = lane === lanes - 1 && j < MAX_PAIRS;
    const kind: BodyKind = frame ? 'child' : !kids || couple ? 'adult' : lane === 0 ? (j % 4 === 1 ? 'adult' : 'senior') : lane > 3 ? 'adult' : KINDS[i % KINDS.length];
    out.push({ lane, at, kind, frame, inner: lane === 0 && !frame ? NEAR_WALL : 0 });
    if (couple) out.push({ lane, at, kind, frame, inner: PAIR_GAP, pair: true });
  }
  return out.slice(0, n);
}

/** náklon do zatáčky v místě `s` dráhy při rychlosti `speed` (rad), plynulý na začátku i konci oblouku */
export function laneBank(w: number, l: number, r: number, s: number, speed: number): number {
  const span = 1.4, a = lanePoint(w, l, r, s - span).heading, b = lanePoint(w, l, r, s + span).heading;
  return Math.atan(speed * speed * Math.atan2(Math.sin(b - a), Math.cos(b - a)) / (2 * span) / 9.81);
}

/** odstup diváka od osy mantinelu */
const STAND = 0.5;
/** dvojice u mantinelu; strana s nájezdem a pokladnou zůstává kolem brány volná */
export function spectatorSpots(w: number, l: number): SpectatorSpot[] {
  const out: SpectatorSpot[] = [];
  const pair = (u: number, v: number, face: number, alongV: boolean) => {
    const k = out.length / 2;
    for (const side of [-1, 1]) {
      const d = side * (0.33 + (k % 3) * 0.05);
      // čelem k ledu a trochu k sobě
      const turn = side * (k % 3 === 0 ? 0.55 : 0.2) * (alongV ? Math.sign(u) : -Math.sign(v));
      out.push({ u: u + (alongV ? 0 : d), v: v + (alongV ? d : 0), heading: face + turn, pair: k, second: side > 0, kind: k % 3 === 1 && side > 0 ? 'child' : k % 4 === 2 ? 'senior' : 'adult' });
    }
  };
  const e = w + STAND, f = l + STAND;
  pair(e, -l * 0.35, -Math.PI / 2, true);
  pair(-e, -l * 0.55, Math.PI / 2, true);
  pair(w * 0.3, f, Math.PI, false);
  pair(e, l * 0.4, -Math.PI / 2, true);
  pair(-w * 0.35, -f, 0, false);
  pair(-e, l * 0.75, Math.PI / 2, true);
  pair(e, l * 0.05, -Math.PI / 2, true);
  pair(-e, -l * 0.28, Math.PI / 2, true);
  pair(w * 0.5, -f, 0, false);
  pair(e, -l * 0.75, -Math.PI / 2, true);
  return out;
}
