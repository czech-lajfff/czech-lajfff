// Kde vede trolejbusová trolej (OSM `trolley_wire`) a kde vůz jede na baterii se staženými sběrači.
// Data připraví tools/build-trolley-wires.mjs. © přispěvatelé OpenStreetMap, ODbL.
import type { Polyline } from '../core/util';
import data from './trolleyWires.json';

/** osy trolejí [x, z, …] a stožáry [x, z, konec výložníku x, z, …] */
export const TROLLEY: { wires: number[][]; poles: number[] } = data;

/** o kolik se osa vozu smí lišit od troleje (m) a krok kontroly podél trasy */
const NEAR = 1.6, STEP = 5;
/** kraj úseku smí zastávku o tolik minout: vůz u ní stojí předkem, trolej končí kousek dál */
const STOP_SLACK = 15;

/** obdélník troleje rozšířený o NEAR; mimo něj se její úseky neprocházejí */
const boxes = new WeakMap<readonly number[], [number, number, number, number]>();
function boxOf(p: readonly number[]): [number, number, number, number] {
  let b = boxes.get(p);
  if (!b) {
    b = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i += 2) { b[0] = Math.min(b[0], p[i]); b[1] = Math.min(b[1], p[i + 1]); b[2] = Math.max(b[2], p[i]); b[3] = Math.max(b[3], p[i + 1]); }
    boxes.set(p, b = [b[0] - NEAR, b[1] - NEAR, b[2] + NEAR, b[3] + NEAR]);
  }
  return b;
}

/** leží bod trasy pod trolejí stejného směru? */
export function underWire(wires: readonly number[][], x: number, z: number, h: number): boolean {
  const hx = Math.sin(h), hz = Math.cos(h);
  for (const p of wires) {
    const [x0, z0, x1, z1] = boxOf(p);
    if (x < x0 || x > x1 || z < z0 || z > z1) continue;
    for (let i = 2; i < p.length; i += 2) {
      const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az, l = dx * dx + dz * dz;
      if (!l) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l));
      if (Math.abs(x - ax - dx * t) < NEAR && Math.abs(z - az - dz * t) < NEAR && (dx * hx + dz * hz) / Math.sqrt(l) > 0.7) return true;
    }
  }
  return false;
}

/** Úseky trasy [od, do, …], kde má vůz sběrače nahoře. Zvedají a stahují se v zastávkách, proto úsek začíná a končí v nich. */
export function boomRanges(track: Pick<Polyline, 'length' | 'sample'>, stops: readonly number[], wires: readonly number[][] = TROLLEY.wires): number[] {
  const out: number[] = [];
  let from = -1;
  for (let s = 0; ; s += STEP) {
    const end = s > track.length, [x, z, h] = track.sample(Math.min(s, track.length)), on = !end && underWire(wires, x, z, h);
    if (on && from < 0) from = s;
    if (!on && from >= 0) {
      const inside = stops.filter((q) => q >= from - STOP_SLACK && q <= s + STOP_SLACK);
      if (inside.length > 1) out.push(inside[0], inside[inside.length - 1]);
      from = -1;
    }
    if (end) return out;
  }
}

/** jsou v místě `s` trasy sběrače nahoře? */
export const boomsUp = (ranges: readonly number[], s: number): boolean => {
  for (let i = 0; i < ranges.length; i += 2) if (s >= ranges[i] && s <= ranges[i + 1] + 1) return true;
  return false;
};
