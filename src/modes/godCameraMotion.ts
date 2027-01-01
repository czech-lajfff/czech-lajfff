import { MathUtils } from 'three';

export const CAMERA_MIN_SPEED = 1.5;
export const CAMERA_MAX_SPEED = 220;
export const CAMERA_MAX_HEIGHT = 1500;
export const CAMERA_SPEED_STEPS = 30;

export function cameraSpeed(step: number): number {
  return CAMERA_MIN_SPEED * (CAMERA_MAX_SPEED / CAMERA_MIN_SPEED) ** (step / CAMERA_SPEED_STEPS);
}

export function approachCameraSpeed(current: number, target: number, dt: number): number {
  return MathUtils.damp(current, target, 7, dt);
}

/** Omezí jen pohyb k hranici. Od hranice lze okamžitě odletět. */
export function cameraEdgeSpeed(value: number, speed: number, min: number, max: number): number {
  if (!speed) return 0;
  const distance = speed > 0 ? max - value : value - min;
  return speed * MathUtils.smoothstep(distance, 0, Math.max(2, Math.abs(speed) * 0.65));
}
