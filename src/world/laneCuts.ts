import type { Seg } from './Collision';

/**
 * Místa, kde zábrana mostu stála v jízdním pruhu silnice v úrovni země a zastavila auto: osa jízdy
 * [x0, z0, x1, z1] a přibližná výška. Otevírá se jen kolize v šířce auta, kresba zůstává.
 */
export const LANE_CUTS: readonly (readonly [number, number, number, number, number])[] = [
  // sjezd 4048661 a 1240416820
  [2526, 5501.6, 2517.4, 5499, 42.4], [2517.4, 5499, 2512.3, 5497.1, 42.4], [2512.3, 5497.1, 2507.8, 5494.5, 42.4],
  // nájezd 4882941
  [3228.9, -3356, 3187, -3367.7, 55],
];

/** Poloměr auta s rezervou. */
const HALF = .92;

const toAxis = (x: number, z: number, [ax, az, bx, bz]: readonly number[]) => {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
};

/**
 * Vyřízne z úseček zábran jen ty půlmetry, které zasahují do některé osy. Seznamy se upraví na místě a všude
 * stejně: skupiny (zábradlí, klíny) se poznávají podle totožnosti úseček, takže neřezaná zůstává týmž objektem.
 */
export function cutLanes(lists: readonly Seg[][], cuts = LANE_CUTS): void {
  const done = new Map<Seg, Seg[]>();
  for (const guards of lists) for (let i = guards.length - 1; i >= 0; i--) {
    const g = guards[i], known = done.get(g);
    if (known) { guards.splice(i, 1, ...known); continue; }
    const end = g.endBase ?? g.base, top = g.topB ?? g.top;
    const near = cuts.filter(([ax, az, bx, bz, y]) => Math.abs((g.base + end) / 2 - y) < 2
      && Math.max(g.ax, g.bx) > Math.min(ax, bx) - HALF && Math.min(g.ax, g.bx) < Math.max(ax, bx) + HALF
      && Math.max(g.az, g.bz) > Math.min(az, bz) - HALF && Math.min(g.az, g.bz) < Math.max(az, bz) + HALF);
    if (!near.length) continue;
    const n = Math.max(1, Math.ceil(Math.hypot(g.bx - g.ax, g.bz - g.az) / .25));
    const lerp = (p: number, q: number, t: number) => p + (q - p) * t;
    const stays = (k: number) => [k / n, (k + .5) / n, (k + 1) / n]
      .every((t) => near.every((c) => toAxis(lerp(g.ax, g.bx, t), lerp(g.az, g.bz, t), c) >= HALF));
    if (Array.from({ length: n }, (_, k) => k).every(stays)) continue;
    const parts: Seg[] = [];
    for (let k = 0, from = -1; k <= n; k++) {
      const keep = k < n && stays(k);
      if (keep && from < 0) from = k;
      if (!keep && from >= 0) {
        const a = from / n, b = k / n;
        parts.push({ ...g, ax: lerp(g.ax, g.bx, a), az: lerp(g.az, g.bz, a), bx: lerp(g.ax, g.bx, b), bz: lerp(g.az, g.bz, b),
          base: lerp(g.base, end, a), endBase: lerp(g.base, end, b), top: lerp(g.top, top, a), topB: lerp(g.top, top, b) });
        from = -1;
      }
    }
    done.set(g, parts);
    guards.splice(i, 1, ...parts);
  }
}
