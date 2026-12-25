/** Čistá logika prostorového útlumu pro vlastní syntetické zvuky. Vzdálenost je v metrech. */
const clamp01 = (value: number) => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
const smoothStep = (value: number) => {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
};

/** Inverzní kvadratický útlum s plynulým dozněním před hranicí slyšitelnosti. */
export function distanceAttenuation(distance: number, reference = 10, maximum = 150): number {
  if (!Number.isFinite(distance) || !Number.isFinite(reference) || !Number.isFinite(maximum) || reference <= 0 || maximum <= 0)
    return 0;
  const d = Math.max(0, distance);
  if (d >= maximum) return 0;
  const inverseSquare = 1 / (1 + (d / reference) ** 2);
  const fade = 1 - smoothStep((d - maximum * 0.72) / (maximum * 0.28));
  return inverseSquare * fade;
}

/** Výstupní zesílení už zahrnuje hlasitost efektů a prostorový útlum, ne však hlavní master. */
export function spatialEffectGain(
  level: number,
  distance: number,
  effectsVolume: number,
  muted = false,
  reference = 10,
  maximum = 150,
): number {
  if (muted || !Number.isFinite(level) || level <= 0) return 0;
  return level * clamp01(effectsVolume) * distanceAttenuation(distance, reference, maximum);
}

export function fireCrackleGain(intensity: number, distance: number, effectsVolume: number, muted = false): number {
  return spatialEffectGain(0.18 * clamp01(intensity), distance, effectsVolume, muted, 9, 150);
}

export function waterHissGain(distance: number, effectsVolume: number, muted = false): number {
  return spatialEffectGain(0.14, distance, effectsVolume, muted, 8, 110);
}

export function hydraulicGain(activity: number, distance: number, effectsVolume: number, muted = false): number {
  return spatialEffectGain(0.16 * clamp01(activity), distance, effectsVolume, muted, 8, 100);
}
