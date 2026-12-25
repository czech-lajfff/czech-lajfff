// Pózy míčových sportů, přeskoku plotu, skateboardu a přelezení hrany (Dron a sporty). Čistá logika bez three.js jako
// crewPose.ts. Fázi 0–1 jednorázových pohybů řídí volající, ostatní běží samy z času. Míry platí pro postavu 1,75 m
// a s její výškou se mění; výšky překážek a zákroků jsou skutečné metry. Testy v tests/unit/sportPose.test.ts.
import { lerp, smoothstep } from '../core/util';
import { vaultPose } from './vaultPose';
import { armToGrip, blendPose, BONE, gaitPose, idlePose, legTo, newPose, shoulderPos, type AvatarDims, type GaitParams, type PoseOut } from './avatarPose';

/** Jednorázové pohyby (fáze 0–1, dotyk s míčem v 0,5) a stavy, které běží samy. */
export const SPORT_STATES = ['kick', 'sideFoot', 'header', 'thighTouch', 'vault', 'ledge', 'keeperSave', 'keeper', 'skateboard', 'dribbleFeet', 'defend', 'celebrate', 'dejected'] as const;
export type SportState = (typeof SPORT_STATES)[number];
const STATES: ReadonlySet<string> = new Set(SPORT_STATES);
export const isSportState = (state: string | null): state is SportState => state !== null && STATES.has(state);

/** Podrobnosti sportovní pózy, vše nepovinné. */
export interface SportPose {
  /** kick, header: síla 0–1 (výchozí 0,7) */
  power?: number;
  /** sideFoot: výška míče 0,4–0,6 m (výchozí 0,5) */
  height?: number;
  /** kick, sideFoot, thighTouch: kopající noha, výchozí pravá */
  foot?: 'left' | 'right';
  /** vault, ledge: výška hrany nad počátkem postavy (m; vault výchozí 0,9, ledge 1,1) */
  edge?: number;
  /** vault: ruka na hraně v soustavě postavy [x, z] (m); volající ji posouvá proti běhu, výchozí se posouvá sama */
  hand?: readonly [number, number];
  /** keeperSave: strana −1 (vpravo) … 1 (vlevo) a výška míče 0,2–2 m */
  side?: number;
  saveHeight?: number;
  /** skateboard: odraz zadní nohou 0–1 (0 = nohy na prkně), dřep před skokem 0–1, přitažená kolena ve vzduchu 0–1 */
  push?: number;
  crouch?: number;
  tuck?: number;
}

const TAU = Math.PI * 2, NONE: SportPose = {}, stand = newPose();
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
/** hodnota mezi klíči [fáze, hodnota] s plynulým rozjezdem a dojezdem */
function key(q: number, ...k: readonly (readonly [number, number])[]): number {
  if (q <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) if (q <= k[i][0]) return lerp(k[i - 1][1], k[i][1], smoothstep(k[i - 1][0], k[i][0], q));
  return k[k.length - 1][1];
}

function trunk(out: PoseOut, pelvis: number, spine: number, chest: number, head = -(pelvis + spine + chest) * 0.7): number {
  const r = out.rot;
  r[BONE.PELVIS * 3] = pelvis; r[BONE.SPINE * 3] = spine; r[BONE.CHEST * 3] = chest; r[BONE.HEAD * 3] = head;
  return pelvis + spine + chest;
}
/** paže úhly: rameno vpřed (záporně), od těla (kladně) a loket (záporně) */
function arm(out: PoseOut, side: number, swing: number, away: number, elbow: number): void {
  const U = side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM;
  out.rot[U * 3] = swing; out.rot[U * 3 + 2] = (side ? -1 : 1) * away; out.rot[(U + 1) * 3] = elbow;
}
/** dlaň na bod; trup natočený jen dopředu a dozadu */
function palm(d: AvatarDims, side: number, at: readonly [number, number, number], torso: number, out: PoseOut, bendOut = 0): void {
  const r = out.rot, sh = shoulderPos(d, out.pelvisY, out.pelvisZ, r[BONE.PELVIS * 3], r[BONE.SPINE * 3], r[BONE.CHEST * 3]);
  armToGrip(d, side, [(side ? -1 : 1) * d.shoulderX, sh[0], sh[1]], [at[0], at[1], at[2]], torso, -1, out, 0, bendOut);
}
/** chodidlo do `out` stranou o úhel `away`: noha se v kyčli odtáhne a kotník srovná */
function leg(d: AvatarDims, side: number, y: number, z: number, foot: number, away: number, out: PoseOut): void {
  const T = side ? BONE.R_THIGH : BONE.L_THIGH, s = side ? -1 : 1, hy = d.hipY + out.pelvisY;
  legTo(d, side, hy, out.pelvisZ, hy - (hy - y) / Math.cos(away), z, foot, out.rot[BONE.PELVIS * 3], out);
  out.rot[T * 3 + 2] = s * away; out.rot[(T + 2) * 3 + 2] = -s * away;
}

/** `k` = převod metrů na měřítko kostry (1 / měřítko postavy), `gait` a `phase` krok pro vedení míče, `moving` 0–1 */
export function sportPose(d: AvatarDims, state: SportState, sport: SportPose | null, k: number, phase: number, time: number, step: number, gait: GaitParams, moving: number, out: PoseOut): PoseOut {
  const s = sport ?? NONE, h = d.height / 1.75, q = clamp01(phase), r = out.rot, ank = d.ankleY;
  const main = s.foot === 'left' ? 0 : 1, other = 1 - main;
  out.rot.fill(0); out.pelvisY = out.pelvisZ = 0;
  switch (state) {
    case 'kick': {
      const p = clamp01(s.power ?? 0.7), wind = key(q, [0, 0], [0.28, 1], [0.5, 0], [1, 0]), swing = key(q, [0.28, 0], [0.72, 1], [1, 0]);
      out.pelvisY = -0.045 * h * key(q, [0, 0.4], [0.3, 1], [0.6, 0.8], [1, 0.2]);
      trunk(out, -0.1 * swing * p, 0.1 * wind + 0.08 * swing, 0.06 * swing, 0.22);
      leg(d, other, ank, 0.1 * h, 0, 0.05, out);
      // kotník: nárt je před ním a níž, proto cíl míče mínus nárt
      const y = key(q, [0, ank], [0.28, ank + (0.2 + 0.18 * p) * h], [0.5, 0.125 * h], [0.74, lerp(0.2, 0.52, p) * h], [1, ank]);
      const z = key(q, [0, -0.06 * h], [0.28, -lerp(0.32, 0.46, p) * h], [0.5, 0.25 * h], [0.74, lerp(0.42, 0.66, p) * h], [1, 0.06 * h]);
      leg(d, main, y, z, key(q, [0, 0], [0.28, 1.1], [0.5, 0.55], [0.74, -0.1], [1, 0]), 0.05, out);
      // paže proti noze, volná stranou kvůli rovnováze
      arm(out, other, lerp(0.35 * wind, -1.0, swing) * (0.5 + 0.5 * p), 0.35 + 0.45 * wind * p, -0.45);
      arm(out, main, -0.5 * wind + 0.6 * swing * (0.5 + 0.5 * p), 0.3, -0.5);
      r[BONE.CHEST * 3 + 1] = (main ? 1 : -1) * (-0.3 * wind + 0.35 * swing) * p;
      break;
    }
    case 'sideFoot': case 'thighTouch': {
      const up = key(q, [0, 0], [0.5, 1], [1, 0]), sg = main ? -1 : 1, T = main ? BONE.R_THIGH : BONE.L_THIGH;
      out.pelvisY = -0.02 * h; trunk(out, 0, -0.05 * up, 0.08 * up, 0.35 * up);
      leg(d, other, ank, 0.02, 0, 0.04, out);
      if (state === 'sideFoot') {
        // chodidlo naplocho pod míč: noha vytočená ven, holeň dovnitř
        const target = (s.height ?? 0.5) * k - 0.05 * h, open = 0.55 * up;
        leg(d, main, lerp(ank, target, up), 0.42 * h * up / Math.cos(open), 0, 0, out);
        r[T * 3 + 1] = sg * open; r[(T + 2) * 3 + 2] = sg * 0.5 * up;
      } else {
        r[T * 3] = -1.42 * up; r[(T + 1) * 3] = 1.45 * up; r[(T + 2) * 3] = 0.25 * up; r[T * 3 + 2] = sg * 0.04;
      }
      arm(out, 0, -0.15 * up, 0.2 + 0.5 * up, -0.5); arm(out, 1, -0.15 * up, 0.2 + 0.5 * up, -0.5);
      break;
    }
    case 'header': {
      const p = clamp01(s.power ?? 0.7), dip = key(q, [0, 0], [0.2, 1], [0.32, 0], [0.78, 0], [0.88, 0.7], [1, 0]);
      const air = q > 0.3 && q < 0.8 ? Math.sin(Math.PI * (q - 0.3) / 0.5) ** 0.8 : 0, jump = 0.25 * h * p * air;
      out.pelvisY = jump - 0.12 * h * dip;
      // prohnutí a švih trupem do míče
      const snap = key(q, [0.28, 0], [0.42, -1], [0.54, 1], [0.75, 0]);
      trunk(out, 0.12 * dip, 0.16 * snap, 0.16 * snap + 0.1 * dip, 0.22 * snap);
      for (const side of [0, 1]) {
        leg(d, side, ank + jump * 0.96, -0.16 * h * air * (side ? 1 : 0.5), 0.5 * air, 0.06, out);
        arm(out, side, lerp(0.5 * dip, -0.9, air), 0.25 + 0.55 * air, -0.5 - 0.7 * air);
      }
      break;
    }
    case 'vault': vaultPose(d, (s.edge ?? 0.9) * k, s.hand ? [s.hand[0] * k, s.hand[1] * k] : [0.34 * h, lerp(0.42, -0.12, clamp01((q - 0.3) / 0.3)) * h], q, h, out); break;
    case 'ledge': {
      // hrana před postavou: vzepření na rukou, noha přes hranu a stoj; počátek postavy volající zvedá na úroveň chodidel
      const edge = (s.edge ?? 1.1) * k, press = key(q, [0, 0], [0.5, 1], [1, 0]), hands = key(q, [0, 1], [0.6, 1], [0.9, 0]);
      out.pelvisY = -0.05 * h * press; out.pelvisZ = 0.05 * h * press;
      const torso = trunk(out, 0.2 * press, 0.25 * press, 0.1 * press), up = key(q, [0.25, 0], [0.6, 1], [1, 0]);
      leg(d, 0, ank, -0.08 * h * press, 0.3 * press, 0.04, out);
      leg(d, 1, ank + 0.42 * h * up, 0.3 * h * up, 0, 0.05, out);
      for (const side of [0, 1]) {
        palm(d, side, [(side ? -1 : 1) * 0.24 * h, lerp(edge, d.hipY + 0.02 * h, 1 - hands), lerp(0.3, 0.06, 1 - hands) * h], torso, out, 0.3);
        const U = side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM;
        for (let i = 0; i < 6; i++) r[U * 3 + i] *= hands;
      }
      break;
    }
    case 'keeper': {
      const sway = Math.sin(time * 3.2);
      out.pelvisY = -(0.13 + 0.01 * Math.sin(time * 6.4)) * h; out.pelvisZ = -0.06 * h;
      const torso = trunk(out, 0.2, 0.2, 0.08);
      for (const side of [0, 1]) {
        leg(d, side, ank, 0.02 * h, 0, 0.17, out);
        palm(d, side, [((side ? -0.25 : 0.25) + 0.012 * sway) * h, 0.9 * h, 0.4 * h], torso, out, 0.5);
      }
      break;
    }
    case 'keeperSave': keeperSave(d, clamp01((s.side ?? 0) * 0.5 + 0.5) * 2 - 1, Math.max(0.2, Math.min(2, s.saveHeight ?? 1)) * k, q, h, out); break;
    case 'skateboard': {
      const push = clamp01(s.push ?? 0), crouch = clamp01(s.crouch ?? 0), tuck = clamp01(s.tuck ?? 0), on = 1 - smoothstep(0, 0.18, push) * (1 - smoothstep(0.85, 1, push));
      const turn = -lerp(0.3, 1.3, on), sway = 0.03 * Math.sin(time * 1.7);
      out.pelvisY = -(0.1 + 0.2 * crouch - 0.02 * (1 - on)) * h;
      r[BONE.PELVIS * 3 + 1] = turn; r[BONE.CHEST * 3 + 1] = 0.35 * on; r[BONE.HEAD * 3 + 1] = -turn - 0.35 * on;
      trunk(out, 0, 0.16 + 0.35 * crouch + 0.12 * (1 - on), 0.1 + sway, -0.1 - 0.2 * crouch);
      // levá noha vpředu na prkně, pravá vzadu na prkně nebo se odráží od země vedle něj
      const lift = 0.2 * h * tuck; // 15–25 cm nad prknem, i točící se prkno projde pod botami
      leg(d, 0, ank + lift, 0, 0, lerp(0.05, 0.24, on), out);
      if (on > 0.999) leg(d, 1, ank + lift, 0, 0, 0.24, out);
      else {
        const u = clamp01((push - 0.12) / 0.76), z = lerp(0.32, -0.48, u) * h, off = Math.max(0, u - 0.8) * 5;
        leg(d, 1, lerp(ank - 0.1 * k + 0.16 * h * off, ank, on), z * (1 - on), 0.7 * u * (1 - on), lerp(0.06, 0.24, on), out);
      }
      arm(out, 0, -0.1 + sway, 0.75 + 0.35 * tuck - 0.25 * crouch, -0.45); arm(out, 1, 0.1 - sway, 0.7 + 0.35 * tuck - 0.25 * crouch, -0.55);
      break;
    }
    case 'dribbleFeet': {
      idlePose(d, time, stand);
      if (moving > 0) blendPose(stand, gaitPose(d, step, gait, out), moving, out);
      else { out.pelvisY = stand.pelvisY; out.pelvisZ = stand.pelvisZ; r.set(stand.rot); }
      // pohled na míč u nohou, ramena dopředu a paže od těla
      r[BONE.CHEST * 3] += 0.14; r[BONE.HEAD * 3] += 0.32;
      r[BONE.L_UPPER_ARM * 3 + 2] += 0.32; r[BONE.R_UPPER_ARM * 3 + 2] -= 0.32;
      break;
    }
    case 'defend': {
      // nízký postoj čelem k soupeři; při pohybu drobné kroky
      const w = time * 9;
      out.pelvisY = -0.12 * h; out.pelvisZ = -0.05 * h;
      trunk(out, 0.18, 0.2, 0.06);
      for (const side of [0, 1]) {
        const c = Math.sin(w + side * Math.PI);
        leg(d, side, ank + 0.05 * h * Math.max(0, c) * moving, (side ? -0.1 : 0.12) * h + 0.07 * h * Math.cos(w + side * Math.PI) * moving, 0, 0.15, out);
        arm(out, side, -0.35 + 0.05 * Math.sin(w + side), 0.6, -0.75);
      }
      break;
    }
    case 'celebrate': {
      const beat = time * TAU * 0.9, w = Math.abs(Math.sin(beat)), hop = 0.14 * h * w, land = 0.05 * h * (1 - w);
      out.pelvisY = hop - land;
      trunk(out, 0, -0.06, -0.1, -0.18);
      for (const side of [0, 1]) {
        leg(d, side, ank + hop * 0.97, -0.1 * h * w * (side ? 1 : 0.4), 0.45 * w, 0.07, out);
        arm(out, side, -2.65 + 0.18 * Math.sin(beat * 2 + side), 0.32, -0.35 - 0.15 * w);
      }
      break;
    }
    case 'dejected': {
      const breath = 0.02 * Math.sin(time * 2.4);
      out.pelvisY = -0.06 * h; out.pelvisZ = -0.16 * h;
      const torso = trunk(out, 0.42, 0.36 + breath, 0.2, 0.4);
      for (const side of [0, 1]) {
        leg(d, side, ank, 0.02 * h, 0, 0.09, out);
        palm(d, side, [(side ? -1 : 1) * (d.hipX + 0.035 * h), d.kneeY + 0.1 * h, 0.13 * h], torso, out, 0.5);
      }
      break;
    }
  }
  return out;
}

/** Zákrok brankáře: tělo se skloní na stranu jen tak, aby obě dlaně dosáhly k míči; nízký míč = pád na bok. */
function keeperSave(d: AvatarDims, side: number, height: number, q: number, h: number, out: PoseOut): void {
  const r = out.rot, go = key(q, [0, 0], [0.5, 1], [0.8, 1], [1, 0]), far = smoothstep(0.15, 1, Math.abs(side)), low = 1 - smoothstep(0.3, 1.3, height / h);
  const roll = -side * (0.9 + 0.45 * low) * go * far;
  // střeh, z něj odraz a natažení; u nízkého míče klesnou boky
  out.pelvisY = lerp(-0.13 * h, lerp(0.26, -0.52, low) * h * far - 0.3 * h * low * (1 - far), go); out.pelvisZ = -0.05 * h * (1 - go);
  const lean = lerp(0.2, 0.05 + 0.55 * low * (1 - far), go);
  r[BONE.PELVIS * 3 + 2] = roll; r[BONE.SPINE * 3] = lean; r[BONE.CHEST * 3] = lean * 0.6; r[BONE.HEAD * 3] = -lean;
  const hip = d.hipY + out.pelvisY, c = Math.cos(roll), sn = Math.sin(roll);
  for (const i of [0, 1]) {
    const s = i ? -1 : 1, T = i ? BONE.R_THIGH : BONE.L_THIGH, near = side * s > 0;
    // cíl v soustavě pánve (otočené o náklon kolem osy dopředu)
    const x = lerp(0.25 * s * h, side * 1.05 * h + 0.09 * s * h, go), y = lerp(0.9 * h, height, go) - hip, z = lerp(0.4, 0.3, go) * h;
    const at: [number, number, number] = [x * c + y * sn, d.hipY - x * sn + y * c, z];
    const sh = shoulderPos(d, 0, out.pelvisZ, 0, lean, lean * 0.6);
    armToGrip(d, i, [s * d.shoulderX, sh[0], sh[1]], at, lean * 1.6, -1, out, 0, 0.3);
    // bližší noha se krčí, vzdálenější je po odrazu natažená; k zemi jde jen tak daleko, aby se do ní nezabořila
    const full = d.hipY - d.ankleY, away = lerp(0.17, near ? 0.25 : 0.12, go * far), down = Math.cos(roll + s * away);
    const free = full * lerp(1, near ? 0.72 : 0.99, go * far), floor = (hip + s * d.hipX * sn - d.ankleY) / Math.max(0.05, down);
    const reach = Math.max(0.3 * full, down > 0.05 ? Math.min(free, floor) : free);
    legTo(d, i, 0, 0, -reach * 0.97, (near ? 0.24 : 0.02) * h * go * far + 0.05 * h * (1 - go), lerp(0, 0.4, go * far), 0, out);
    r[T * 3 + 2] = s * away; r[(T + 2) * 3 + 2] = -s * away * (1 - go);
  }
}
