import type { Seg } from './Collision';
import type { SolidParapetSpan } from './Bridges';
import { deckFrame, subSeg } from './bridgeEdges';
import stored from '../data/solidParapets.json';

// Pevné zábrany mostních parapetů: které kusy mají za lícem sráz, je spočítané předem
// (`npm run data:parapets`). V souboru je jen most, strana a úsek; výšky se berou z desky.

/** Kus parapetu: pořadí prvního a za posledním vzorkem a které konce se zkracují o poloměr postavy. */
export type SolidParapetPiece = readonly [from: number, to: number, trimStart: 0 | 1, trimEnd: 0 | 1];

/** Rozteč vzorků, po kterých pravidlo rozhoduje. */
export const parapetSamples = (length: number) => Math.ceil(length / 0.75);

/** Most a strana: půdorys osy desky a odsazení parapetu v centimetrech (jen z OSM, bez výšek). */
export function parapetKey({ span: s, offset }: SolidParapetSpan): string {
  return [s.ax, s.az, s.bx, s.bz, offset].map(v => Math.round(v * 100)).join(',');
}

export function solidParapetGuard({ span: s, offset, height }: SolidParapetSpan, [from, to, trimStart, trimEnd]: SolidParapetPiece): Seg | null {
  const { ux, uz, length } = deckFrame(s.ax, s.az, s.bx, s.bz);
  const samples = parapetSamples(length), radius = 0.35 / length;
  const lo = from / samples + (trimStart ? radius : 0), hi = to / samples - (trimEnd ? radius : 0);
  if (hi <= lo) return null;
  const piece = subSeg(s, lo, hi);
  return {
    ax: piece.ax + uz * offset, az: piece.az - ux * offset,
    bx: piece.bx + uz * offset, bz: piece.bz - ux * offset,
    base: piece.ha, endBase: piece.hb, top: piece.ha + height, topB: piece.hb + height,
    id: -1, deckGuard: true, noGrip: true,
  };
}

/** Úsečky ze souboru v pořadí, v jakém se parapety kreslí. */
export function solidParapetGuards(spans: readonly SolidParapetSpan[]): Seg[] {
  const pieces = new Map(Object.entries(stored.spans as unknown as Record<string, SolidParapetPiece[]>));
  const out: Seg[] = [];
  for (const span of spans) {
    for (const piece of pieces.get(parapetKey(span)) ?? []) {
      const guard = solidParapetGuard(span, piece);
      if (guard) out.push(guard);
    }
  }
  return out;
}
