// Koupání a slunění u Vltavy: kdy, kolik lidí a po jaké dráze plavou. Čistá logika bez three.js.
// Kde: Žluté lázně (koupání v řece na vlastní nebezpečí, bez plavčíka) a náplavka na Rašínově nábřeží (přání
// vlastníka projektu; výslovný zákaz ani povolení jsme nedohledali). Zdroje: docs/DEMOGRAFIE.md, oddíl U vody.
import { smoothstep } from '../core/util';
import { swimWeather, type DressWeather } from '../people/generator';

/** Podíl obsazených míst na slunci 0–1: jen za koupacího počasí, nejvíc odpoledne, po sedmé večer nikdo. */
export function bathing(hours: number, w: DressWeather): number {
  if (!swimWeather(w) || (w.snow ?? 0) > 0) return 0;
  const day = smoothstep(9.5, 12, hours) * (1 - smoothstep(18, 19.5, hours));
  return day * (0.35 + 0.65 * smoothstep(25, 31, w.temp)) * (0.7 + 0.3 * Math.exp(-(((hours - 15) / 2) ** 2)));
}

/** dráha plavce: protáhlá smyčka podél břehu */
export interface Lane { x: number; z: number; /** směr podél břehu */ ax: number; az: number; half: number; width: number; seed: number }
export const SWIM_SPEED = 0.55;
/**
 * Rychlost v průběhu tempa (násobek `SWIM_SPEED`, průměr 1): nejvíc po kopu, menší špička při záběru paží, nejméně při skrčení nohou.
 * `phase` je fáze stavu SWIM (rad), úseky tempa v `STROKE`.
 */
export const swimPace = (phase: number): number => 1 + 0.45 * Math.cos(phase - 4.9) - 0.3 * Math.cos(2 * phase - 6.7);
/** poloha a natočení plavce po uplavané dráze `s` (m) */
export function laneAt(l: Lane, s: number): { x: number; z: number; heading: number } {
  // elipsa; natočení podle tečny
  const round = Math.PI * 2 * Math.sqrt((l.half ** 2 + l.width ** 2) / 2), a = (s / round) * Math.PI * 2 + (l.seed & 63) / 10;
  const u = Math.cos(a) * l.half, v = Math.sin(a) * l.width, du = -Math.sin(a) * l.half, dv = Math.cos(a) * l.width;
  return { x: l.x + l.ax * u - l.az * v, z: l.z + l.az * u + l.ax * v, heading: Math.atan2(l.ax * du - l.az * dv, l.az * du + l.ax * dv) };
}
/** plavec na odchodu: poloha a směr (heading, sin = x, cos = z) */
export interface Leaver { x: number; z: number; heading: number }
/** o kolik se plavec na odchodu nejvýš stočí za sekundu (rad) */
const TURN = 0.7;
/**
 * Krok odcházejícího plavce: plave podél břehu od člověka (x, z) a stáčí se tam, kde je před ním volná voda.
 * Když volno není nikde, zůstane na místě a jen se otáčí.
 */
export function leaveStep(p: Leaver, l: Lane, from: { x: number; z: number }, dt: number, water: (x: number, z: number) => boolean): Leaver {
  const side = (p.x - from.x) * l.ax + (p.z - from.z) * l.az < 0 ? -1 : 1, along = Math.atan2(l.ax * side, l.az * side);
  const free = (a: number) => [0.5, 1.5, 3.5].every((d) => [-0.6, 0.6].every((w) => water(p.x + Math.sin(a) * d + Math.cos(a) * w, p.z + Math.cos(a) * d - Math.sin(a) * w)));
  // rovně podél břehu, jinak nejmenší odklon, kterým se dá plout
  const aim = [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.4, -2.4, Math.PI].map((o) => along + o).find(free);
  const off = aim === undefined ? TURN * dt : Math.atan2(Math.sin(aim - p.heading), Math.cos(aim - p.heading));
  const heading = p.heading + Math.max(-TURN * dt, Math.min(TURN * dt, off)), x = p.x + Math.sin(heading) * SWIM_SPEED * dt, z = p.z + Math.cos(heading) * SWIM_SPEED * dt;
  return water(x, z) ? { x, z, heading } : { ...p, heading };
}
/** celá dráha i s okrajem leží ve vodě */
export function laneClear(l: Lane, water: (x: number, z: number) => boolean): boolean {
  const wide = { ...l, half: l.half + 1.2, width: l.width + 1 };
  for (let i = 0; i < 16; i++) { const p = laneAt(wide, (i / 16) * Math.PI * 2 * Math.sqrt((wide.half ** 2 + wide.width ** 2) / 2)); if (!water(p.x, p.z)) return false; }
  return true;
}
