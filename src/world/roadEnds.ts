import type { TerrainData } from '../data/types';

// Poslední příčný řez mostu a směr od mostu do ulice. V rastru po 10 m se
// násep rozlévá do zářezu pod mostem. Oba kraje musí začínat ve stejné
// výšce jako osa. Sklon k ulici je odvozen z výšky osy za opěrou.
const ends = [
  [189614050, 1, 4125.2, 3497.8, 1.3803, 35.4, -0.035, 5], // Záběhlická pod tratí
  // OSM, začátek/konec, x, z, azimut, výška pod asfaltem, stoupání, polovina šířky
  [25923942, 1, 2897.8, 5562.4, 1.597, 50.6, 0.145, 7], // Jižní spojka
  [1058830967, 0, 3132.6, 5066.5, -2.149, 64.3, 0.14, 7], // 5. května
  [25923937, 0, 2897.2, 5547.4, 1.597, 50.57, 0.145, 7],
  [913591235, 1, 3144.7, 5058.7, -2.149, 63.48, 0.14, 7],
  // Východ 5. května. Pásy se překrývají, proto všechna tři čela leží
  // v jedné rovině se sklonem 1,6 % a rozestupy po ose −3,0 a +8,6 m.
  [4844921, 1, 3183.8, 5106.4, 1.019, 64.60, 0.016, 3.5],
  [913591234, 1, 3189.7, 5102.6, 1.019, 64.65, 0.016, 7],
  [913591235, 0, 3203.59, 5096.53, 1.019, 64.788, 0.016, 7],
] as const;

export const roadStarts = new Set<number>(ends.filter(r => r[1] === 0).map(r => r[0]));
export const roadEnds = new Set<number>(ends.filter(r => r[1] === 1).map(r => r[0]));
// Lávka u tramvajové trati končí přímo na pěšině 135167614.
roadEnds.add(576226776);

export function fitRoadEnds({ x0, z0, cell, nx, nz, heights }: TerrainData) {
  if (cell !== 10) return;
  for (const [, , x, z, angle, y, grade, half] of ends) {
    const ux = Math.sin(angle), uz = Math.cos(angle);
    // Jen uzly buněk, kterými prochází čelo. Stejná rovina platí při
    // bilineárním vzorkování kolize i na trojúhelnících kreslené ulice.
    for (let d = -half; d <= half; d += 0.25) {
      const col = Math.floor((x + uz * d - x0) / cell), row = Math.floor((z - ux * d - z0) / cell);
      if (col < 0 || row < 0 || col + 1 >= nx || row + 1 >= nz) continue;
      for (let i = col; i <= col + 1; i++) for (let j = row; j <= row + 1; j++) {
        const s = (x0 + i * cell - x) * ux + (z0 + j * cell - z) * uz;
        heights[j * nx + i] = y + grade * s;
      }
    }
  }
}
