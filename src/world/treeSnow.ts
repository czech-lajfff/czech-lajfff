// Holá větev používá R stávajícího atlasu dvojím způsobem: běžný odstín kůry a nad ním maska sněhu.
// G (krytí) se nemění, takže se nemění obrys, stín ani počet vrcholů.
export const WOOD_SHADE_MAX = 0.62;
export const WOOD_SNOW_FULL = 0.94;

/** Úzká přerušovaná čepička na horním líci silnějšího, nepříliš strmého úseku větve. */
export function branchSnowShade(shade: number, depth: number, rise: number, up: number, radius: number, t: number): number {
  // Seedovaný odstín vybere úseky. Hlavní osa má v atlasu vždy patu dole, její skutečný sklon
  // určí až shader; strmost bočních větví bereme už z kresby.
  if (depth < 2 || shade < 0.47 || (depth === 2 && Math.abs(rise) > 0.82) ||
      up < 0 || up > radius || t < 0.10 || t > 0.90) return shade;
  return WOOD_SNOW_FULL;
}
