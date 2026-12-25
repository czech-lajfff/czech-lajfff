import { modeRules, type GameMode } from '../core/gameMode';

export const URNA_BRIEFING_AREAS = ['entry', 'roomA', 'corridor', 'roomB', 'exit', 'handover'] as const;
export type UrnaBriefingArea = (typeof URNA_BRIEFING_AREAS)[number];

export interface UrnaBriefingState {
  readonly reviewed: readonly UrnaBriefingArea[];
  readonly confirmed: boolean;
}

export function urnaBriefingEnabled(mode: GameMode): boolean {
  return modeRules[mode].urna;
}

export function newUrnaBriefing(): UrnaBriefingState {
  return { reviewed: [], confirmed: false };
}

export function reviewUrnaArea(state: UrnaBriefingState, area: string): UrnaBriefingState {
  if (!URNA_BRIEFING_AREAS.includes(area as UrnaBriefingArea) || state.reviewed.includes(area as UrnaBriefingArea)) return state;
  return { ...state, reviewed: [...state.reviewed, area as UrnaBriefingArea] };
}

export function confirmUrnaBriefing(state: UrnaBriefingState): UrnaBriefingState {
  if (state.confirmed || state.reviewed.length !== URNA_BRIEFING_AREAS.length) return state;
  return { ...state, confirmed: true };
}
