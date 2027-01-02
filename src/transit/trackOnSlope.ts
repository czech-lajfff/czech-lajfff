/**
 * Pás trati vlaků je mezi vzorky rovná tětiva a napříč vodorovný. Na západním nájezdu Křesomyslovy vede po příčném
 * svahu náspu a terén by štěrkem a kolejí prorůstal; srovnat ho nejde, nájezd by se za nižší zemí prodlužoval dál
 * (až 1,8 m). Pás tu proto sedí na nejvyšší zemi pod svou šířkou.
 */
const BOX = { minX: 720, maxX: 865, minZ: 2478, maxZ: 2557 };
/** u okraje obdélníku zvednutí plynule mizí (m), jinak by pás i vlak na okraji poskočily */
const FADE = 10;
/** poloviční šířka štěrkového lože z `Transit.railGeometry` */
const HALF = 1.9;

export const onSlopeTrack = (x: number, z: number) => x > BOX.minX && x < BOX.maxX && z > BOX.minZ && z < BOX.maxZ;

/** Výška osy pásu ve směru `h`: aspoň tak vysoko jako země kdekoli napříč ložem. */
export function slopeTrackHeight(x: number, z: number, h: number, y: number, ground: (x: number, z: number) => number): number {
  if (!onSlopeTrack(x, z)) return y;
  let top = y;
  for (let k = -4; k <= 4; k++) top = Math.max(top, ground(x + Math.cos(h) * HALF * k / 4, z - Math.sin(h) * HALF * k / 4));
  return y + (top - y) * Math.min(1, Math.min(x - BOX.minX, BOX.maxX - x, z - BOX.minZ, BOX.maxZ - z) / FADE);
}
