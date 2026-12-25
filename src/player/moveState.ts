// Rozhodnutí pro jeden krok pěší simulace; polohu, časování akcí a kolize řeší volající.
export type MoveState = 'idle' | 'walk' | 'run' | 'jump' | 'fall'
  | 'stagger' | 'roll' | 'hardLand' | 'climb' | 'vault' | 'hang' | 'shimmy';

export interface Ledge {
  /** Pouze ověřená hrana v dosahu rukou před postavou. Výška nad chodidly v metrech. */
  readonly rise: number;
  /** Volná dráha těla i místo pro chodidla nahoře. */
  readonly clearAbove: boolean;
  /** Navazující úchop v požadovaném bočním směru. */
  readonly clearSide: boolean;
}

export interface MoveInput {
  readonly grounded: boolean;
  /** m/s, kladně vzhůru; při prvním kontaktu ještě PŘED vynulováním rychlosti. */
  readonly vy: number;
  /** Dopad vlastního běžného skoku zpět na úroveň odrazu. */
  readonly levelJump?: boolean;
  readonly moving: boolean;
  readonly running: boolean;
  readonly actionPressed: boolean;
  readonly gripHeld: boolean;
  readonly sideways: boolean;
  /** null i při zániku dlaždice. Během výlezu sonda sleduje původní cíl. */
  readonly ledge: Ledge | null;
  /** Dokončení aktuálního výlezu nebo zotavení v simulačním čase. */
  readonly finished: boolean;
}

const MAX_CLIMB = 1.2;
const ROLL_SPEED = 7;
const HARD_SPEED = 12;

function groundMode(i: MoveInput): MoveState {
  return !i.moving ? 'idle' : i.running ? 'run' : 'walk';
}

export function nextMove(state: MoveState, i: MoveInput): MoveState {
  const edge = i.ledge;
  const canClimb = edge && edge.clearAbove && edge.rise > 0 && edge.rise <= (i.grounded ? MAX_CLIMB : 1.95);
  if (state === 'climb') {
    if (i.finished && i.grounded) return groundMode(i);
    if (!i.finished && edge?.clearAbove) return 'climb';
    return i.grounded ? groundMode(i) : 'fall';
  }
  if (state === 'hang' || state === 'shimmy') {
    if (i.grounded) return groundMode(i);
    if (!i.gripHeld || !edge) return 'fall';
    if (i.actionPressed && canClimb) return 'climb';
    return i.sideways && edge.clearSide ? 'shimmy' : 'hang';
  }
  if (!i.grounded) {
    if (i.gripHeld && edge) return 'hang';
    return i.vy > 0 ? 'jump' : 'fall';
  }
  if (state === 'jump' || state === 'fall') {
    const speed = -i.vy;
    return speed >= HARD_SPEED ? 'hardLand' : speed >= ROLL_SPEED ? 'roll' : speed >= 4 && !i.levelJump ? 'stagger' : groundMode(i);
  }
  if ((state === 'stagger' || state === 'roll' || state === 'hardLand') && !i.finished) return state;
  if (i.actionPressed) return canClimb ? 'climb' : 'jump';
  return groundMode(i);
}
