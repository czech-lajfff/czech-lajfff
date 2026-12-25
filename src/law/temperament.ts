import type { BystanderReaction } from './brawlLogic';

/** Jak se zachová napadený člověk. Podíly jsou herní volba, ne statistika. */
export type VictimReaction = 'defend' | 'flee' | 'yield';

/** Stabilní číslo 0–99 z osiva postavy; `salt` odděluje nezávislé vlastnosti. */
function trait(seed: number, salt: number): number {
  let h = (seed ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) % 100;
}

/** Tatáž osoba reaguje vždy stejně; kdo je výbušný (`assertive`), ten se vždy brání. */
export function victimReaction(seed: number, assertive: boolean): VictimReaction {
  if (assertive) return 'defend';
  const n = trait(seed, 7);
  return n < 40 ? 'defend' : n < 80 ? 'flee' : 'yield';
}

export interface Witness { seed: number; kind: 'adult' | 'senior' | 'child'; distance: number; /** ruce plné (Mikulášova berla): telefon nevytáhne */ handsFull?: boolean }

/** Víc než dva lidé zároveň na linku 158 nevolají: ostatní vidí, že už volá někdo jiný. */
export const MAX_CALLERS = 2;

/**
 * Rozdělí reakce svědkům. Děti jen utíkají nebo zůstanou stát; kdo je blízko, spíš couvne; senioři méně natáčejí
 * a častěji volají. Nejbližší dospělý sáhne po telefonu, když to neudělal nikdo jiný.
 */
export function witnessReactions(witnesses: readonly Witness[]): BystanderReaction[] {
  let callers = 0, nearest = -1;
  const out = witnesses.map((w, i): BystanderReaction => {
    if (w.kind === 'child') return trait(w.seed, 11) < 75 ? 'flee' : 'watch';
    if (!w.handsFull && (nearest < 0 || w.distance < witnesses[nearest].distance)) nearest = i;
    const n = trait(w.seed, 11), flee = w.distance < 5 ? 45 : 25;
    if (n < flee) return 'flee';
    if (w.handsFull) return 'watch';
    const call = flee + (w.kind === 'senior' ? 30 : 20), film = call + (w.kind === 'senior' ? 8 : 27);
    if (n < call && callers < MAX_CALLERS) { callers++; return 'call'; }
    return n >= call && n < film ? 'film' : 'watch';
  });
  if (nearest >= 0 && !out.some(r => r === 'call' || r === 'film')) out[nearest] = trait(witnesses[nearest].seed, 13) < 50 ? 'call' : 'film';
  return out;
}
