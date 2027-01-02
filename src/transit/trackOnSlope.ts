/**
 * Pás trati vlaků je mezi vzorky rovná tětiva a napříč vodorovný. Na západním nájezdu Křesomyslovy vede po příčném
 * svahu náspu a terén by štěrkem a kolejí prorůstal; srovnat ho nejde, nájezd by se za nižší zemí prodlužoval dál
 * (až 1,8 m). Pás tu proto sedí na nejvyšší zemi pod svou šířkou. Totéž platí na náspech u Vídeňské.
 */
const BOXES = [
  { minX: 650, maxX: 865, minZ: 2478, maxZ: 2557 },
  // násep jižně a severně od mostů u Nuselských schodů a u Křesomyslovy
  { minX: 960, maxX: 1170, minZ: 1990, maxZ: 2390 },
  { minX: 1330, maxX: 1430, minZ: 2260, maxZ: 2350 },
  // oba náspy u mostů nad Vídeňskou (Kačerov), kam sahají upravené uzly terénu
  { minX: 2180, maxX: 2760, minZ: 5560, maxZ: 5840 },
];
/** u okraje obdélníku zvednutí plynule mizí (m), jinak by pás i vlak na okraji poskočily */
const FADE = 10;
/** poloviční šířka štěrkového lože z `Transit.railGeometry` */
const HALF = 1.9;

const boxAt = (x: number, z: number) => BOXES.find((b) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ);
export const onSlopeTrack = (x: number, z: number) => boxAt(x, z) !== undefined;

/** Výška osy pásu ve směru `h`: aspoň tak vysoko jako země kdekoli napříč ložem. */
export function slopeTrackHeight(x: number, z: number, h: number, y: number, ground: (x: number, z: number) => number): number {
  const box = boxAt(x, z);
  if (!box) return y;
  let top = y;
  for (let k = -4; k <= 4; k++) top = Math.max(top, ground(x + Math.cos(h) * HALF * k / 4, z - Math.sin(h) * HALF * k / 4));
  return y + (top - y) * Math.min(1, Math.min(x - box.minX, box.maxX - x, z - box.minZ, box.maxZ - z) / FADE);
}
