// Póza hráče zápasu z toho, co zrovna dělá v simulaci: dav i vedená postava ze stejného rozhodnutí.
import type { PersonState } from '../../people/rig';
import { saveAmp, STATE } from '../../people/rig';
import type { SportPose, SportState } from '../../player/sportPose';
import { clamp, type Athlete } from './matchTypes';

/** Dotyk s míčem má póza v polovině; simulace o něm rozhodne naráz, pohyb proto začíná těsně před ním. */
const TOUCH = 0.42, DIVE = 0.24;
const REACH = 1.05;

/** Co vidí póza kolem hráče. */
export interface MoveView {
  /** vede míč */ owner: boolean;
  /** soupeř s míčem je blízko před ním */ pressing: boolean;
  /** 0–1 nápřah k ráně, null = nenapřahuje */ windup: number | null;
}
export interface Move { state: SportState; phase: number; pose: SportPose }

/** Kam vedle sebe hráč sahá: 1 = na dosah vlevo, −1 = na dosah vpravo. */
export function sideOf(a: Pick<Athlete, 'x' | 'z' | 'heading'>, x: number, z: number): number {
  return clamp(((x - a.x) * Math.cos(a.heading) - (z - a.z) * Math.sin(a.heading)) / REACH, -1, 1);
}

/** null = obyčejná chůze, běh nebo stoj */
export function matchMove(a: Athlete, v: MoveView): Move | null {
  const done = a.gestureTotal > 0 ? clamp(1 - a.gestureLeft / a.gestureTotal, 0, 1) : 1, phase = TOUCH + (1 - TOUCH) * done;
  const foot = a.touch.side > 0.1 ? 'left' : 'right';
  switch (a.gesture) {
    case 'kick':
      if (a.touch.y < 0.28) return { state: 'kick', phase, pose: { power: a.touch.power, foot } };
      return a.touch.y < 0.75 ? { state: 'sideFoot', phase, pose: { height: clamp(a.touch.y, 0.4, 0.6), foot } } : { state: 'thighTouch', phase, pose: { foot } };
    case 'header': return { state: 'header', phase, pose: { power: a.touch.power } };
    case 'save': return { state: 'keeperSave', phase: DIVE + (1 - DIVE) * done, pose: { side: a.touch.side, saveHeight: clamp(a.touch.y, 0.2, 2) } };
    // Radost i smutek jsou pózy na místě, v běhu by nohy klouzaly.
    case 'cheer': if (a.speed < 0.4) return { state: 'celebrate', phase: 0, pose: {} }; break;
    case 'sad': if (a.speed < 0.4) return { state: 'dejected', phase: 0, pose: {} }; break;
  }
  if (v.windup !== null && a.speed < 1) return { state: 'kick', phase: 0.28 * clamp(v.windup * 2.5, 0, 1), pose: { power: v.windup, foot } };
  if (a.keeper && !v.owner) return { state: a.speed > 0.3 ? 'defend' : 'keeper', phase: 0, pose: {} };
  if (v.owner && a.speed > 0.8) return { state: 'dribbleFeet', phase: 0, pose: {} };
  if (v.pressing && a.speed < 1.6) return { state: 'defend', phase: 0, pose: {} };
  return null;
}

const CROWD: Partial<Record<SportState, PersonState>> = {
  kick: STATE.KICK, sideFoot: STATE.SIDEFOOT, header: STATE.HEADER, thighTouch: STATE.THIGH, keeper: STATE.KEEPER, keeperSave: STATE.SAVE,
  dribbleFeet: STATE.DRIBBLE, defend: STATE.DEFEND, celebrate: STATE.CHEER, dejected: STATE.DEJECTED,
};
/** Stejný pohyb pro postavu ve sdílené dávce; `gait` null = fáze kroku zůstává podle ujeté dráhy. */
export function crowdMove(a: Athlete, m: Move | null): { state: PersonState; gait: number | null; amp: number } {
  const walk = Math.min(1, a.speed / 1.4);
  if (!m) return { state: a.speed > 2.6 ? STATE.RUN : a.speed > 0.25 ? STATE.WALK : STATE.WAIT, gait: null, amp: walk };
  const state = CROWD[m.state] ?? STATE.WAIT;
  switch (m.state) {
    case 'kick': case 'header': return { state, gait: m.phase, amp: m.pose.power ?? 0.7 };
    case 'sideFoot': return { state, gait: m.phase, amp: ((m.pose.height ?? 0.5) - 0.4) / 0.2 };
    case 'thighTouch': return { state, gait: m.phase, amp: 1 };
    case 'keeperSave': return { state, gait: m.phase, amp: saveAmp(m.pose.side ?? 0, m.pose.saveHeight ?? 1) };
    default: return { state, gait: null, amp: walk };
  }
}
/** Jednorázový pohyb musí naskočit hned, jinak by dotyk zmizel v prolnutí. */
export const isStrike = (state: PersonState): boolean => state === STATE.KICK || state === STATE.SIDEFOOT || state === STATE.HEADER || state === STATE.THIGH || state === STATE.SAVE;
