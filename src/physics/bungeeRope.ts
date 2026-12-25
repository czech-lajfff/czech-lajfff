/** A single elastic-cord segment without Three.js, Rapier, or game state (#239). */
export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface BungeeState {
  /** Harness attachment position, in metres. */
  position: Vec3Like;
  /** Velocity, in metres per second. */
  velocity: Vec3Like;
}

export interface BungeeRig {
  massKg: number;
  restLength: number;
  stiffness: number;
  damping: number;
  gravity: number;
}

export interface BungeeLoad {
  distance: number;
  extension: number;
  radialSpeed: number;
  tension: number;
}

export const BUNGEE_GRAVITY = 9.81;
/** Extension divided by rest length; at the target maximum, total cord length is about 3.6× its rest length. */
export const BUNGEE_EXTENSION_RATIO = 2.6;
/** Damping ratio tuned for four to five visible, progressively smaller rebounds. */
export const BUNGEE_DAMPING_RATIO = 0.08;

/**
 * Equivalent stiffness for the selected mass. It preserves the target extension ratio for different
 * jumper weights, as an operator would when selecting a weight-matched cord configuration.
 *
 * Derived from the energy balance at the bottom of the fall: m g (L₀ + x) = ½ k x²,
 * where x = extensionRatio · L₀. `extensionRatio` is the added stretch, not total cord length.
 */
export function bungeeStiffness(massKg: number, restLength: number, extensionRatio = BUNGEE_EXTENSION_RATIO, gravity = BUNGEE_GRAVITY): number {
  if (!(massKg > 0) || !(restLength > 0) || !(extensionRatio > 0) || !(gravity > 0)) {
    throw new RangeError('Mass, rest length, extension ratio, and gravity must be positive.');
  }
  return (2 * massKg * gravity * (1 + extensionRatio)) / (extensionRatio * extensionRatio * restLength);
}

/** Viscous damping from stiffness and mass: c = 2 ζ √(km) [N·s/m]. */
export function bungeeDamping(massKg: number, stiffness: number, dampingRatio = BUNGEE_DAMPING_RATIO): number {
  if (!(massKg > 0) || !(stiffness > 0) || !(dampingRatio >= 0)) {
    throw new RangeError('Mass and stiffness must be positive and damping ratio non-negative.');
  }
  return 2 * dampingRatio * Math.sqrt(massKg * stiffness);
}

export function bungeeRig(massKg: number, restLength: number, extensionRatio = BUNGEE_EXTENSION_RATIO, dampingRatio = BUNGEE_DAMPING_RATIO): BungeeRig {
  const stiffness = bungeeStiffness(massKg, restLength, extensionRatio);
  return { massKg, restLength, stiffness, damping: bungeeDamping(massKg, stiffness, dampingRatio), gravity: BUNGEE_GRAVITY };
}

/** Radial cord load; a tension-only cord cannot push when compressed. */
export function bungeeLoad(state: BungeeState, anchor: Vec3Like, rig: BungeeRig): BungeeLoad {
  const dx = state.position.x - anchor.x, dy = state.position.y - anchor.y, dz = state.position.z - anchor.z;
  const distance = Math.hypot(dx, dy, dz);
  const extension = Math.max(0, distance - rig.restLength);
  if (extension <= 0 || distance <= 1e-8) return { distance, extension: 0, radialSpeed: 0, tension: 0 };
  const ux = dx / distance, uy = dy / distance, uz = dz / distance;
  const radialSpeed = state.velocity.x * ux + state.velocity.y * uy + state.velocity.z * uz;
  // Kelvin–Voigt model in tension only; rebound damping must never create a compressive impulse.
  const tension = Math.max(0, rig.stiffness * extension + rig.damping * radialSpeed);
  return { distance, extension, radialSpeed, tension };
}

/** One semi-implicit step. The caller owns the clock; the game limits frame delta to 50 ms. */
export function stepBungee(state: BungeeState, anchor: Vec3Like, rig: BungeeRig, dt: number, drive: Vec3Like = { x: 0, y: 0, z: 0 }): BungeeState {
  if (!(dt > 0)) return { position: { ...state.position }, velocity: { ...state.velocity } };
  const load = bungeeLoad(state, anchor, rig);
  let ax = drive.x, ay = drive.y - rig.gravity, az = drive.z;
  if (load.tension > 0 && load.distance > 1e-8) {
    const q = load.tension / (rig.massKg * load.distance);
    ax -= (state.position.x - anchor.x) * q;
    ay -= (state.position.y - anchor.y) * q;
    az -= (state.position.z - anchor.z) * q;
  }
  // Semi-implicit Euler remains stable through brief frame-rate drops and loses less energy than explicit Euler.
  const velocity = { x: state.velocity.x + ax * dt, y: state.velocity.y + ay * dt, z: state.velocity.z + az * dt };
  const position = { x: state.position.x + velocity.x * dt, y: state.position.y + velocity.y * dt, z: state.position.z + velocity.z * dt };
  return { position, velocity };
}
