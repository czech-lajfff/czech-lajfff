import type { Buf } from './roadGeometry';

type Point = [number, number];

/** Z konce pěší cesty odečti skutečné trojúhelníky vozovky a chodníků.
 * U nestejně širokých ramen křižovatky by kolmý řez nechal odkrytý terén.
 * Rozdělením podél tří hran zůstanou jen konvexní části, bez děr. */
function outside(poly: Point[], tri: Point[]): Point[][] {
  const dist = (a: Point, b: Point, p: Point) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const sign = Math.sign(dist(tri[0], tri[1], tri[2]));
  if (!sign) return [poly];
  const original = poly;
  const parts: Point[][] = [];
  for (let i = 0; i < 3; i++) {
    const a = tri[i], b = tri[(i + 1) % 3];
    const inside: Point[] = [], out: Point[] = [];
    let last = poly[poly.length - 1], prev = sign * dist(a, b, last);
    for (const p of poly) {
      const d = sign * dist(a, b, p);
      if (prev * d < 0) {
        const t = prev / (prev - d);
        const cut: Point = [last[0] + t * (p[0] - last[0]), last[1] + t * (p[1] - last[1])];
        inside.push(cut);
        out.push(cut);
      }
      if (d >= 0) inside.push(p);
      if (d <= 0) out.push(p);
      last = p;
      prev = d;
    }
    if (inside.length < 3) return [original];
    if (out.length >= 3) parts.push(out);
    poly = inside;
  }
  return parts.filter(p => p.some((q, i) => i > 1 && Math.abs(dist(p[0], p[i - 1], q)) > 1e-6));
}

export function apron(bufs: Buf[], x: number, z: number, endX: number, endZ: number, hw: number): Point[][] {
  const dx = endX - x, dz = endZ - z, len = Math.hypot(dx, dz);
  if (len < 0.01) return [];
  const rx = -dz * hw / len, rz = dx * hw / len;
  let pieces: Point[][] = [[[x - rx, z - rz], [x + rx, z + rz], [endX + rx, endZ + rz], [endX - rx, endZ - rz]]];
  const r = len + hw;
  for (const { idx, pos } of bufs) for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    if (Math.min(pos[a], pos[b], pos[c]) > x + r || Math.max(pos[a], pos[b], pos[c]) < x - r ||
        Math.min(pos[a + 2], pos[b + 2], pos[c + 2]) > z + r || Math.max(pos[a + 2], pos[b + 2], pos[c + 2]) < z - r) continue;
    // Stejná přesnost jako výsledná síť. Jinak mohou na styku zůstat tenké štěrbiny.
    const tri: Point[] = [a, b, c].map(k => [Math.fround(pos[k]), Math.fround(pos[k + 2])]);
    pieces = pieces.flatMap(p => outside(p, tri));
    if (!pieces.length) return [];
  }
  return pieces;
}
