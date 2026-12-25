/** Pravidla tréninkového sparingu bez fyzických zranění; čas je v sekundách. */
export const BOXING_PUNCH_SECONDS = .26;
export const SPAR = { rounds: 3, roundSeconds: 180, restSeconds: 60, cueSeconds: 3.2, openSeconds: 2.2 } as const;

export type BoxingMove = 'jab' | 'cross' | 'hook' | 'uppercut' | 'guard' | 'slip' | 'footwork';
export type HitZone = 'head' | 'body';
export type BoutPhase = 'round' | 'rest' | 'done';

/** Osm os úderů lapové kombinace, kterou trenér volá po jednotlivých krocích. */
export const PAD_DRILL: readonly BoxingMove[] = ['jab','cross','jab','hook','cross','jab','uppercut','cross'];
export const padMove = (index: number): BoxingMove => PAD_DRILL[((index % PAD_DRILL.length) + PAD_DRILL.length) % PAD_DRILL.length];

export interface BoutState {
  phase: BoutPhase;
  round: number;
  remaining: number;
  elapsed: number;
  clean: number;
  playerPoints: number;
  opponentPoints: number;
  defended: number;
}

export function newBout(): BoutState {
  return { phase: 'round', round: 1, remaining: SPAR.roundSeconds, elapsed: 0, clean: 0, playerPoints: 0, opponentPoints: 0, defended: 0 };
}

/** Přechody přesně zachovávají přebytek času, i když test nebo pozastavená karta přeskočí víc než jedno kolo. */
export function advanceBout(state: BoutState, seconds: number): BoutState {
  if (state.phase === 'done' || !Number.isFinite(seconds) || seconds <= 0) return state;
  let next = { ...state }, left = seconds;
  while (left >= next.remaining && next.phase !== 'done') {
    left -= next.remaining;
    if (next.phase === 'round') {
      next.elapsed += next.remaining;
      if (next.round === SPAR.rounds) { next = { ...next, phase: 'done', remaining: 0 }; break; }
      next = { ...next, phase: 'rest', remaining: SPAR.restSeconds };
    } else {
      next = { ...next, phase: 'round', round: next.round + 1, remaining: SPAR.roundSeconds };
    }
  }
  if (next.phase !== 'done' && left > 0) {
    next.remaining -= left;
    if (next.phase === 'round') next.elapsed += left;
  }
  return next;
}

/** Výzva rozhodčího střídá otevřený povolený cíl; zadní část hlavy, krk a pás se nikdy nebodují. */
export function boutCue(elapsed: number): { open: HitZone | null; incoming: HitZone } {
  const phase = ((elapsed % SPAR.cueSeconds) + SPAR.cueSeconds) % SPAR.cueSeconds;
  const incoming: HitZone = Math.floor(elapsed / SPAR.cueSeconds) % 2 === 0 ? 'head' : 'body';
  const open = phase <= SPAR.openSeconds ? (incoming === 'head' ? 'body' : 'head') : null;
  return { open, incoming };
}

/** Kvalitní zásah musí být čistý, zepředu, v dosahu a do právě otevřené bodované oblasti. */
export function cleanHitPoints(move: BoxingMove, zone: HitZone, open: HitZone | null,
  distance: number, facing: number, boxingLevel: number): number {
  if (!['jab', 'cross', 'hook', 'uppercut'].includes(move) || zone !== open || facing < 0.62) return 0;
  const baseReach = move === 'uppercut' ? .77 : move === 'hook' ? .86 : 1.04;
  const reach = baseReach + Math.max(0, Math.min(9, boxingLevel - 1)) * .028;
  return distance <= reach ? 1 : 0;
}

/** Krytí je účinné jen proti směru úderu; práce nohou vyhne útoku včas. */
export function defends(move: BoxingMove, incoming: HitZone, distance: number): boolean {
  if (incoming !== 'head' && incoming !== 'body') return false;
  if (move === 'guard') return distance <= 1.8;
  if (move === 'slip') return distance <= 1.45;
  return move === 'footwork' && distance > 1.2;
}

export function boutResult(state: BoutState): 'win' | 'draw' | 'loss' {
  return state.playerPoints === state.opponentPoints ? 'draw' : state.playerPoints > state.opponentPoints ? 'win' : 'loss';
}
