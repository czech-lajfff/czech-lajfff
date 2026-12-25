/** Druhy šlapacích kol, které používá hra jako jízdní kolo (nikoli koloběžku). */
export type BicycleKind = 'ebike' | 'cargoBike';

/** Nižší rozjezd a asistence do 25 km/h, s delším rozvorem a větší obálkou než u sdíleného e-kola. */
export const CARGO_BIKE_RIDE = {
  maxSpeed: 25 / 3.6,
  accel: 1.8,
  brake: 5.5,
  steer: 0.55,
  wheelbase: 2.04,
  radius: 1.12,
  seatY: 0.96,
  seatZ: -0.36,
} as const;

/** Společná klasifikace pro ovládání, kariéru, navigaci i přepravu kurýra. */
export function isBicycle(kind: string | undefined): kind is BicycleKind {
  return kind === 'ebike' || kind === 'cargoBike';
}

/** Kola a koloběžky mají otevřenou pozici jezdce a náklon v zatáčce. */
export function isTwoWheeler(kind: string | undefined): boolean {
  return isBicycle(kind) || kind === 'escooter';
}

/** Plynule zpomalí kolo na rychlost chůze bez zastavení či skokového brzdění. */
export function courierWalkingSpeed(previous: number, candidate: number, dt: number): number {
  const limit = Math.max(5 / 3.6, Math.abs(previous) - 2 * Math.max(0, dt));
  return Math.max(-limit, Math.min(limit, candidate));
}
