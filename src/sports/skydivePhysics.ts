// Kinematický seskok, metry a sekundy. Souřadnice x na východ, z na jih, heading 0 = jih.
export const JUMP_STEP = 1 / 60;
export const MIN_EXIT_HEIGHT = 150;
export const MIN_OPEN_HEIGHT = 25;
export const EXIT_RADIUS = 750;
export const TARGET_RADIUS = 20;
// USPA SIM D: ~120 mph v stabilním pádu na břiše; SIM E: příklad 1000 ft/min pod vrchlíkem.
export const FREEFALL_SPEED = 120 * 0.44704;
export const CANOPY_SINK = 1000 * 0.3048 / 60;
const CANOPY_SPEED = 11;
const BRAKE_SPEED = 5;

export interface JumpState {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  heading: number;
  elapsed: number;
  /** záporné = zabalený, jinak doba od otevření */
  openFor: number;
}

export interface JumpInput {
  /** −1 vlevo, +1 vpravo */
  turn: number;
  /** v pádu −1 zpomalit ve směru letu, +1 naklonit tělo dopředu */
  track: number;
  brake: number;
  open: boolean;
}

export interface JumpAir {
  wx: number; wz: number;
  height: number;
}

export const jumpWeatherOk = (thunder: boolean, wind: number, gust: number): boolean =>
  !thunder && wind <= 10 && gust <= 14;

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const damp = (x: number, target: number, rate: number) => target + (x - target) * Math.exp(-rate * JUMP_STEP);
export const headingDelta = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Jeden pevný krok, bez závislosti na scéně nebo čase vykreslování. Vítr je rychlost vzduchu vůči zemi. */
export function stepJump(s: JumpState, i: JumpInput, a: JumpAir): JumpState {
  let openFor = s.openFor;
  if (openFor < 0 && i.open && a.height >= MIN_OPEN_HEIGHT && s.elapsed >= 0.4) openFor = 0;
  const open = openFor >= 0;
  const turn = clamp(i.turn, -1, 1), brake = clamp(i.brake, 0, 1);
  // Pravá strana při heading = 0 míří k západu (−x); kladná rotace kolem Y stáčí naopak doleva.
  const heading = s.heading - turn * (open ? 0.95 : 1.65) * JUMP_STEP;
  const speed = open ? CANOPY_SPEED - (CANOPY_SPEED - BRAKE_SPEED) * brake : 3 + 9 * clamp(i.track, -1, 1);
  const coupling = open ? 1 : 0.35;
  const vx = damp(s.vx, Math.sin(heading) * speed + a.wx * coupling, open ? 3.2 : 1.2);
  const vz = damp(s.vz, Math.cos(heading) * speed + a.wz * coupling, open ? 3.2 : 1.2);
  const vy = open
    ? damp(s.vy, -CANOPY_SINK + 1.4 * brake, 3.8)
    // Kvadratický odpor roste k rovnováze s gravitací (na rozdíl od okamžitého nastavení koncové rychlosti).
    : s.vy - 9.81 * (1 + s.vy * Math.abs(s.vy) / FREEFALL_SPEED ** 2) * JUMP_STEP;
  return {
    x: s.x + vx * JUMP_STEP, y: s.y + vy * JUMP_STEP, z: s.z + vz * JUMP_STEP,
    vx, vy, vz, heading, elapsed: s.elapsed + JUMP_STEP, openFor: open ? openFor + JUMP_STEP : -1,
  };
}

/** Herní instruktor míří na cíl, kompenzuje boční vítr a ubírá dopřednou rychlost při krátkém přiblížení. */
export function tandemInput(s: JumpState, a: JumpAir, dx: number, dz: number, targetHeight: number): JumpInput {
  const fall = s.openFor < 0;
  const seconds = Math.max(0.35, targetHeight / CANOPY_SINK);
  const x = dx / seconds - a.wx, z = dz / seconds - a.wz;
  const heading = Math.atan2(x, z);
  const turn = clamp(-headingDelta(s.heading, heading) * 2.8, -1, 1);
  // Brzdy mění rychlost i klesání. Nastaví se podle potřebného klouzavého poměru, ne teleportem.
  const approach = Math.hypot(x, z);
  const denominator = CANOPY_SPEED - BRAKE_SPEED - 1.4 * approach / CANOPY_SINK;
  const brake = approach >= CANOPY_SPEED ? 0 : clamp((CANOPY_SPEED - approach) / denominator, 0, 1);
  return { turn, track: 0, brake, open: fall && (s.elapsed >= 2.2 || a.height <= 90) };
}

export const controlledTouchdown = (s: JumpState): boolean =>
  s.openFor >= 0.8 && s.vy >= -7 && Math.hypot(s.vx, s.vz) <= 19;
