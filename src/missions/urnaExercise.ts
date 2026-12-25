import { modeRules, type GameMode } from '../core/gameMode';

export const URNA_EXERCISE_ROOMS = ['roomA', 'roomB'] as const;
export type UrnaExerciseRoom = (typeof URNA_EXERCISE_ROOMS)[number];

export type UrnaExercisePhase = 'idle' | 'inside' | 'returning' | 'handover' | 'done' | 'cancelled';

export interface UrnaExerciseState {
  readonly phase: UrnaExercisePhase;
  readonly checked: readonly UrnaExerciseRoom[];
  /** Doba cvičení pro vlastní porovnání, nikdy neovlivňuje výsledek ani herní hodiny. */
  readonly elapsedSeconds: number;
}

export function newUrnaExerciseState(): UrnaExerciseState {
  return { phase: 'idle', checked: [], elapsedSeconds: 0 };
}

export function acceptUrnaExercise(state: UrnaExerciseState, mode: GameMode): UrnaExerciseState {
  return state.phase === 'idle' && modeRules[mode].urna
    ? { ...state, phase: 'inside' }
    : state;
}

export function checkUrnaExerciseRoom(state: UrnaExerciseState, room: string): UrnaExerciseState {
  if (state.phase !== 'inside' || !URNA_EXERCISE_ROOMS.includes(room as UrnaExerciseRoom) ||
      state.checked.includes(room as UrnaExerciseRoom)) return state;
  return { ...state, checked: [...state.checked, room as UrnaExerciseRoom] };
}

export function advanceUrnaExercise(state: UrnaExerciseState, dt: number): UrnaExerciseState {
  if (!Number.isFinite(dt) || dt < 0) throw new RangeError('Neplatný krok cvičení');
  return state.phase === 'inside' && dt > 0
    ? { ...state, elapsedSeconds: state.elapsedSeconds + dt }
    : state;
}

export function canReturnWithUrnaVolunteer(state: UrnaExerciseState, volunteerReady: boolean): boolean {
  return state.phase === 'inside' && state.checked.length === URNA_EXERCISE_ROOMS.length && volunteerReady;
}

/** Povolený odchod s figurantem je běžná cesta k hernímu bodu, nikoli časovaný úkon. */
export function returnWithUrnaVolunteer(state: UrnaExerciseState, volunteerReady: boolean): UrnaExerciseState {
  return canReturnWithUrnaVolunteer(state, volunteerReady) ? { ...state, phase: 'returning' } : state;
}

export function arriveAtUrnaHandover(state: UrnaExerciseState): UrnaExerciseState {
  return state.phase === 'returning' ? { ...state, phase: 'handover' } : state;
}

export function completeUrnaHandover(state: UrnaExerciseState, volunteerPresent: boolean): UrnaExerciseState {
  return state.phase === 'handover' && volunteerPresent ? { ...state, phase: 'done' } : state;
}

export function cancelUrnaExercise(state: UrnaExerciseState): UrnaExerciseState {
  return state.phase === 'inside' || state.phase === 'returning' || state.phase === 'handover'
    ? { ...state, phase: 'cancelled' }
    : state;
}
