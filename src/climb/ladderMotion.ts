// Pohyb po žebříku a okapu (#1127): čistá logika, pevný krok, nezávislé na FPS.
import { angleDiff } from '../core/util';
import type { ClimbPoseTargets } from '../player/avatarPose';
import type { Climbable } from './climbPlan';

/** Rychlosti v m/s: po žebříku asi dvě příčky za sekundu, po okapu zhruba polovina. */
export const CLIMB_SPEED = { ladder: 0.55, scaffold: 0.55, pipe: 0.32 } as const;
export const SLIDE_SPEED = { ladder: 1.5, scaffold: 1.5, pipe: 2 } as const;
/** Úchop na okapu: ubývá i při visu; na žebříku se nohy opřou a síly neubývá. */
const DRAIN_MOVE = 1.6, DRAIN_HOLD = 1.1;
export const TOP_OUT_SECONDS = 1.1;
/** Vzdálenost těla (kořene postavy) od líce zdi nebo konstrukce. */
export const BODY_GAP = 0.5;
/** rozteč příček a jejich odsazení od líce zdi (stejné v modelu) */
export const RUNG = 0.3, RUNG_Z = 0.14;
const STRIDE = RUNG * 2;
/** Nejvyšší odklon kamery od směru ke zdi při úchopu: dál by ji nejkratší rameno zasunulo do zdi nebo do vnitřního rohu. */
const CAMERA_SWING = 0.6;
const STEP = 1 / 60;

export interface LadderState {
  /** výška nohou */
  y: number;
  /** 0–100, jen okap */
  grip: number;
  phase: 'climb' | 'top' | 'slip' | 'ground';
  /** průběh výlezu 0–1 */
  t: number;
  carry: number;
}

/** Natočení kamery při úchopu: zůstane, jen kameru stojící u zdi přesune na volnou stranu. */
export function grabYaw(yaw: number, wall: number): number {
  const off = angleDiff(wall, yaw);
  return Math.abs(off) <= CAMERA_SWING ? yaw : wall + Math.sign(off) * CAMERA_SWING;
}

export function beginLadder(c: Climbable, y: number): LadderState {
  return { y: Math.max(c.ground + 0.15, Math.min(y + 0.15, c.top - 1.05)), grip: 100, phase: 'climb', t: 0, carry: 0 };
}

/** `move` 1 nahoru, −1 dolů, 0 stojí; `fast` = sjezd při pohybu dolů. */
export function stepLadder(s: LadderState, c: Climbable, dt: number, move: number, fast: boolean): LadderState {
  if (!(dt > 0)) return s;
  const out = { ...s, carry: s.carry + Math.min(dt, 0.25) };
  while (out.carry >= STEP - 1e-9 && out.phase !== 'slip' && out.phase !== 'ground') {
    out.carry -= STEP;
    if (out.phase === 'top') { out.t = Math.min(1, out.t + STEP / TOP_OUT_SECONDS); if (out.t === 1) break; continue; }
    const v = move < 0 && fast ? -SLIDE_SPEED[c.kind] : Math.sign(move) * CLIMB_SPEED[c.kind];
    out.y += v * STEP;
    if (c.kind === 'pipe') out.grip = Math.max(0, out.grip - (v ? DRAIN_MOVE : DRAIN_HOLD) * STEP);
    if (out.y <= c.ground + 0.02) { out.y = c.ground; out.phase = 'ground'; }
    else if (out.y >= c.top - 1.0) { out.y = c.top - 1.0; if (move > 0) out.phase = 'top'; }
    if (out.phase === 'climb' && out.grip <= 0) out.phase = 'slip';
  }
  return out;
}

/** Podlaha lešení, na kterou se dá z žebříku přestoupit. */
export function deckNear(c: Climbable, y: number): number | undefined {
  return c.decks?.find((d) => Math.abs(d - y) < 0.45);
}

/** Končetina drží příčku (násobek 0,6 m + `off`), v druhé půli kroku se přesune o dvě výš; výsledek je vůči nohám. */
function rung(y: number, reach: number, off: number): number {
  const u = (y + reach - off) / STRIDE, f = u - Math.floor(u), s = Math.max(0, f * 2 - 1);
  return reach + (s * s * (3 - 2 * s) - f) * STRIDE;
}

/** Cíle rukou a nohou v rovině Y/Z postavy (dělené jejím měřítkem); `y` = výška nohou nad patou žebříku. */
export function ladderPose(y: number, kind: Climbable['kind'], scale: number): ClimbPoseTargets {
  const hand = (BODY_GAP - RUNG_Z) / scale, foot = (BODY_GAP - RUNG_Z + (kind === 'pipe' ? 0.04 : -0.03)) / scale;
  // Souběžně jde vždy ruka s protější nohou.
  return {
    // Rouru svírají ruce i chodidla u osy těla, příčky v šíři ramen.
    ...(kind === 'pipe' ? { width: 0 } : {}),
    leftHand: [rung(y, 1.8, 0) / scale, hand], rightHand: [rung(y, 1.8, RUNG) / scale, hand],
    leftFoot: [rung(y, RUNG, 0) / scale, foot], rightFoot: [rung(y, RUNG, RUNG) / scale, foot],
  };
}
