import { PHASE, type SignalColor } from './signals';

export const TERMINAL_SIGNAL_DURATION = 60;
/** Maximální doba vyklízení v sekundách; obsazenost dál chrání vjezd. */
export const TERMINAL_CLEAR_LIMIT = 15;
export type SignalAction = 'direction' | 'all-red' | 'flash';
export type OverridePhase = 'entry-amber' | 'entry-clear' | 'active' | 'exit-amber' | 'exit-clear';

export interface SignalOverride {
  action: SignalAction;
  group: 0 | 1;
  previous: number;
  phase: OverridePhase;
  since: number;
}

export function startSignalOverride(action: SignalAction, group: 0 | 1, previous: number, now: number): SignalOverride {
  return { action, group, previous, phase: previous ? 'entry-amber' : 'entry-clear', since: now };
}

/** A clear interval begins at the actual transition, even after a long frame or pause. */
export function advanceSignalOverride(state: SignalOverride, now: number, junctionClear: boolean): SignalOverride | null {
  const elapsed = now - state.since;
  const enter = (phase: OverridePhase): SignalOverride => ({ ...state, phase, since: now });
  switch (state.phase) {
    case 'entry-amber': return elapsed >= PHASE.amber ? enter('entry-clear') : state;
    case 'entry-clear': return elapsed >= PHASE.allRed && (junctionClear || elapsed >= TERMINAL_CLEAR_LIMIT) ? enter('active') : state;
    case 'active':
      if (elapsed < TERMINAL_SIGNAL_DURATION) return state;
      return enter(state.action === 'direction' ? 'exit-amber' : 'exit-clear');
    case 'exit-amber': return elapsed >= PHASE.amber ? enter('exit-clear') : state;
    case 'exit-clear': return elapsed >= PHASE.allRed && (junctionClear || elapsed >= TERMINAL_CLEAR_LIMIT) ? null : state;
  }
}

export function overrideLamp(state: SignalOverride, group: 0 | 1, now: number): SignalColor | 'off' {
  if (state.phase === 'entry-amber') return state.previous & (1 << group) ? 'amber' : 'red';
  if (state.phase === 'exit-amber') return state.group === group ? 'amber' : 'red';
  if (state.phase !== 'active') return 'red';
  if (state.action === 'flash') return Math.floor((now - state.since) * 2) % 2 === 0 ? 'amber' : 'off';
  return state.action === 'direction' && state.group === group ? 'green' : 'red';
}

export function overridePedestrianTime(state: SignalOverride, group: 0 | 1, now: number): number | null {
  if (state.phase !== 'active') return 0;
  if (state.action === 'flash') return null;
  if (state.action !== 'direction' || state.group === group) return 0;
  return Math.max(0, TERMINAL_SIGNAL_DURATION - (now - state.since));
}


/** Průnik skutečného obdélníku vozidla s kruhovou oblastí středu křižovatky. */
export function occupiesSignalJunction(
  junction: { x: number; z: number; radius: number },
  vehicle: { x: number; z: number; h: number; length: number; width: number },
): boolean {
  const dx = junction.x - vehicle.x, dz = junction.z - vehicle.z;
  const along = Math.abs(dx * Math.sin(vehicle.h) + dz * Math.cos(vehicle.h));
  const across = Math.abs(dx * Math.cos(vehicle.h) - dz * Math.sin(vehicle.h));
  const outsideAlong = Math.max(0, along - vehicle.length / 2);
  const outsideAcross = Math.max(0, across - vehicle.width / 2);
  return Math.hypot(outsideAlong, outsideAcross) < junction.radius;
}
