/** Shared physical response of exposed surfaces to rain and drying weather. */
export type WetSurface = 'asphalt' | 'cobble' | 'granite' | 'concrete' | 'ballast' | 'grass';

/** Relative response to a thin water film; grass does not receive a polished film. */
export const WET_SURFACE_FACTOR: Record<WetSurface, number> = {
  asphalt: 1,
  cobble: 0.76,
  granite: 0.66,
  concrete: 0.52,
  ballast: 0.2,
  grass: 0,
};

/**
 * Evaporative drying rate for the normalized surface-water reservoir, per hour.
 * Sun, air temperature and wind all increase evaporation; clouds reduce solar heating.
 */
export function surfaceDryingRate(tempC: number, windMs: number, sunElevation: number, cloud: number): number {
  const temperature = clamp((tempC + 5) / 25, 0, 1.2);
  const solar = Math.sin(Math.max(0, Math.min(Math.PI / 2, sunElevation))) * (1 - 0.75 * clamp01(cloud));
  const wind = clamp(Math.max(0, windMs) / 12, 0, 1.5);
  // A small background loss remains after sunset; a warm, clear, breezy afternoon dries about twice as fast.
  return 0.11 + 0.04 * temperature + 0.13 * solar + 0.07 * wind;
}

export function clamp01(value: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
}
