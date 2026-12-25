// Schodiště od Pod Zvonařkou k Šafaříkově. Osa odpovídá OSM 1565835683 v dodaných dlaždicích.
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
export type NusleRange = readonly [number, number];
export type StairHeight = (x: number, z: number) => number;
type Point = readonly [number, number];
type Span = { start: number; end: number; low: number; high: number };
type Surface = Span & { kind: 'tread' | 'landing' | 'approach' };
export interface NusleProfile { surfaces: Surface[]; edges: Span[] }
export type StairVertex = { x: number; z: number; y: number; s: number; u: number };
export interface StairFace { points: StairVertex[]; kind: 'tread' | 'landing' | 'riser' | 'rail' }

const axis = NUSLE_STAIR_AXIS.slice(0, -1).map(([x, z], i) => {
  const [xx, zz] = NUSLE_STAIR_AXIS[i + 1];
  const length = Math.hypot(xx - x, zz - z);
  return { x, z, length, dx: (xx - x) / length, dz: (zz - z) / length };
});
const distances = axis.reduce((ends, seg) => [...ends, ends[ends.length - 1] + seg.length], [0]);
export const NUSLE_STAIR_LENGTH = distances[distances.length - 1];
const miters = NUSLE_STAIR_AXIS.map((_, i): Point => {
  const a = axis[Math.max(0, i - 1)], b = axis[Math.min(axis.length - 1, i)];
  const scale = 1 / (1 + a.dx * b.dx + a.dz * b.dz);
  return [(a.dz + b.dz) * scale, -(a.dx + b.dx) * scale];
});
const breaks = [...distances.slice(1, -1), ...widths.slice(1, -1).map(([s]) => s)].sort((a, b) => a - b);
export function nusleHalfWidth(s: number): number {
  const i = widths.findIndex(([end]) => end >= s);
  const end = widths.length - 1;
  if (i <= 0) return s <= 0 ? widths[0][1] : widths[end][1];
  const [a, wa] = widths[i - 1], [b, wb] = widths[i];
  return lerp(wa, wb, (s - a) / (b - a));
}

/** Příčný řez včetně úhlové bisektory na podestách, kde se osa stáčí. */
export function nuslePoint(s: number, u = 0): Point {
  const i = axis.findIndex((_, k) => s <= distances[k + 1] + 1e-8);
  const k = i < 0 ? axis.length - 1 : i;
  const { x, z, length, dx, dz } = axis[k];
  const along = Math.max(0, Math.min(length, s - distances[k]));
  const [ax, az] = miters[k], [bx, bz] = miters[k + 1];
  return [x + along * dx + lerp(ax, bx, along / length) * u, z + along * dz + lerp(az, bz, along / length) * u];
}

function terrainCrest(height: StairHeight, start: number, end: number): number {
  const n = Math.ceil((end - start) / .2);
  let crest = -Infinity;
  for (let i = 0; i <= n; i++) {
    const s = lerp(start, end, i / Math.max(1, n));
    const w = nusleHalfWidth(s);
    for (const u of [-w, -w / 2, 0, w / 2, w]) crest = Math.max(crest, height(...nuslePoint(s, u)));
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
    const [landingStart, landingEnd] = last ? [exit, NUSLE_STAIR_LENGTH] : LANDINGS[flight];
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

/** Souřadnice na lomeném pásu. Šikmé společné řezy na zlomech leží na bisektorách. */
function locate(x: number, z: number): { s: number; u: number } | undefined {
  if (x < 1017 || x > 1053 || z < 1952 || z > 2062) return;
  for (let i = 0; i < axis.length; i++) {
    const { x: ax, z: az, dx, dz, length } = axis[i];
    const rx = x - ax, rz = z - az;
    const u = rx * dz - rz * dx;
    const [mx, mz] = miters[i], [nx, nz] = miters[i + 1];
    const shiftA = u * (mx * dx + mz * dz), shiftB = u * (nx * dx + nz * dz);
    const t = (rx * dx + rz * dz - shiftA) / (length + shiftB - shiftA);
    if (t < -1e-8 || t > 1 + 1e-8) continue;
    const s = distances[i] + Math.max(0, Math.min(1, t)) * length;
    if (Math.abs(u) <= nusleHalfWidth(s) + 1e-6) return { s, u };
  }
}

export function nusleFloorAt(profile: NusleProfile, x: number, z: number, ranges?: Iterable<NusleRange>): number | undefined {
  const at = locate(x, z);
  if (!at) return;
  if (ranges && !containsDistance(ranges, at.s)) return;
  let low = 0, high = profile.surfaces.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (at.s < profile.surfaces[mid].end) high = mid;
    else low = mid + 1;
  }
  const span = profile.surfaces[low];
  return lerp(span.low, span.high, (at.s - span.start) / (span.end - span.start));
}

function containsDistance(ranges: Iterable<NusleRange>, s: number): boolean {
  for (const [first, last] of ranges) if (s >= first - 1e-5 && s <= last + 1e-5) return true;
  return false;
}

/** Část osy patřící záznamu schodů v dané dlaždici. Hraniční vrchol obě části sdílejí. */
export function nusleTileSpan(p: ArrayLike<number>): NusleRange | undefined {
  const a = locate(p[0], p[1]), b = locate(p[p.length - 2], p[p.length - 1]);
  if (a && b) return [Math.min(a.s, b.s), Math.max(a.s, b.s)];
}

function pieces(span: Span, first: number, last: number): Span[] {
  const a = Math.max(span.start, first), b = Math.min(span.end, last);
  if (b - a < 1e-6) return [];
  const splits = [a, ...breaks.filter(p => p > a + 1e-6 && p < b - 1e-6), b];
  const y = (s: number) => lerp(span.low, span.high, (s - span.start) / (span.end - span.start));
  return splits.slice(1).map((end, i) => ({ start: splits[i], end, low: y(splits[i]), high: y(end) }));
}

const vertex = (s: number, side: number, y: number, u = side * nusleHalfWidth(s)): StairVertex => {
  const [x, z] = nuslePoint(s, side * nusleHalfWidth(s));
  return { x, z, y, s, u };
};

export function nusleFaces(profile: NusleProfile, start: number, end: number, height: StairHeight): StairFace[] {
  const faces: StairFace[] = [];
  const add = (kind: StairFace['kind'], ...points: StairVertex[]) => faces.push({ kind, points });
  for (const [i, span] of profile.surfaces.entries()) {
    const previous = profile.surfaces[i - 1]?.high ?? span.low;
    if (span.low > previous + 1e-6 && span.start >= start - 1e-6 && span.start < end - 1e-6) {
      const s = span.start;
      add('riser', vertex(s, -1, previous), vertex(s, -1, span.low), vertex(s, 1, span.low), vertex(s, 1, previous));
    }
    for (const { start: a, end: b, low, high } of pieces(span, start, end)) {
      add(span.kind === 'tread' ? 'tread' : 'landing', vertex(a, -1, low), vertex(b, -1, high), vertex(b, 1, high), vertex(a, 1, low));
    }
  }
  for (const span of profile.edges) for (const { start: a, end: b, low, high } of pieces(span, start, end)) {
    for (const dir of [-1, 1]) {
      const aa = vertex(a, dir, low + curb), bb = vertex(b, dir, high + curb);
      // Neprůhledný bok a prolamované zábradlí sdílejí jednu rovinu. Nula v u je horní hrana boku.
      const bottom = (v: StairVertex, y: number) => {
        const bottomY = Math.min(y - .25, height(v.x, v.z) - .18);
        return { ...v, y: bottomY, u: (bottomY - v.y) / rail };
      };
      add('rail', bottom(aa, low), bottom(bb, high), { ...bb, u: 1, y: bb.y + rail }, { ...aa, u: 1, y: aa.y + rail });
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
