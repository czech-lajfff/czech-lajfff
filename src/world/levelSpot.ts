// Rovné místo pro předmět na zemi (bez three.js): sklon terénu pod půdorysem a nejbližší místo, kde předmět stojí rovně.

/**
 * Nejprudší sklon (tangens), na kterém stojí koš, kontejner, lavička nebo vozík: 12°. V enginu se koš převrátí a kutálí
 * od 16°, lavička a vozík od 18° (`tests/unit/levelSpot.test.ts`).
 */
export const MAX_TILT = Math.tan((12 * Math.PI) / 180);
/** skutečný koš nebo kontejner z OSM bez rovného místa poblíž zůstane do 25°; na prudším svahu jde o nepřesnou polohu */
export const MAX_MAPPED_TILT = Math.tan((25 * Math.PI) / 180);
/** jak daleko od původního místa se rovné hledá (m) */
export const LEVEL_REACH = 4;
type Height = (x: number, z: number) => number;

/** největší sklon spojnice protilehlých bodů kruhu o poloměru r (tangens); přes `limit` už se dál neměří */
export function tiltAt(height: Height, x: number, z: number, r: number, limit = Infinity): number {
  let max = 0;
  for (let k = 0; k < 8 && max <= limit; k++) {
    const dx = Math.cos((k * Math.PI) / 8) * r, dz = Math.sin((k * Math.PI) / 8) * r;
    max = Math.max(max, Math.abs(height(x + dx, z + dz) - height(x - dx, z - dz)) / (2 * r));
  }
  return max;
}

/** stojí tu předmět o půdorysu r rovně? */
export const isLevel = (height: Height, x: number, z: number, r: number): boolean => tiltAt(height, x, z, r, MAX_TILT) <= MAX_TILT;

/** původní místo, když na něm předmět stojí (`stands`); jinak nejbližší, na které ho pustí i `free`; null = není kam */
export function levelSpot(stands: (x: number, z: number) => boolean, x: number, z: number, free: (x: number, z: number) => boolean, reach = LEVEL_REACH): { x: number; z: number } | null {
  if (stands(x, z)) return { x, z };
  for (let d = 0.5; d <= reach; d += 0.5) for (let k = 0; k < 16; k++) {
    const nx = x + Math.cos((k * Math.PI) / 8) * d, nz = z + Math.sin((k * Math.PI) / 8) * d;
    if (stands(nx, nz) && free(nx, nz)) return { x: nx, z: nz };
  }
  return null;
}
