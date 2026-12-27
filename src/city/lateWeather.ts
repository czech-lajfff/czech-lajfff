/** První vlastní data do 10 s od startu srovnají celé počasí, později jen teplotu. */
export const LATE_SNAP_S = 10;

export type LateWeatherAction = 'none' | 'snap' | 'temp';

export function firstOwnWeatherAction(input: {
  applied: boolean;
  shared: boolean;
  live: boolean;
  held: boolean;
  ready: boolean;
  elapsedSec: number;
}): LateWeatherAction {
  if (input.applied || input.shared || !input.live || input.held || !input.ready) return 'none';
  return input.elapsedSec <= LATE_SNAP_S ? 'snap' : 'temp';
}
