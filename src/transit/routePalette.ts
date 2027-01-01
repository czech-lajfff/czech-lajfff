import type { TransitMode } from '../data/types';

export type RouteTheme = 'day' | 'night';
export const TRANSIT_INK = '#19202a';
export const TRANSIT_PAPER = '#fff9ef';
const LIGHT_TEXT = '#fffdf8';

type RouteColors = [day: string, night: string];
const METRO: Partial<Record<string, RouteColors>> = {
  A: ['#176b50', '#76d7aa'],
  B: ['#d99a00', '#f3da72'],
  C: ['#aa3830', '#ff998b'],
};
const SURFACE: Record<Exclude<TransitMode, 'metro'>, RouteColors> = {
  tram: ['#823e74', '#eca4da'],
  bus: ['#2c579a', '#9dbaff'],
  trolleybus: ['#1a6676', '#76d6e8'],
  rail: ['#51448c', '#c2aeff'],
  ferry: ['#4b5c72', '#bac6d8'],
  funicular: ['#773e27', '#f2b09a'],
};
const FALLBACK: RouteColors = ['#545865', '#c2c7d2'];

/** Shown on maps, route badges and models. Feed colors remain part of the unmodified source data. */
export function routeColors(mode: string, route = '', theme: RouteTheme = 'day') {
  const palette = mode === 'metro' ? METRO : SURFACE;
  const key = mode === 'metro' ? route : mode;
  const colors = Object.hasOwn(palette, key) ? (palette as Record<string, RouteColors>)[key] : FALLBACK;
  const night = theme === 'night';
  const gold = mode === 'metro' && route === 'B';
  return {
    color: colors[night ? 1 : 0],
    text: night || gold ? TRANSIT_INK : LIGHT_TEXT,
    outline: gold && !night ? TRANSIT_INK : undefined,
  };
}
