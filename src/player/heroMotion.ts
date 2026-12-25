/** Fyzika první hratelné ukázky Péráka; hodnoty jsou pevné a nezávislé na FPS. */
export const HERO_CHARGE_SECONDS = 1.05;
export const HERO_SOFT_DROP_METRES = 8;
export const HERO_GRAVITY = 19.6;

export interface SpringCharge {
  charging: boolean;
  seconds: number;
}

export type SpringEdge = 'press' | 'release' | 'cancel';

export interface SpringStep {
  state: SpringCharge;
  /** Délka držení při platném puštění; null znamená bez odrazu. */
  jump: number | null;
}

/**
 * Zpracuje hrany mezerníku v pořadí a nabití v pevném simulačním kroku. Stisk i puštění mezi snímky
 * proto vytvoří jediný krátký odraz; zrušení vstupu nikdy nepředstírá puštění.
 */
export function stepSpringCharge(state: SpringCharge, edges: readonly SpringEdge[], held: boolean, dt: number, grounded: boolean): SpringStep {
  let charging = state.charging, seconds = state.seconds, jump: number | null = null;
  let cancelled = false;
  for (const edge of edges) {
    if (edge === 'cancel') { charging = false; seconds = 0; cancelled = true; continue; }
    if (edge === 'press' && grounded && !charging) { charging = true; seconds = 0; cancelled = false; }
    if (edge === 'release' && grounded && !cancelled) {
      // Puštění samo o sobě stačí i tehdy, když krátký stisk proběhl celý mezi dvěma simulačními kroky.
      jump = charging ? seconds : 0;
      charging = false; seconds = 0;
    }
  }
  if (!grounded) { charging = false; seconds = 0; }
  else {
    // Stav držené klávesy je záložní cesta pro prohlížeče, které sdruží keydown/key-up do jednoho snímku.
    if (held && !charging) { charging = true; seconds = 0; }
    if (charging && held) seconds = Math.min(HERO_CHARGE_SECONDS, seconds + Math.max(0, dt));
    else if (charging && !cancelled && jump === null) { jump = seconds; charging = false; seconds = 0; }
  }
  return { state: { charging, seconds }, jump };
}

export interface SpringImpulse { x: number; y: number; z: number }

/** Silný, ale konečný odraz pružin: krátké 1,7 m; plné nabití překoná zhruba 5,5 m a 15m ulici. */
export function springImpulse(heldSeconds: number, heading: number): SpringImpulse {
  const charge = Math.max(0, Math.min(1, heldSeconds / HERO_CHARGE_SECONDS));
  const forward = 8.5 + 5.5 * charge;
  return { x: Math.sin(heading) * forward, y: 8.2 + 6.5 * charge, z: Math.cos(heading) * forward };
}

/** Pružiny bezpečně tlumí běžný seskok, nikoli pád z věže či jiný dlouhý pád. */
export function springLandingSafe(launchY: number, landingY: number): boolean {
  return Number.isFinite(launchY + landingY) && launchY - landingY <= HERO_SOFT_DROP_METRES;
}

export interface GlideVelocity { x: number; y: number; z: number; heading: number }
export interface GlideWind { x: number; z: number; speed: number }

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/**
 * Kabát přemění část rychlosti na vztlak: sestup se ustálí na ~2,3 m/s, nikdy se nezmění v let vzhůru.
 * Směr a rychlost větru jsou okamžité hodnoty počasí (Weather.windNow / windDir z city/wind.ts).
 */
export function glideStep(v: GlideVelocity, steer: number, wind: GlideWind, charge: number, dt: number): GlideVelocity {
  const step = Math.max(0, dt), factor = clamp(charge, 0, 1);
  if (!(step > 0)) return { x: v.x, y: v.y, z: v.z, heading: v.heading };
  const heading = v.heading + clamp(steer, -1, 1) * 1.15 * step;
  const windSpeed = clamp(wind.speed, 0, 24) * 0.55;
  const airspeed = 11 + factor * 3;
  const tx = Math.sin(heading) * airspeed + wind.x * windSpeed;
  const tz = Math.cos(heading) * airspeed + wind.z * windSpeed;
  const response = 1 - Math.exp(-2.2 * step);
  const vy = Math.min(-0.65, v.y) + (-2.3 - Math.min(-0.65, v.y)) * (1 - Math.exp(-5 * step));
  return { x: v.x + (tx - v.x) * response, y: vy, z: v.z + (tz - v.z) * response, heading };
}
