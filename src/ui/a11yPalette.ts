import type { ColorVision } from '../settings/colorVision';
import type { TransitMode } from '../data/types';

export const UI_INK = '#10151c';
export const UI_TEXT = '#ffffff';
export const UI_MUTED = '#d7e1ed';
export const UI_CONTRAST_INK = '#000000';

export interface AccessiblePalette {
  goal: string;
  mission: string;
  done: string;
}

const PALETTES: Record<ColorVision, AccessiblePalette> = {
  off:           { goal: '#d8b8ff', mission: '#ffd36f', done: '#79e0b2' },
  protanopia:    { goal: '#89b6ff', mission: '#ffcb68', done: '#fff3d3' },
  deuteranopia:  { goal: '#8bb2ff', mission: '#ffbf63', done: '#fff5cb' },
  tritanopia:    { goal: '#75d8ee', mission: '#ff989e', done: '#fff4f5' },
};

/** Bez zapnuté volby kreslí mapa původními barvami. Kontrast lze kombinovat s každou paletou. */
export function accessiblePalette(mode: ColorVision, highContrast: boolean): AccessiblePalette | null {
  return mode !== 'off' || highContrast ? PALETTES[mode] : null;
}

export const METRO_KEYS = ['A', 'B', 'C'] as const;
const SOLID: number[] = [];
const GPS_DASH = [7, 3, 2, 3];
const METRO_DASH: Record<(typeof METRO_KEYS)[number], number[]> = { A: SOLID, B: [9, 3], C: [2, 3] };
const SURFACE_DASH: Partial<Record<TransitMode, number[]>> = {
  rail: [8, 2, 2, 2], trolleybus: [2, 2], ferry: [4, 3], funicular: [8, 3],
};

export function transitDash(mode: TransitMode, short: string): number[] {
  return mode === 'metro' && (short === 'A' || short === 'B' || short === 'C')
    ? METRO_DASH[short]
    : SURFACE_DASH[mode] ?? SOLID;
}

export function transitStyle(p: AccessiblePalette, mode: TransitMode, short: string): { color: string; dash: number[] } {
  const color = mode !== 'metro' ? UI_MUTED
    : short === 'A' ? p.goal : short === 'B' ? p.mission : short === 'C' ? p.done : UI_MUTED;
  return { color, dash: transitDash(mode, short) };
}

export function gpsStyle(p: AccessiblePalette, mission: boolean): { color: string; dash: number[] } {
  return { color: mission ? p.mission : p.goal, dash: GPS_DASH };
}
