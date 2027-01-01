// Kde vede trolejbusová trolej (OSM `trolley_wire`) a kde vůz jede na baterii se staženými sběrači.
// Data připraví tools/build-trolley-wires.mjs. © přispěvatelé OpenStreetMap, ODbL.
import type { Polyline } from '../core/util';
import data from './trolleyWires.json';
import { CONTACT_HEIGHT, contactHeight } from './tramWireHeight';
import type { Collision } from '../world/Collision';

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

/** délka (m), na které se sběrače před úsekem zvednou a za ním stáhnou */
const LIFT = 6;

/** Zdvih sběračů 0–1 v místě `s`: záleží jen na poloze, takže v zastávce neškube a funguje i při couvání. */
export function boomLift(ranges: readonly number[], s: number): number {
  let lift = 0;
  for (let i = 0; i < ranges.length; i += 2) {
    const t = Math.max(0, Math.min(1, (s - ranges[i] + LIFT) / LIFT, (ranges[i + 1] + LIFT - s) / LIFT));
    lift = Math.max(lift, t * t * (3 - 2 * t));
  }
  return lift;
}

/** trolej dál než SNAP od místa, kudy jel konec vozu, se postupně pouští; za LOSE už sběrače míří rovně */
const SNAP = 0.8, LOSE = 1.6;
/** největší vytočení sběračů (rad) */
const SWING = 1.3;

/**
 * Natočení sběračů kolem paty [bx, bz] ve voze se směrem `h`: konec míří na trolej u bodu [rx, rz],
 * kudy po trase jel zadek vozu (tam měla trasa směr `rh`). `stretch` upraví délku tak, aby konec ležel přesně na drátu.
 */
export function boomSwing(bx: number, bz: number, h: number, rx: number, rz: number, rh: number, reach: number,
  wires: readonly number[][] = TROLLEY.wires): { yaw: number; stretch: number } {
  const hx = Math.sin(rh), hz = Math.cos(rh);
  let best = LOSE, px = 0, pz = 0;
  for (const p of wires) {
    const [x0, z0, x1, z1] = boxOf(p);
    if (rx < x0 || rx > x1 || rz < z0 || rz > z1) continue;
    for (let i = 2; i < p.length; i += 2) {
      const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az, l = dx * dx + dz * dz;
      // jen dráty ve směru jízdy: na křížení se sběrač nechytí příčné troleje
      if (!l || (dx * hx + dz * hz) < 0.7 * Math.sqrt(l)) continue;
      const t = Math.max(0, Math.min(1, ((rx - ax) * dx + (rz - az) * dz) / l));
      const x = ax + dx * t, z = az + dz * t, d = Math.hypot(rx - x, rz - z);
      if (d < best) { best = d; px = x; pz = z; }
    }
  }
  if (best >= LOSE) return { yaw: 0, stretch: 1 };
  const w = Math.min(1, (LOSE - best) / (LOSE - SNAP));
  const yaw = Math.atan2(-(px - bx), -(pz - bz)) - h;
  const turned = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  const stretch = Math.max(0.8, Math.min(1.2, Math.hypot(px - bx, pz - bz) / reach));
  return { yaw: Math.max(-SWING, Math.min(SWING, turned)) * w, stretch: 1 + (stretch - 1) * w };
}

/** Výška troleje nad zemí: 5,6 m, pod mostem stejně snížená jako u tramvaje. */
export const wireLift = (x: number, z: number) => contactHeight(x, z) - .1;
/** Výška výložníku stožáru nad zemí: drží se 0,35 m nad trolejí i ve sníženém úseku. */
export const armHeight = (ground: Pick<Collision, 'groundAt' | 'standAt'>, x: number, z: number) =>
  // Ve sníženém úseku končí výložník pod deskou mostu: měří se od ulice a vede těsně nad trolejí.
  contactHeight(x, z) < CONTACT_HEIGHT ? ground.standAt(x, z) + wireLift(x, z) + .1 : ground.groundAt(x, z).y + wireLift(x, z) + .35;

/** Místa podél troleje (m), kde má drát vrchol: po 8 m, ve sníženém úseku po 2 m, aby tětiva nevedla skrz desku. */
export function wireStations(track: Pick<Polyline, 'length' | 'sample'>): number[] {
  const n = Math.max(1, Math.ceil(track.length / 8)), at = [0];
  for (let i = 1; i <= n; i++) {
    const from = track.length * (i - 1) / n, to = track.length * i / n;
    const low = [from, (from + to) / 2, to].some((s) => { const [x, z] = track.sample(s); return contactHeight(x, z) < CONTACT_HEIGHT; });
    for (let j = 1, m = low ? 4 : 1; j <= m; j++) at.push(from + (to - from) * j / m);
  }
  return at;
}
