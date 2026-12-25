export type SlalomDirection = 1 | -1;

export interface SlalomPoint { x: number; z: number }

export interface SlalomGate extends SlalomPoint {
  /** Unit tangent in the course's downstream direction. */
  tx: number;
  tz: number;
  /** Unit normal across the course. */
  nx: number;
  nz: number;
  direction: SlalomDirection;
  halfWidth: number;
}

/** Public practice season (April through October, inclusive); month is 1–12. */
export function isTrojaSlalomSeason(month: number): boolean {
  return Number.isInteger(month) && month >= 4 && month <= 10;
}

/** Whether a movement segment crosses a gate plane; 1 = downstream and -1 = upstream. */
export function gateCrossing(previous: SlalomPoint, current: SlalomPoint, gate: SlalomGate): 'clear' | 'miss' | null {
  const a = (previous.x - gate.x) * gate.tx + (previous.z - gate.z) * gate.tz;
  const b = (current.x - gate.x) * gate.tx + (current.z - gate.z) * gate.tz;
  if ((a <= 0 && b <= 0) || (a >= 0 && b >= 0) || Math.abs(b - a) < 1e-6) return null;
  const fraction = -a / (b - a);
  const x = previous.x + (current.x - previous.x) * fraction;
  const z = previous.z + (current.z - previous.z) * fraction;
  const lateral = (x - gate.x) * gate.nx + (z - gate.z) * gate.nz;
  const direction: SlalomDirection = b > a ? 1 : -1;
  return direction === gate.direction && Math.abs(lateral) <= gate.halfWidth ? 'clear' : 'miss';
}

/** Actual slalom scoring: a correctly negotiated gate earns no seconds, a touched gate adds two. */
export function gateTouchPenalty(touched: boolean): number {
  return touched ? 2 : 0;
}

/** Missed, wrongly negotiated or missed aperture: the official maximum penalty for one gate. */
export function gateMissPenalty(): number {
  return 50;
}

export function slalomResult(timeSeconds: number, penaltySeconds: number): number {
  return Math.max(0, timeSeconds) + Math.max(0, penaltySeconds);
}
