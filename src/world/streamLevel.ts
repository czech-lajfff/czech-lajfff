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

/** Rozdělí trojúhelník [x, z, …] na hrany nejvýš `STEP`; sousedé dělí společnou hranu stejně, takže nevznikne mezera. */
export function splitLong(t: number[], out: number[][] = []): number[][] {
  let far = STEP, edge = -1;
  for (let i = 0; i < 6; i += 2) {
    const j = (i + 2) % 6, l = Math.hypot(t[j] - t[i], t[j + 1] - t[i + 1]);
    if (l > far) { far = l; edge = i; }
  }
  if (edge < 0) { out.push(t); return out; }
  const b = (edge + 2) % 6, c = (edge + 4) % 6, x = (t[edge] + t[b]) / 2, z = (t[edge + 1] + t[b + 1]) / 2;
  splitLong([t[edge], t[edge + 1], x, z, t[c], t[c + 1]], out);
  return splitLong([x, z, t[b], t[b + 1], t[c], t[c + 1]], out);
}
