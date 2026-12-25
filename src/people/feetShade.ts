import type { ContactShade } from '../vehicles/contactShade';
import type { PeopleSlots } from './peopleSlots';
import { STATE } from './rig';

const REACH = 28;
/** nejdelší protažení skvrny od Slunce (m) */
const FEET_CAST = 0.35;
/** kdo na zemi nestojí ani u ní nesedí */
const AWAY: ReadonlySet<number> = new Set([STATE.DRIVE, STATE.SWIM]);
const LYING: ReadonlySet<number> = new Set([STATE.DOWN, STATE.LIE, STATE.SAVE]);

/** Skvrny pod lidmi: nejdřív nejbližší, ve 20–28 m od kamery mizí. Sedícímu leží pod koleny a botami, ne pod pánví. */
export function shadeFeet(shade: ContactShade, s: PeopleSlots): void {
  for (const [from, to] of [[0, 12], [12, REACH]]) for (let i = 0; i < s.n; i++) {
    const d = s.dist[i], id = s.ids[i];
    if (d < from || d >= to || !s.visible[i] || s.aboard[id] || s.riders.has(id) || AWAY.has(s.state[id])) continue;
    const k = s.scale[id], sit = s.state[id] === STATE.SIT, ahead = sit ? 0.28 * k : 0, h = s.heading[id];
    shade.addFeet(s.x[id] + Math.sin(h) * ahead, s.y[id], s.z[id] + Math.cos(h) * ahead, (sit || LYING.has(s.state[id]) ? 0.58 : 0.52) * k,
      s.near[id] * s.show[id] * Math.min(1, (REACH - d) / 8));
  }
}

/** kam a jak daleko (m) se skvrna protáhne: od Slunce, čím níž stojí, tím víc; pod mraky a v noci vůbec */
export function feetCast(light: { x: number; y: number; z: number }, cloud: number, night: number): [number, number] {
  const flat = Math.hypot(light.x, light.z), clear = Math.max(0, 1 - Math.max(0, cloud - 0.55) / 0.3) * Math.max(0, 1 - night * 2);
  if (flat < 1e-4 || light.y <= 0 || clear <= 0) return [0, 0];
  const far = Math.min(FEET_CAST, 0.15 * flat / light.y) * clear;
  return [-light.x / flat * far, -light.z / flat * far];
}
