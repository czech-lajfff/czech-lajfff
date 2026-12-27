// Schodiště od Pod Zvonařkou k Šafaříkově. Osa odpovídá OSM 1565835683 v dodaných dlaždicích.
import { stairPath, type StairRange as NusleRange, type StairProfile as NusleProfile, type StairFace, type StairHeight, type StairVertex, type Span, type Surface } from './stairPath';
import { lerp } from '../core/util';
// Podesty a šířky jsou odečty ortofota IPR. Zastíněná horní ramena jsou doplněna podle celkového počtu.
export const NUSLE_STAIR_WAY = 1565835683;
export const NUSLE_STAIR_AXIS = [[1047.5, 2060], [1045.4, 2012.5], [1041.8, 1986.1], [1032.9, 1969.8], [1021.7, 1955.5]] as const;
const LANDINGS = [[6.5, 9.5], [14.5, 17.3], [22.5, 25.3], [30.4, 33.3], [38.2, 41.0], [45.9, 48.8],
  [53.8, 56.6], [61.6, 64.5], [69.2, 72.1], [77.1, 79.7], [84.9, 87.6], [93.1, 95.6], [100.8, 103.4]] as const;
const widths = [[0, 1.25], [2, 2.4], [8, 2.4], [14, 3.05], [40, 3.1], [48, 3.4], [69, 3.4], [83, 3.05],
  [104, 3], [110.926, 1.75]] as const;
const entry = 1.2, exit = 108.8;
const curb = .23, rail = .90;
const { length, halfWidth, point, floorAt, tileSpan, pieces, floorFaces } = stairPath(NUSLE_STAIR_AXIS, widths);
export { length as NUSLE_STAIR_LENGTH, halfWidth as nusleHalfWidth, point as nuslePoint, floorAt as nusleFloorAt, tileSpan as nusleTileSpan };
export type { StairRange as NusleRange, StairProfile as NusleProfile, StairFace, StairHeight, StairVertex } from './stairPath';

function terrainCrest(height: StairHeight, start: number, end: number): number {
  const n = Math.ceil((end - start) / .2);
  let crest = -Infinity;
  for (let i = 0; i <= n; i++) {
    const s = lerp(start, end, i / Math.max(1, n));
    const w = halfWidth(s);
    for (const u of [-w, -w / 2, 0, w / 2, w]) crest = Math.max(crest, height(...point(s, u)));
  }
  return crest;
}

/** Vodorovné podesty a 181 stupňů. Koncové úrovně navazují na stávající chodník a ulici. */
export function buildNusleStairs(height: StairHeight): NusleProfile {
  const surfaces: Surface[] = [], edges: Span[] = [];
  const atBottom = height(...NUSLE_STAIR_AXIS[0]) + .035;
  const atTop = height(...NUSLE_STAIR_AXIS[4]) + .035;
  const first = terrainCrest(height, entry, entry) + .065;
  surfaces.push({ start: 0, end: entry, low: atBottom, high: first, kind: 'approach' });
  let start = entry, low = first;
  for (let flight = 0; flight <= LANDINGS.length; flight++) {
    const last = flight === LANDINGS.length;
    const [landingStart, landingEnd] = last ? [exit, length] : LANDINGS[flight];
    const high = last ? atTop : terrainCrest(height, landingStart, landingEnd) + .13;
    const count = last ? 12 : 13;
    const minRise = Math.min(.055, (high - low) / count);
    let previous = low;
    for (let i = 0; i < count; i++) {
      const a = lerp(start, landingStart, i / count), b = lerp(start, landingStart, (i + 1) / count);
      const requested = Math.max(lerp(low, high, (i + 1) / count), terrainCrest(height, a, b) + .08);
      const top = Math.min(high - minRise * (count - i - 1), Math.max(previous + minRise, requested));
      surfaces.push({ start: a, end: b, low: top, high: top, kind: 'tread' });
      previous = top;
    }
    surfaces.push({ start: landingStart, end: landingEnd, low: high, high, kind: 'landing' });
    edges.push({ start, end: landingStart, low, high }, { start: landingStart, end: landingEnd, low: high, high });
    start = landingEnd;
    low = high;
  }
  return { surfaces, edges };
}

const vertex = (s: number, side: number, y: number, u = side * halfWidth(s)): StairVertex => {
  const [x, z] = point(s, side * halfWidth(s));
  return { x, z, y, s, u };
};

export function nusleFaces(profile: NusleProfile, start: number, end: number, height: StairHeight): StairFace[] {
  const faces = floorFaces(profile, start, end);
  for (const span of profile.edges) for (const { start: a, end: b, low, high } of pieces(span, start, end)) {
    for (const dir of [-1, 1]) {
      const aa = vertex(a, dir, low + curb), bb = vertex(b, dir, high + curb);
      // Neprůhledný bok a prolamované zábradlí sdílejí jednu rovinu. Nula v u je horní hrana boku.
      const bottom = (v: StairVertex, y: number) => {
        const bottomY = Math.min(y - .25, height(v.x, v.z) - .18);
        return { ...v, y: bottomY, u: (bottomY - v.y) / rail };
      };
      faces.push({ kind: 'rail', points: [bottom(aa, low), bottom(bb, high), { ...bb, u: 1, y: bb.y + rail }, { ...aa, u: 1, y: aa.y + rail }] });
    }
  }
  return faces;
}

/** Boční kolize po spodní hraně zábradlí, shodná s půdorysem dlaždice. */
export function nusleRailSegments(profile: NusleProfile, [first, last]: NusleRange) {
  return profile.edges.flatMap(span => pieces(span, first, last).flatMap(({ start, end, low, high }) => [-1, 1].map(side => {
    const a = vertex(start, side, low), b = vertex(end, side, high);
    return { ax: a.x, az: a.z, bx: b.x, bz: b.z, base: a.y - .70, endBase: b.y - .70, top: Math.max(a.y, b.y) + curb + rail };
  })));
}
