// Potok ve svahu nemá jednu hladinu: klesá s údolím. Rybníky a tůně zůstávají vodorovné (waterLevelOf).
import type { AreaRec, TerrainData } from '../data/types';
import { sampleHeight } from './heightfield';

/** užší plocha s větším rozdílem výšek břehu než tohle je potok (m) */
const WIDE = 8, DROP = 3;
/** hladina nad terénem (m); výškopis po 10 m koryto potoka nemá */
export const STREAM_ABOVE = 0.12;
/** nejdelší hrana hladiny (m), aby sledovala i zlom údolí */
const STEP = 15;

export type WaterLevel = number | ((x: number, z: number) => number);

/** vodorovná hladina, která by nad desetinou nejnižšího břehu trčela víc, by visela ve vzduchu (m) */
const HOVER = 0.75;
/** větší plochy jsou řeka a její ramena, ne rybník ve svahu (m²) */
const HOVER_AREA = 100_000;

/**
 * Rybník nebo nádrž ve svahu: jedna hladina by na nízké straně visela nad terénem, leží proto na terénu.
 * Vrací `null`, když vodorovná hladina `level` sedí nebo když se plocha dotýká řeky (`pool`).
 * `ground` je terén, jak ho kreslí hra.
 */
export function hoverLevel(p: ArrayLike<number>, level: number, ground: (x: number, z: number) => number, pool: (x: number, z: number) => number): ((x: number, z: number) => number) | null {
  const hs: number[] = [];
  let area = 0;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    if (pool(p[i], p[i + 1])) return null;
    area += p[i] * p[j + 1] - p[j] * p[i + 1];
    hs.push(ground(p[i], p[i + 1]));
  }
  hs.sort((x, y) => x - y);
  return Math.abs(area) / 2 < HOVER_AREA && level - hs[Math.floor((hs.length - 1) * 0.1)] > HOVER ? (x, z) => ground(x, z) + STREAM_ABOVE : null;
}

/** plocha kulatější než tohle (kruh 1) je tůň, ne potok */
const ROUND = 0.5;

/** Hladina svažitého potoka podle terénu, nebo `null` pro vodorovnou plochu. */
export function streamLevel(a: Pick<AreaRec, 'p'>, d: TerrainData): ((x: number, z: number) => number) | null {
  const { p } = a, n = p.length, hs: number[] = [];
  let area = 0, around = 0;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    area += p[i] * p[j + 1] - p[j] * p[i + 1]; around += Math.hypot(p[j] - p[i], p[j + 1] - p[i + 1]);
    hs.push(sampleHeight(d, p[i], p[i + 1]));
  }
  if (Math.abs(area) / around > WIDE || 2 * Math.PI * Math.abs(area) / around ** 2 > ROUND) return null;
  hs.sort((x, y) => x - y);
  const at = (f: number) => hs[Math.floor((hs.length - 1) * f)];
  return at(0.9) - at(0.1) > DROP ? (x, z) => sampleHeight(d, x, z) + STREAM_ABOVE : null;
}

/** nejkratší hrana, kterou dělí ještě hrbol nebo prohlubeň terénu, a jejich výška od přímky hrany (m); hrbol musí být pod STREAM_ABOVE */
const BUMP_EDGE = 2.5, BUMP = 0.08, HOLLOW = 0.2;

/** Test hrany pro `splitLong`: dělí i kratší hrany, pod kterými terén uhýbá od přímky, aby hladinu neprorazil a nevisela vysoko nad ním. */
export function bumpyEdge(ground: (x: number, z: number) => number): (ax: number, az: number, bx: number, bz: number) => boolean {
  return (ax, az, bx, bz) => {
    const l = Math.hypot(bx - ax, bz - az);
    if (l > STEP) return true;
    if (l <= BUMP_EDGE) return false;
    const a = ground(ax, az), b = ground(bx, bz);
    return [0.25, 0.5, 0.75].some((u) => { const up = ground(ax + (bx - ax) * u, az + (bz - az) * u) - (a + (b - a) * u); return up > BUMP || up < -HOLLOW; });
  };
}

/**
 * Rozdělí trojúhelník [x, z, …] na hrany nejvýš `STEP` (nebo podle `need`); sousedé dělí společnou hranu stejně, takže nevznikne mezera.
 * U `need` hloubku omezuje `depth`: úzký trojúhelník u skoku terénu by se jinak dělil bez konce.
 */
export function splitLong(t: number[], out: number[][] = [], need?: (ax: number, az: number, bx: number, bz: number) => boolean, depth = 0): number[][] {
  let far = need ? 0 : STEP, edge = -1;
  for (let i = 0; i < 6; i += 2) {
    const j = (i + 2) % 6, l = Math.hypot(t[j] - t[i], t[j + 1] - t[i + 1]);
    // pořadí konců podle souřadnic, ať soused na téže hraně dostane bit po bitu stejnou odpověď
    const flip = t[i] > t[j] || (t[i] === t[j] && t[i + 1] > t[j + 1]), a = flip ? j : i, b = flip ? i : j;
    if (l > far && (!need || need(t[a], t[a + 1], t[b], t[b + 1]))) { far = l; edge = i; }
  }
  if (edge < 0 || (need && depth > 10)) { out.push(t); return out; }
  const b = (edge + 2) % 6, c = (edge + 4) % 6, x = (t[edge] + t[b]) / 2, z = (t[edge + 1] + t[b + 1]) / 2;
  splitLong([t[edge], t[edge + 1], x, z, t[c], t[c + 1]], out, need, depth + 1);
  return splitLong([x, z, t[b], t[b + 1], t[c], t[c + 1]], out, need, depth + 1);
}
