import * as THREE from 'three';
import type { DroneVector } from '../vehicles/droneModel';
import type { FpvSettings } from './garage';

/** FPV: tah míří vždy kolmo k rámu a rychlost dělá náklon. Hodnoty jsou odhad malého závodního dronu. */
export const ACRO = { gravity: 9.81, maxThrust: 3.5, drag: 0.3, dragSquare: 0.012, maxRate: 8, rateResponse: 14, tilt: 0.9, level: 7 } as const;
/** Výchylky −1..1: pitch dopředu, roll a yaw doprava, throttle kolem visu. */
export interface AcroSticks { pitch: number; roll: number; yaw: number; throttle: number }
export interface AcroState { position: DroneVector; velocity: DroneVector; attitude: THREE.Quaternion; rates: DroneVector; thrust: number }

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Number.isFinite(x) ? x : 0));
export const stickCurve = (x: number, expo: number): number => { const v = clamp(x, -1, 1); return v * (1 - expo) + v * v * v * expo; };

export function createAcro(position: DroneVector, velocity: DroneVector, yaw: number): AcroState {
  return { position: { ...position }, velocity: { ...velocity }, attitude: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0, 'YXZ')),
    rates: { x: 0, y: 0, z: 0 }, thrust: 1 };
}

const euler = new THREE.Euler(), wanted = new THREE.Quaternion(), delta = new THREE.Quaternion(), axis = new THREE.Vector3(), up = new THREE.Vector3();

/** Vnitřní krok 240 Hz: výsledek nezávisí na snímkové frekvenci. */
export function stepAcro(state: AcroState, sticks: AcroSticks, wind: DroneVector, settings: FpvSettings, dt: number): AcroState {
  const s: AcroState = { position: { ...state.position }, velocity: { ...state.velocity }, attitude: state.attitude.clone(), rates: { ...state.rates }, thrust: state.thrust };
  const duration = clamp(dt, 0, 0.25);
  if (!duration) return s;
  const count = Math.ceil(duration * 240), h = duration / count, max = ACRO.maxRate * settings.rate;
  const pitch = stickCurve(sticks.pitch, settings.expo), roll = stickCurve(sticks.roll, settings.expo), yaw = stickCurve(sticks.yaw, settings.expo);
  const throttle = clamp(sticks.throttle, -1, 1), response = 1 - Math.exp(-ACRO.rateResponse * h);
  for (let i = 0; i < count; i++) {
    if (settings.acro) {
      s.rates.x += (pitch * max - s.rates.x) * response;
      s.rates.y += (-yaw * max * 0.5 - s.rates.y) * response;
      s.rates.z += (roll * max - s.rates.z) * response;
      const rate = Math.hypot(s.rates.x, s.rates.y, s.rates.z);
      if (rate > 1e-6) s.attitude.multiply(delta.setFromAxisAngle(axis.set(s.rates.x, s.rates.y, s.rates.z).divideScalar(rate), rate * h));
    } else {
      euler.setFromQuaternion(s.attitude, 'YXZ');
      const heading = euler.y - yaw * 2.6 * settings.rate * h;
      wanted.setFromEuler(euler.set(pitch * ACRO.tilt, heading, roll * ACRO.tilt, 'YXZ'));
      s.attitude.slerp(wanted, 1 - Math.exp(-ACRO.level * h));
      s.rates.x = s.rates.y = s.rates.z = 0;
    }
    s.attitude.normalize();
    up.set(0, 1, 0).applyQuaternion(s.attitude);
    let thrust = throttle >= 0 ? 1 + throttle * (ACRO.maxThrust - 1) : 1 + throttle;
    if (!settings.acro) {
      // Srovnaný režim drží výšku: vyrovná ztrátu tahu náklonem a tlumí svislou rychlost.
      const climb = throttle * 6;
      thrust = clamp((1 + (climb - s.velocity.y) * 0.35) / Math.max(0.4, up.y), 0, ACRO.maxThrust);
    }
    s.thrust = thrust;
    const vx = s.velocity.x - wind.x, vy = s.velocity.y, vz = s.velocity.z - wind.z;
    const drag = ACRO.drag + ACRO.dragSquare * Math.hypot(vx, vy, vz), force = thrust * ACRO.gravity;
    s.velocity.x += (up.x * force - vx * drag) * h;
    s.velocity.y += (up.y * force - ACRO.gravity - vy * drag) * h;
    s.velocity.z += (up.z * force - vz * drag) * h;
    s.position.x += s.velocity.x * h; s.position.y += s.velocity.y * h; s.position.z += s.velocity.z * h;
  }
  return s;
}

/** Kurz bez náklonu pro návrat do stabilizovaného letu. */
export function acroYaw(state: AcroState): number {
  const forward = axis.set(0, 0, 1).applyQuaternion(state.attitude);
  return Math.hypot(forward.x, forward.z) > 1e-3 ? Math.atan2(forward.x, forward.z) : 0;
}
