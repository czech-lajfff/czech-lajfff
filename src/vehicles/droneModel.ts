/** Stabilizovaný herní model; vzdálenosti v metrech, čas v sekundách. */
export interface DroneVector { x: number; y: number; z: number }
export interface DroneState { position: DroneVector; velocity: DroneVector; yaw: number; pitch: number; roll: number; hold: DroneVector }
export interface DroneInput { forward: number; right: number; vertical: number; yaw: number; wind: DroneVector; /** násobek vodorovné rychlosti a zrychlení (sportovní režim) */ scale?: number }
export const DRONE_LIMITS = { horizontal: 8, up: 3, down: 2, acceleration: 4, braking: 5, yaw: Math.PI / 2, tilt: Math.PI / 6 } as const;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Number.isFinite(x) ? x : 0));
const approach = (a: number, b: number, step: number) => a + clamp(b - a, -step, step);
export function createDroneState(position: DroneVector): DroneState {
  return { position: { ...position }, velocity: { x: 0, y: 0, z: 0 }, hold: { ...position }, yaw: 0, pitch: 0, roll: 0 };
}
/** Vnitřní pevný krok omezuje citlivost na dělení času; dlouhý interval je omezen na sekundu. */
export function stepDrone(state: DroneState, input: DroneInput, dt: number): DroneState {
  const s: DroneState = { ...state, position: { ...state.position }, velocity: { ...state.velocity }, hold: { ...state.hold } };
  const duration = clamp(dt, 0, 1); if (!duration) return s;
  const count = Math.ceil(duration * 120), h = duration / count;
  const f = clamp(input.forward, -1, 1), r = clamp(input.right, -1, 1), u = clamp(input.vertical, -1, 1);
  const wind = { x: clamp(input.wind.x, -100, 100), z: clamp(input.wind.z, -100, 100) };
  const scale = clamp(input.scale ?? 1, 0.1, 3), top = DRONE_LIMITS.horizontal * scale, brake = DRONE_LIMITS.braking * Math.max(1, scale);
  for (let i = 0; i < count; i++) {
    // Forward is local +Z; positive right and yaw turn toward local -X.
    s.yaw -= clamp(input.yaw, -1, 1) * DRONE_LIMITS.yaw * h;
    const len = Math.max(1, Math.hypot(f, r)), sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
    const moving = Math.hypot(f, r) > 0.001;
    if (moving || Math.hypot(s.velocity.x, s.velocity.z) > 0.05) { s.hold.x = s.position.x; s.hold.z = s.position.z; }
    if (Math.abs(u) > 0.001 || Math.abs(s.velocity.y) > 0.05) s.hold.y = s.position.y;
    const targetX = moving ? (-r * cos + f * sin) * top / len : clamp((s.hold.x - s.position.x) * 0.8, -top, top);
    const targetZ = moving ? (f * cos + r * sin) * top / len : clamp((s.hold.z - s.position.z) * 0.8, -top, top);
    const targetY = Math.abs(u) > 0.001 ? u * (u > 0 ? DRONE_LIMITS.up : DRONE_LIMITS.down) : clamp((s.hold.y - s.position.y) * 0.8, -DRONE_LIMITS.down, DRONE_LIMITS.up);
    const windX = wind.x * 0.5, windZ = wind.z * 0.5;
    const ax = clamp((targetX - s.velocity.x) * 2 - windX, -brake, brake) + windX;
    const az = clamp((targetZ - s.velocity.z) * 2 - windZ, -brake, brake) + windZ;
    const mag = Math.hypot(ax, az), limit = moving ? DRONE_LIMITS.acceleration * Math.max(1, scale) : brake, trim = mag > limit && mag ? limit / mag : 1;
    s.velocity.x += ax * h * trim; s.velocity.z += az * h * trim;
    s.velocity.y = approach(s.velocity.y, targetY, DRONE_LIMITS.acceleration * h);
    const speed = Math.hypot(s.velocity.x, s.velocity.z);
    const maxGround = top + Math.max(0, Math.hypot(windX, windZ) - brake);
    if (speed > maxGround) { s.velocity.x *= maxGround / speed; s.velocity.z *= maxGround / speed; }
    s.position.x += s.velocity.x * h; s.position.y += s.velocity.y * h; s.position.z += s.velocity.z * h;
    const controlX = ax - windX, controlZ = az - windZ;
    const pitchTarget = clamp((controlX * sin + controlZ * cos) / brake, -1, 1) * DRONE_LIMITS.tilt;
    const rollTarget = clamp(-(controlX * cos - controlZ * sin) / brake, -1, 1) * DRONE_LIMITS.tilt;
    s.pitch = approach(s.pitch, pitchTarget, Math.PI * h);
    s.roll = approach(s.roll, rollTarget, Math.PI * h);
  }
  return s;
}
