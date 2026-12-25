// Zářez lanovky u Újezdu (#1344): kolej klesá pod lávku do stanice pod úrovní ulice. Uvnitř obrysu se terén ani tráva nekreslí
// a nerostou tam stromy; dno, zdi a stanici kreslí Vozidla podle transit/funicularCut.ts. Soubor terrain.bin se nemění.
// Trať je tu přesně rovná, obrys jsou proto obdélníky na jedné ose: zářez, hala stanice a dvě ramena východu na náměstíčko
// (UJEZD_EXIT). S řezy z FunicularCut.sections a s dnem je srovnává test.
import { FUNICULAR_TRACK_GLSL, inPetrinCut, PETRIN_CUT_GLSL } from './petrinCut';

/** osa od horního konce k čelu haly, poloviční šířka zářezu a od `from` (m po ose) stanice; `exit` = [s0, s1, u0, u1], u kladné na sever */
export const UJEZD_CUT = {
  ax: -1345.39, az: 539.953, bx: -1267.051, bz: 538.624, half: 3, station: { from: 59.25, half: 3.4 },
  exit: [[75.4, 78.3, -10.75, -3.4], [78.3, 84.45, -10.75, -8.05]],
} as const;
const C = UJEZD_CUT, LENGTH = Math.hypot(C.bx - C.ax, C.bz - C.az), FX = (C.bx - C.ax) / LENGTH, FZ = (C.bz - C.az) / LENGTH;
const BOXES: readonly (readonly [number, number, number, number])[] = [[0, C.station.from, -C.half, C.half], [C.station.from, LENGTH, -C.station.half, C.station.half], ...C.exit];

/** Leží bod v obrysu zářezu u Újezdu nebo pod lávkou u Hladové zdi (petrinCut.ts), rozšířeném o `margin` metrů? */
export function inUjezdCut(x: number, z: number, margin = 0): boolean {
  const dx = x - C.ax, dz = z - C.az, s = dx * FX + dz * FZ, u = dx * FZ - dz * FX;
  return inPetrinCut(x, z, margin) || BOXES.some(([s0, s1, u0, u1]) => s > s0 - margin && s < s1 + margin && u > u0 - margin && u < u1 + margin);
}

/** obrys stanice: ulice U Lanové dráhy má chodník až do ní, pás silnice se tam ořízne */
export const UJEZD_STREET = 164469250;
export const ujezdStation = (): [number, number][] => [[C.station.from, -1], [LENGTH, -1], [LENGTH, 1], [C.station.from, 1]]
  .map(([s, side]) => [C.ax + FX * s + FZ * C.station.half * side, C.az + FZ * s - FX * C.station.half * side]);
/** stromy blíž k okraji by stály ve zdi zářezu (m) */
const TREE_GAP = 1.3;
export const treeInUjezdCut = (x: number, z: number): boolean => inUjezdCut(x, z, TREE_GAP);

/** Totéž v shaderu. S okrajem `margin` se ptá jen tráva (canal.ts, `CANAL_GRASS_CUT`): ta neroste ani z betonové desky trati. */
export const UJEZD_CUT_GLSL = `${PETRIN_CUT_GLSL}
${FUNICULAR_TRACK_GLSL}
bool inUjezdCut(vec2 p, float margin) {
  if (margin > 0.1 && onFunicularTrack(p)) return true;
  if (inPetrinCut(p, margin)) return true;
  p -= vec2(${C.ax.toFixed(3)}, ${C.az.toFixed(3)});
  vec2 q = vec2(dot(p, vec2(${FX.toFixed(7)}, ${FZ.toFixed(7)})), dot(p, vec2(${FZ.toFixed(7)}, ${(-FX).toFixed(7)})));
  return ${BOXES.map(([s0, s1, u0, u1]) => `(all(greaterThan(q, vec2(${s0.toFixed(3)}, ${u0.toFixed(3)}) - margin)) && all(lessThan(q, vec2(${s1.toFixed(3)}, ${u1.toFixed(3)}) + margin)))`).join('\n    || ')};
}`;
