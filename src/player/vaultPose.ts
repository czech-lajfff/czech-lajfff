// Přeskok lavičky, plotu nebo zídky: běžec se opře levou rukou o hranu a nohy přenese bokem nad ní.
// Dráha i póza sdílejí fázi: 0–0,3 vzepření před překážkou, 0,3–0,6 let nad ní, 0,6–1 dopad.
import { armToHold, BONE, type AvatarDims, type PoseOut } from './avatarPose';
import { lerp, smoothstep } from '../core/util';

type V3 = [number, number, number];
/** ruka na hraně vlevo od osy postavy (m) */
export const VAULT_HAND = 0.34;
/** odstup osy postavy od překážky, ve kterém už musí být nohy nad hranou (špička boty míří dopředu, pata dozadu) */
const BEFORE = 0.34, AFTER = 0.2;
/** nejkratší vzepření po rozběhu a z místa těsně u překážky, nejkratší dopad (s) */
const RISE = 0.2, RISE_NEAR = 0.12, LAND = 0.15;

/** Postup přeskoku podél běhu: rozběhne se rychlostí běžce, na vzepření a dopad si nechá aspoň nejkratší čas. */
export class VaultRun {
  travelled = 0;
  phase = 0;
  private part = 0;
  private spent = 0;
  private readonly parts: readonly { to: number; time: number; phase: number }[];

  constructor(readonly near: number, far: number, readonly length: number, readonly speed: number) {
    const v = Math.max(2.5, speed), up = Math.max(0, near - BEFORE), over = Math.min(length, far + AFTER);
    this.parts = [{ to: up, time: Math.max(lerp(RISE_NEAR, RISE, Math.min(1, up / 0.3)), up / v), phase: 0.3 }, { to: over, time: (over - up) / v, phase: 0.6 }, { to: length, time: Math.max(LAND, (length - over) / v), phase: 1 }];
  }

  get done(): boolean { return this.part >= this.parts.length; }

  /** posune se o `dt` a vrátí uraženou vzdálenost */
  step(dt: number): number {
    this.spent += dt;
    while (!this.done && this.spent >= this.parts[this.part].time) this.spent -= this.parts[this.part++].time;
    if (this.done) { this.phase = 1; return this.travelled = this.length; }
    const p = this.parts[this.part], from = this.part ? this.parts[this.part - 1] : { to: 0, phase: 0 }, t = this.spent / p.time;
    this.phase = lerp(from.phase, p.phase, t);
    return this.travelled = lerp(from.to, p.to, t);
  }
}

/** otočení kosti (three.js XYZ): Rx · Ry · Rz a zpět */
const turn = (v: V3, [x, y, z]: V3): V3 => {
  const a = v[0] * Math.cos(z) - v[1] * Math.sin(z), b = v[0] * Math.sin(z) + v[1] * Math.cos(z);
  const c = a * Math.cos(y) + v[2] * Math.sin(y), e = v[2] * Math.cos(y) - a * Math.sin(y);
  return [c, b * Math.cos(x) - e * Math.sin(x), b * Math.sin(x) + e * Math.cos(x)];
};
const unturn = (v: V3, [x, y, z]: V3): V3 => {
  const b = v[1] * Math.cos(x) + v[2] * Math.sin(x), e = v[2] * Math.cos(x) - v[1] * Math.sin(x);
  const a = v[0] * Math.cos(y) - e * Math.sin(y), c = e * Math.cos(y) + v[0] * Math.sin(y);
  return [a * Math.cos(z) + b * Math.sin(z), b * Math.cos(z) - a * Math.sin(z), c];
};
/** mírnější rozjezd a dojezd než smoothstep: švih nohou nemá špičku rychlosti */
const ease = (x: number) => { const t = Math.max(0, Math.min(1, x)); return (t + smoothstep(0, 1, t)) / 2; };
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** `edge` a `hand` v měřítku kostry, `h` = výška postavy vůči 1,75 m */
export function vaultPose(d: AvatarDims, edge: number, hand: readonly [number, number], q: number, h: number, out: PoseOut): void {
  const r = out.rot, up = ease(q / 0.3) * (1 - ease((q - 0.6) / 0.4));
  // boky těsně nad nohama nesenýma bokem; k nízké hraně se trup víc předkloní
  const low = 1 - smoothstep(0.5 * h, 0.95 * h, edge), hip = Math.max(edge + 0.41 * h, 0.72 * d.hipY);
  out.pelvisY = lerp(-0.03 * h, hip - d.hipY, up); out.pelvisZ = 0;
  const pelvis: V3 = [0.12 + 0.25 * low * up, 0, -0.5 * up], spine: V3 = [0.12 + (0.1 + 0.35 * low) * up, 0, -0.1 * up], chest: V3 = [0.05 + (0.1 + 0.25 * low) * up, 0, 0.05 * up];
  for (const [bone, v] of [[BONE.PELVIS, pelvis], [BONE.SPINE, spine], [BONE.CHEST, chest], [BONE.HEAD, [-(pelvis[0] + spine[0] + chest[0]) * 0.75, 0, 0.42 * up]]] as [number, V3][]) for (let i = 0; i < 3; i++) r[bone * 3 + i] = v[i];
  for (const side of [0, 1]) {
    const T = side ? BONE.R_THIGH : BONE.L_THIGH;
    // vlevo odraz a dokrok vzadu, vpravo švih a dopad vpředu; nad překážkou obě nohy vedle sebe doprava
    const swing = q < 0.45 ? (side ? -0.1 : 0.25) : (side ? -0.5 : 0.05), bend = side ? 0.5 : 0.55;
    r[T * 3] = lerp(swing, side ? -0.12 : -0.42, up) - pelvis[0] * up;
    r[T * 3 + 2] = -(side ? 1 : 0.82) * up;
    r[(T + 1) * 3] = lerp(bend, side ? 0.12 : 0.3, up);
    r[(T + 2) * 3] = 0.35 * up;
  }
  const inPelvis = (v: V3) => turn(v, pelvis), inSpine = (v: V3) => inPelvis(turn(v, spine)), inChest = (v: V3) => inSpine(turn(v, chest));
  const toChest = (v: V3) => unturn(unturn(unturn(v, pelvis), spine), chest);
  const neck = add(add([0, d.hipY + out.pelvisY, out.pelvisZ], inPelvis([0, d.beltY - d.hipY, 0])), inSpine([0, d.chestY - d.beltY, 0]));
  const shoulder = add(neck, inChest([d.shoulderX, d.shoulderY - d.chestY, 0]));
  // pravá paže vyvažuje, levá dosáhne na hranu ještě před překážkou a pustí ji až za ní
  const R = BONE.R_UPPER_ARM, L = BONE.L_UPPER_ARM;
  r[R * 3] = lerp(-0.5, 0.2, up); r[R * 3 + 2] = -(0.3 + 0.6 * up); r[(R + 1) * 3] = lerp(-1.0, -0.6, up);
  armToHold(d, 0, shoulder, [hand[0], edge + 0.02 * h, hand[1]], toChest, out);
  const held = smoothstep(0, 0.27, q) * (1 - smoothstep(0.55, 0.85, q)), free = [-0.35, 0, 0.3, -1.0, 0, 0];
  for (let i = 0; i < 6; i++) r[L * 3 + i] = lerp(free[i], r[L * 3 + i], held);
}
