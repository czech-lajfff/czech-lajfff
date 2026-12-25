/** Kamera za jízdy: odstup, zorný úhel a předstih podle pohybu vozidla. Čistá logika bez three.js. */

export interface DriveState {
  /** o kolik metrů se kamera oddálí */
  distance: number;
  /** o kolik stupňů se rozšíří zorný úhel */
  fov: number;
  /** pohled do zatáčky (rad, kladný doleva jako yaw) */
  lead: number;
  /** náhrada za zpoždění pohledu v zatáčce (rad); drží krok s volantem, jinak by se po srovnání kamera zhoupla */
  lag: number;
  /** 0 = jízda vpřed, 1 = couvání */
  reverse: number;
}
export interface DriveInput {
  /** rychlost ve směru přídě (m/s), záporná při couvání */
  speed: number;
  /** rychlost otáčení vozidla (rad/s) */
  turn: number;
  /** základní odstup kamery (m) */
  base: number;
  /** pohled z kabiny */
  cabin: boolean;
  /** omezený pohyb: odstup, zorný úhel ani směr se nemění */
  reduced: boolean;
}

export const restDrive = (): DriveState => ({ distance: 0, fov: 0, lead: 0, lag: 0, reverse: 0 });

/** Rychlost, od níž kamera reaguje, a rychlost plného účinku (m/s): asi 25 a 125 km/h. */
const SLOW = 7, FAST = 35;
export const DRIVE_FOV = 7;
const CABIN_FOV = 3;
/** nejvyšší přidaný odstup jako podíl základního */
const STRETCH = 0.2;
/** pohled dohání příď rychlostí `FOLLOW_TURN`; o kolik sekund zatáčky nahlédne napřed a nejvýš o kolik (rad) */
export const FOLLOW_TURN = 2.5;
const LEAD_TIME = 0.18, LEAD_MAX = 0.14;
/** vyhlazení rychlosti otáčení vozidla (1/s) */
const TURN_RATE = 14;
/** couvání: kamera se oddálí a zvedne, směr pohledu nechá být */
const REVERSE_DISTANCE = 0.22;
export const REVERSE_PITCH = 0.16;

const smooth = (value: number, from: number, to: number): number => {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Vyhlazená rychlost otáčení vozidla z přírůstku směru přídě `delta` (rad). */
export function stepTurn(rate: number, delta: number, dt: number): number {
  return rate + (Math.max(-3, Math.min(3, delta / dt)) - rate) * (1 - Math.exp(-TURN_RATE * dt));
}

export function stepDrive(state: DriveState, input: DriveInput, dt: number): DriveState {
  if (input.reduced) return restDrive();
  const ease = (from: number, to: number, rate: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
  const fast = smooth(input.speed, SLOW, FAST);
  // krátké cuknutí vzad při parkování pohled nezvedne
  const backing = smooth(-input.speed, 0.6, 2);
  const turn = input.cabin || input.speed < 0 ? 0 : input.turn * smooth(input.speed, 1, 6);
  const lead = Math.max(-LEAD_MAX, Math.min(LEAD_MAX, turn * LEAD_TIME));
  return {
    distance: ease(state.distance, input.cabin ? 0 : input.base * (STRETCH * fast + REVERSE_DISTANCE * state.reverse), 1.8),
    fov: ease(state.fov, (input.cabin ? CABIN_FOV : DRIVE_FOV) * fast, 1.8),
    // ze zatáčky se pohled vrací rychleji, než do ní nahlíží
    lead: ease(state.lead, lead, Math.abs(lead) < Math.abs(state.lead) ? 9 : 4),
    lag: turn / FOLLOW_TURN,
    reverse: ease(state.reverse, input.cabin ? 0 : backing, 2.2),
  };
}

/** Jak silně se pohled srovnává za vozidlo: po myši se vrací postupně a u stojícího vozidla zůstane, kam se hráč dívá. */
export function followStrength(idle: number, speed: number): number {
  return smooth(idle, 1.2, 1.9) * smooth(Math.abs(speed), 0.3, 2.5);
}

/** Zbytek přechodu mezi chůzí a vozidlem: 1 na začátku, 0 po `BOARD_TIME`, bez škubnutí na obou koncích. */
export const BOARD_TIME = 0.7;
export const boardBlend = (time: number): number => 1 - smooth(time, 0, BOARD_TIME);
