/** Čisté časování dobrovolného cvičení v cele; čas je v sekundách. */
export interface CellExercise { elapsed: number; hits: number; attempts: number; lastBeat: number; streak: number; bestStreak: number }
export const EXERCISE_SECONDS = 120;
export const startCellExercise = (): CellExercise => ({ elapsed: 0, hits: 0, attempts: 0, lastBeat: -1, streak: 0, bestStreak: 0 });
/** Interval se v průběhu dvou minut plynule zkrátí z 1,2 s na 0,8 s. */
export function beatTime(beat: number): number {
  const n = Math.max(0, Math.floor(beat));
  let time = 0;
  for (let i = 0; i < n; i++) time += Math.max(0.8, 1.2 - time / 300);
  return time;
}
export function advanceCellExercise(state: CellExercise, dt: number): CellExercise {
  return { ...state, elapsed: Math.min(EXERCISE_SECONDS, state.elapsed + (Number.isFinite(dt) ? Math.max(0, dt) : 0)) };
}
export function tapCellExercise(state: CellExercise): CellExercise {
  if (state.elapsed >= EXERCISE_SECONDS) return state;
  let beat = 0;
  while (beatTime(beat + 1) <= state.elapsed) beat++;
  if (Math.abs(beatTime(beat + 1) - state.elapsed) < Math.abs(beatTime(beat) - state.elapsed)) beat++;
  if (beat <= state.lastBeat) return state;
  const hit = Math.abs(beatTime(beat) - state.elapsed) <= 0.18;
  const streak = hit ? state.streak + 1 : 0;
  return { ...state, attempts: state.attempts + 1, hits: state.hits + Number(hit), lastBeat: beat,
    streak, bestStreak: Math.max(state.bestStreak, streak) };
}

/** Každý přesný úder odpovídá jedné sekundě skutečně odcvičené práce. */
export function creditedExerciseSeconds(before: CellExercise, after: CellExercise): number {
  return Math.max(0, after.hits - before.hits);
}
