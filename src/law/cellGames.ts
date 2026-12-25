/** Čistá pravidla her pro krácení času v cele: kostky do 21, vzkaz ťukaný na zeď a úklid na čas. */
export type Random = () => number;

// Kostky: kdo je blíž k 21 a nepřetáhne, vyhrává. Hraje se jen pro zábavu, bez sázek.
export interface DiceGame { player: number; rival: number | null; last: number }
const die = (random: Random): number => 1 + Math.min(5, Math.floor(random() * 6));
export const DICE_LIMIT = 21;
/** Spoluvězeň hází, dokud nemá aspoň 17. */
export const RIVAL_STANDS_AT = 17;

export function startDice(random: Random): DiceGame {
  const a = die(random), b = die(random);
  return { player: a + b, rival: null, last: b };
}
export function rollDice(game: DiceGame, random: Random): DiceGame {
  if (game.rival !== null || game.player > DICE_LIMIT) return game;
  const last = die(random);
  return { ...game, player: game.player + last, last };
}
export function standDice(game: DiceGame, random: Random): DiceGame {
  if (game.rival !== null || game.player > DICE_LIMIT) return game;
  let rival = 0;
  while (rival < RIVAL_STANDS_AT) rival += die(random);
  return { ...game, rival };
}
export function diceResult(game: DiceGame): 'playing' | 'won' | 'lost' | 'draw' {
  if (game.player > DICE_LIMIT) return 'lost';
  if (game.rival === null) return 'playing';
  if (game.rival > DICE_LIMIT || game.player > game.rival) return 'won';
  return game.player === game.rival ? 'draw' : 'lost';
}

// Vězeňská abeceda: čtverec 5 × 5 bez K (píše se jako C); nejdřív řádek, potom sloupec.
export const TAP_ALPHABET = 'ABCDEFGHIJLMNOPQRSTUVWXYZ';
export function tapCode(letter: string): [row: number, column: number] {
  const i = TAP_ALPHABET.indexOf(letter === 'K' ? 'C' : letter);
  if (i < 0) throw new RangeError(`Písmeno mimo tabulku: ${letter}`);
  return [Math.floor(i / 5) + 1, i % 5 + 1];
}
export const tapDots = (letter: string): string => tapCode(letter).map(n => '●'.repeat(n)).join('  ');
export const WALL_MESSAGES = { cs: ['AHOJ', 'VYDRZ', 'BRZY VEN'], en: ['HELLO', 'HOLD ON', 'OUT SOON'] } as const;

export interface WallGame { message: string; index: number; mistakes: number }
export const startWall = (messages: readonly string[], random: Random): WallGame =>
  ({ message: messages[Math.min(messages.length - 1, Math.floor(random() * messages.length))], index: 0, mistakes: 0 });
export const wallDone = (game: WallGame): boolean => game.index >= game.message.length;

/** Čtyři písmena na výběr včetně správného; ostatní leží v tabulce poblízku, aby je šlo splést. */
export function wallChoices(game: WallGame): string[] {
  const at = TAP_ALPHABET.indexOf(game.message[game.index]);
  const options = [0, 1, 5, 7].map(step => TAP_ALPHABET[(at + step) % TAP_ALPHABET.length]);
  return options.sort();
}
/** Chyba písmeno nepřeskočí, soused ho vyťuká znovu. */
export function guessWall(game: WallGame, letter: string): WallGame {
  if (wallDone(game)) return game;
  if (letter !== game.message[game.index]) return { ...game, mistakes: game.mistakes + 1 };
  let index = game.index + 1;
  while (game.message[index] === ' ') index++;
  return { ...game, index };
}

// Úklid: čtyři místa v cele, kdo je stihne do limitu, má kratší dobu.
export const CLEAN_SECONDS = 45;
export const CLEAN_REWARD_SHARE = 0.1;
export interface Cleaning { left: number; todo: readonly number[] }
export const startCleaning = (spots: number): Cleaning => ({ left: CLEAN_SECONDS, todo: Array.from({ length: spots }, (_, i) => i) });
export function stepCleaning(state: Cleaning, dt: number): Cleaning {
  return { ...state, left: Math.max(0, state.left - (Number.isFinite(dt) ? Math.max(0, dt) : 0)) };
}
export const wipe = (state: Cleaning, spot: number): Cleaning => ({ ...state, todo: state.todo.filter(i => i !== spot) });
export const cleaningResult = (state: Cleaning): 'running' | 'done' | 'late' =>
  !state.todo.length ? 'done' : state.left <= 0 ? 'late' : 'running';
