/** Odezva kamery na náraz a dopad: krátké natočení, které samo odezní, a dosednutí v kolenou. Bez three.js. */

export interface ShakeState {
  /** 0–1, síla doznívajícího otřesu */
  trauma: number;
  /** čas šumu (s) */
  time: number;
  /** pokles kamery po dopadu (m) a jeho rychlost */
  dip: number;
  dipSpeed: number;
}
export interface ShakePose { yaw: number; pitch: number; roll: number; dip: number }

export const restShake = (): ShakeState => ({ trauma: 0, time: 0, dip: 0, dipSpeed: 0 });

/** Náraz pod 1,5 m/s (parkování) je bez otřesu, od 16 m/s (asi 58 km/h) je otřes plný. */
export const impactStrength = (speed: number): number => Math.max(0, Math.min(1, (Math.abs(speed) - 1.5) / 14.5));
/** Rychlost dopadu z výšky (m/s). */
export const fallSpeed = (height: number): number => Math.sqrt(2 * 9.81 * Math.max(0, height));

const DECAY = 1.9, MAX_ANGLE = 0.035;
/** dosednutí: tlumená pružina, která se z největšího dopadu vrátí asi za 0,4 s */
const SPRING = 13, DIP_MAX = 0.16;

export const hit = (state: ShakeState, strength: number): ShakeState => ({ ...state, trauma: Math.max(state.trauma, Math.min(1, strength)) });

/** Běžný doskok kameru jen lehce zhoupne; otřes přidá až tvrdý dopad (nad 6 m/s, asi 1,8 m). */
export function land(state: ShakeState, speed: number): ShakeState {
  const dipSpeed = state.dipSpeed + Math.min(speed, 12) * 0.3;
  return hit({ ...state, dipSpeed }, Math.max(0, Math.min(0.8, (speed - 6) / 10)));
}

export function stepShake(state: ShakeState, dt: number): ShakeState {
  // kriticky tlumená pružina přesně podle vzorce, aby nezávisela na délce snímku
  const b = state.dipSpeed + SPRING * state.dip, e = Math.exp(-SPRING * dt);
  const dip = (state.dip + b * dt) * e, dipSpeed = (b - SPRING * (state.dip + b * dt)) * e;
  const quiet = Math.abs(dip) < 1e-4 && Math.abs(dipSpeed) < 1e-3;
  const trauma = Math.max(0, state.trauma - DECAY * dt);
  return { trauma, time: trauma > 0 ? state.time + dt : 0, dip: quiet ? 0 : dip, dipSpeed: quiet ? 0 : dipSpeed };
}

/** Natočení a pokles pro vykreslení. Druhá mocnina drží malé nárazy jemné a konec hladký. */
export function shakePose(state: ShakeState): ShakePose {
  const a = state.trauma ** 2 * MAX_ANGLE, t = state.time;
  return {
    pitch: a * (Math.sin(t * 47) * 0.6 + Math.sin(t * 71 + 1.3) * 0.4),
    yaw: a * (Math.sin(t * 41 + 2.1) * 0.6 + Math.sin(t * 67) * 0.4) * 0.7,
    roll: a * Math.sin(t * 37 + 0.7) * 0.8,
    dip: Math.min(DIP_MAX, Math.max(0, state.dip)),
  };
}
