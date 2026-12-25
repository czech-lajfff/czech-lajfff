// EHK OSN č. 48, bod 6.5.9: 90 ± 30 záblesků/min. +x je levý bok vozu.
export function litIndicator(side: number, seconds: number, id = 0): number {
  return (seconds * 1.5 + id * 0.137) % 1 < 0.5 ? Math.sign(side) : 0;
}

export function rollWheel(angle: number, distance: number, radius: number): number {
  return (angle + distance / radius) % (2 * Math.PI);
}

export function steerWheel(yawStep: number, distance: number, wheelbase: number): number {
  return distance > 0.001 ? Math.max(-0.6, Math.min(0.6, Math.atan(wheelbase * yawStep / distance))) : 0;
}

export function brakeOn(previous: number, speed: number, dt: number, pedal: number, hand: boolean): boolean {
  return hand || previous * pedal < 0 || Math.abs(previous) - Math.abs(speed) > dt * 0.7;
}
