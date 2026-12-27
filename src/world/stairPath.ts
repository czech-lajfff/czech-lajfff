import { lerp } from '../core/util';

export type StairRange = readonly [number, number];
export type StairHeight = (x: number, z: number) => number;
type Point = readonly [number, number];
export type Span = { start: number; end: number; low: number; high: number };
export type Surface = Span & { kind: 'tread' | 'landing' | 'approach' };
export interface StairProfile { surfaces: Surface[]; edges: Span[] }
export type StairVertex = { x: number; z: number; y: number; s: number; u: number };
export interface StairFace { points: StairVertex[]; kind: 'tread' | 'landing' | 'riser' | 'rail' }

// Jediná osa a shodné řezy pro kresbu, kolize a přechody mezi dlaždicemi.
export function stairPath(points: readonly Point[], widths: readonly Point[]) {
  const margin = Math.max(...widths.map(p => p[1])) * 2;
  const xs = points.map(p => p[0]), zs = points.map(p => p[1]);
  const minX = Math.min(...xs) - margin, maxX = Math.max(...xs) + margin;
  const minZ = Math.min(...zs) - margin, maxZ = Math.max(...zs) + margin;
  const axis = points.slice(0, -1).map(([x, z], i) => {
    const [xx, zz] = points[i + 1];
    const length = Math.hypot(xx - x, zz - z);
    return { x, z, length, dx: (xx - x) / length, dz: (zz - z) / length };
  });
  const distances = axis.reduce((ends, seg) => [...ends, ends[ends.length - 1] + seg.length], [0]);
  const length = distances[distances.length - 1];
  const miters = points.map((_, i): Point => {
    const a = axis[Math.max(0, i - 1)], b = axis[Math.min(axis.length - 1, i)];
    const scale = 1 / (1 + a.dx * b.dx + a.dz * b.dz);
    return [(a.dz + b.dz) * scale, -(a.dx + b.dx) * scale];
  });
  const breaks = [...distances.slice(1, -1), ...widths.slice(1, -1).map(([s]) => s)].sort((a, b) => a - b);
  function halfWidth(s: number): number {
    const i = widths.findIndex(([end]) => end >= s);
    const end = widths.length - 1;
    if (i <= 0) return s <= 0 ? widths[0][1] : widths[end][1];
    const [a, wa] = widths[i - 1], [b, wb] = widths[i];
    return lerp(wa, wb, (s - a) / (b - a));
  }

  /** Příčný řez včetně úhlové bisektory na podestách, kde se osa stáčí. */
  function point(s: number, u = 0): Point {
    const i = axis.findIndex((_, k) => s <= distances[k + 1] + 1e-8);
    const k = i < 0 ? axis.length - 1 : i;
    const { x, z, length, dx, dz } = axis[k];
    const along = Math.max(0, Math.min(length, s - distances[k]));
    const [ax, az] = miters[k], [bx, bz] = miters[k + 1];
    return [x + along * dx + lerp(ax, bx, along / length) * u, z + along * dz + lerp(az, bz, along / length) * u];
  }

  /** Souřadnice na lomeném pásu. Šikmé společné řezy na zlomech leží na bisektorách. */
  function locate(x: number, z: number, padding = 0): { s: number; u: number } | undefined {
    if (x < minX || x > maxX || z < minZ || z > maxZ) return;
    for (let i = 0; i < axis.length; i++) {
      const { x: ax, z: az, dx, dz, length } = axis[i];
      const rx = x - ax, rz = z - az;
      const u = rx * dz - rz * dx;
      const [mx, mz] = miters[i], [nx, nz] = miters[i + 1];
      const shiftA = u * (mx * dx + mz * dz), shiftB = u * (nx * dx + nz * dz);
      const t = (rx * dx + rz * dz - shiftA) / (length + shiftB - shiftA);
      if (t < -1e-8 || t > 1 + 1e-8) continue;
      const s = distances[i] + Math.max(0, Math.min(1, t)) * length;
      if (Math.abs(u) <= halfWidth(s) + padding + 1e-6) return { s, u };
    }
  }

  function floorAt(profile: StairProfile, x: number, z: number, ranges?: Iterable<StairRange>): number | undefined {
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

  function containsDistance(ranges: Iterable<StairRange>, s: number): boolean {
    for (const [first, last] of ranges) if (s >= first - 1e-5 && s <= last + 1e-5) return true;
    return false;
  }

  /** Část osy patřící záznamu schodů v dané dlaždici. Hraniční vrchol obě části sdílejí. */
  function tileSpan(p: ArrayLike<number>): StairRange | undefined {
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

  function floorFaces(profile: StairProfile, start: number, end: number): StairFace[] {
    const vertex = (s: number, side: number, y: number): StairVertex => {
      const u = side * halfWidth(s), [x, z] = point(s, u);
      return { x, z, y, s, u };
    };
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
    return faces;
  }

  return { length, halfWidth, point, locate, floorAt, tileSpan, pieces, floorFaces };
}
