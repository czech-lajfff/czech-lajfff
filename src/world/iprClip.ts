import polygon, { type MultiPolygon, type Pair, type Polygon } from 'polygon-clipping';

/** Nejmenší odstup, při kterém je jisté, že se obrys a ploška nedotýkají (m). */
const MARGIN = 1e-6;
/** Souřadnice bližší než tohle (relativně) by polygon-clipping sloučil do jedné. */
const SNAP = 4 * Number.EPSILON;

const side = (ax: number, az: number, bx: number, bz: number, x: number, z: number) =>
  (bx - ax) * (z - az) - (bz - az) * (x - ax);

/** Je bod dál než MARGIN od úsečky AB? */
function apart(x: number, z: number, ax: number, az: number, bx: number, bz: number): boolean {
  const dx = bx - ax, dz = bz - az, length2 = dx * dx + dz * dz;
  const t = length2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / length2)) : 0;
  const u = ax + dx * t - x, v = az + dz * t - z;
  return u * u + v * v > MARGIN * MARGIN;
}

/**
 * Průnik obrysu domu s trojúhelníkem, který leží celý uvnitř: tentýž zápis, jaký by vrátil
 * polygon-clipping (proti směru hodin, od nejlevějšího bodu, uzavřený), jen bez zametání
 * celého obrysu. Ve všech nejistých případech vrací null.
 */
export function triangleInside(footprint: Polygon, t: readonly Pair[]): MultiPolygon | null {
  const [a, b, c] = t;
  const turn = side(a[0], a[1], b[0], b[1], c[0], c[1]);
  if (!(Math.abs(turn) > 1e-4)) return null;
  for (let i = 0; i < 3; i++) for (let axis = 0; axis < 2; axis++) {
    const v = t[i][axis], tolerance = SNAP * Math.abs(v);
    if (!(Math.abs(v) > 1e-9)) return null;
    for (let j = 0; j < 3; j++) if (t[j][axis] !== v && Math.abs(t[j][axis] - v) <= tolerance) return null;
    for (const ring of footprint) for (const q of ring) if (q[axis] !== v && Math.abs(q[axis] - v) <= tolerance) return null;
  }
  const ccw = turn > 0;
  const [p, q, r] = ccw ? [a, b, c] : [a, c, b];
  const inside = [false, false, false];
  for (let k = 0; k < footprint.length; k++) {
    const ring = footprint[k], odd = [false, false, false];
    for (let i = 1; i < ring.length; i++) {
      const [cx, cz] = ring[i - 1], [dx, dz] = ring[i];
      // vrchol obrysu nesmí ležet v trojúhelníku ani u jeho stran
      if (side(p[0], p[1], q[0], q[1], cx, cz) >= 0 && side(q[0], q[1], r[0], r[1], cx, cz) >= 0 &&
          side(r[0], r[1], p[0], p[1], cx, cz) >= 0) return null;
      for (let j = 0; j < 3; j++) {
        const u = t[j], v = t[(j + 1) % 3];
        if (!apart(u[0], u[1], cx, cz, dx, dz) || !apart(cx, cz, u[0], u[1], v[0], v[1])) return null;
        if (side(u[0], u[1], v[0], v[1], cx, cz) * side(u[0], u[1], v[0], v[1], dx, dz) <= 0 &&
            side(cx, cz, dx, dz, u[0], u[1]) * side(cx, cz, dx, dz, v[0], v[1]) <= 0) return null;
        if ((cz > u[1]) !== (dz > u[1]) && u[0] < (dx - cx) * (u[1] - cz) / (dz - cz) + cx) odd[j] = !odd[j];
      }
    }
    for (let j = 0; j < 3; j++) {
      if (k === 0) inside[j] = odd[j];
      else if (odd[j]) return null;
    }
  }
  if (!inside[0] || !inside[1] || !inside[2]) return null;
  const before = (u: Pair, v: Pair) => u[0] < v[0] || (u[0] === v[0] && u[1] < v[1]);
  const [x, y, z] = before(p, q) && before(p, r) ? [p, q, r] : before(q, r) ? [q, r, p] : [r, p, q];
  return [[[[x[0], x[1]], [y[0], y[1]], [z[0], z[1]], [x[0], x[1]]]]];
}

/** `polygon.intersection(footprint, [ring])` pro plošku střechy; uzavřený trojúhelník uvnitř jde zkratkou. */
export function clipPanel(footprint: Polygon, ring: Pair[]): MultiPolygon {
  return (ring.length === 4 ? triangleInside(footprint, ring) : null) ?? polygon.intersection(footprint, [ring]);
}
