import { FURN_KINDS } from '../data/worldCodec.mjs';

// Praha-Zahradní Město, spodní patro. Souřadnice a kóty v metrech,
// odvozeno z kontrolních řezů DI 500224 (viz docs/visuals/prubezna.md).
export const prubeznaTracks = new Set([1168934249, 1168934253]);
export const stationWalks = new Set([1168934237, 1168934238, 1168934241, 1168934242, 1192961187]);
export const prubeznaRoads = [
  { id: 761818109, a: [990945392, 5925.7, 2801.9], b: [761818105, 5915.5, 2847.2] },
  { id: 761818104, a: [761818106, 5931.5, 2849.6], b: [761818111, 5940.3, 2807.7] },
] as const;
const lower = new Set([
  ...prubeznaTracks,
  ...prubeznaRoads.map((r) => r.id),
  985978097,
  1168934254,
  1273400359,
  1273400360,
  1273400361,
  985978094,
  985978095,
  761815168,
  761818112,
  1019728934,
  1019728937,
  1168934231,
  1168934232,
]);

export function prubeznaSurface<T extends { id: number; tunnel?: 1 }>(r: T): T {
  return r.tunnel && lower.has(r.id) ? { ...r, tunnel: undefined } : r;
}

export const inPrubezna = (x: number, z: number) => x > 5880 && x < 5980 && z > 2720 && z < 2920;
export const across = (x: number, z: number) => x - 5928.2 + 0.212 * (z - 2827);
const clamp = (t: number) => Math.max(0, Math.min(1, t));
// z, západní vozovka, střed kolejiště, východní vozovka
const profile = [
  [2740, 50.82, 50.99, 51],
  [2765, 49.94, 49.94, 49.93],
  [2782, 49.43, 49.49, 49.57],
  [2795, 49.39, 49.29, 49.4],
  [2806, 49.36, 49.24, 49.35],
  [2826, 49.344, 49.3, 49.29],
  [2844, 49.33, 49.36, 49.31],
  [2859, 49.38, 49.4, 49.35],
  [2875, 49.6, 49.5, 49.49],
  [2890, 49.68, 49.65, 49.58],
  [2910, 49.91, 49.91, 49.88],
];
export const stationArea = {
  x0: 5880,
  x1: 5980,
  z0: 2720,
  z1: 2920,
  cuts: [
    ...[-22, -17.5, -14.2, -13.7, -8, -3.6, 3.6, 8, 13.7, 14.2, 17.5, 22].map(
      (d) => (p: { x: number; z: number }) => across(p.x, p.z) - d,
    ),
    ...profile.map(
      ([z]) =>
        (p: { z: number }) =>
          p.z - z,
    ),
  ],
};

export function prubeznaFloor(x: number, z: number, original: number) {
  const u = across(x, z),
    d = Math.abs(u);
  const w = clamp((22 - d) / 4.5) * clamp((z - 2720) / 45) * clamp((2910 - z) / 20);
  if (!w) return original;
  let i = 1;
  while (profile[i][0] < z) i++;
  const a = profile[i - 1],
    b = profile[i],
    t = (z - a[0]) / (b[0] - a[0]);
  const height = (j: number) => a[j] + t * (b[j] - a[j]);
  const rail = height(2);
  // DI je hotový povrch. Asfalt leží o 5,6 cm nad podkladem.
  const y = rail + (height(u < 0 ? 1 : 3) - 0.056 - rail) * clamp((d - 3.6) / 4.4);
  // Pěšina má vlastní zdvih 3,5 cm, okraj asfaltu 5,6 cm.
  const walk = (0.12 + 0.056 - 0.035) * clamp((d - 13.7) / 0.5);
  return original + w * (y + walk - original);
}

// Přístřešek u severního přechodu stojí v exportu uprostřed jednosměrky.
// Posun na východní chodník před předáním dlaždice kresbě i kolizím.
export function placeStationShelter(furn: Float32Array) {
  const shelter = FURN_KINDS.indexOf('shelter');
  for (let i = 0; i < furn.length; i += 4) {
    if (furn[i+2] !== shelter || Math.hypot(furn[i]-5943.8, furn[i+1]-2790.2) > 0.05) continue;
    furn[i] = 5949.6;
    furn[i+1] = 2791.35;
  }
}
