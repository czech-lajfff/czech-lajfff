import { modeRules, type GameMode } from '../core/gameMode';

/** Letná je jen herní cíl. Pro Real life mode není doložena doskoková plocha ani provoz (docs/visuals/padak.md). */
export function letnaJump(mode: GameMode, tandemDone: boolean): 'tandem' | 'solo' | null {
  return modeRules[mode].letnaChallenge ? (tandemDone ? 'solo' : 'tandem') : null;
}
