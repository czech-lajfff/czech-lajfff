export const GIMBAL = { min: -Math.PI / 2, max: Math.PI / 6, baseFov: 58, minZoom: 1, maxZoom: 4, response: 7 } as const;
export interface GimbalState { pitch: number; zoom: number; targetPitch: number; targetZoom: number }
export const createGimbal = (): GimbalState => ({ pitch: -0.2, zoom: 1, targetPitch: -0.2, targetZoom: 1 });
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Number.isFinite(x) ? x : lo));

/** `tilt` v radiánech (kladný = nahoru), `zoom` v krocích kolečka (kladný = přiblížit). */
export function moveGimbal(state: GimbalState, tilt: number, zoom: number): GimbalState {
  return { ...state, targetPitch: clamp(state.targetPitch + tilt, GIMBAL.min, GIMBAL.max),
    targetZoom: clamp(state.targetZoom * 1.12 ** zoom, GIMBAL.minZoom, GIMBAL.maxZoom) };
}
/** Plynulý dojezd nezávislý na délce snímku. */
export function stepGimbal(state: GimbalState, dt: number): GimbalState {
  const k = 1 - Math.exp(-GIMBAL.response * Math.max(0, dt));
  return { ...state, pitch: state.pitch + (state.targetPitch - state.pitch) * k, zoom: state.zoom + (state.targetZoom - state.zoom) * k };
}
/** Svislé zorné pole ve stupních pro dané přiblížení. */
export const gimbalFov = (zoom: number): number =>
  2 * Math.atan(Math.tan(GIMBAL.baseFov * Math.PI / 360) / clamp(zoom, GIMBAL.minZoom, GIMBAL.maxZoom)) * 180 / Math.PI;
