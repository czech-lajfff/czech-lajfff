// Obrys záhonu z OSM. Malé zářezy kolem předmětů, které ve světě nejsou, se zaplní; tvar záhonu jinak zůstává.
/** nejširší a nejhlubší zářez, který se zaplní (m) */
const WIDE = 4, DEEP = 1.5;

export function closeNotches(p: Float32Array): Float32Array {
  const n = p.length / 2;
  if (n < 6) return p;
  let area = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) area += p[j * 2] * p[i * 2 + 1] - p[i * 2] * p[j * 2 + 1];
  const drop = new Set<number>();
  let notches = 0;
  for (let i = 0; i < n; i++) for (let len = Math.min(10, n - 3); len >= 3; len--) {
    if (drop.has(i)) break;
    const a = i * 2, b = ((i + len) % n) * 2, dx = p[b] - p[a], dz = p[b + 1] - p[a + 1], w = Math.hypot(dx, dz);
    if (w > WIDE || w < 0.1) continue;
    // všechny body mezi konci leží uvnitř záhonu (za spojnicí) a mělce
    const inner = Array.from({ length: len - 1 }, (_, k) => (i + k + 1) % n);
    if (!inner.every((k) => {
      const d = Math.sign(area) * (dx * (p[k * 2 + 1] - p[a + 1]) - dz * (p[k * 2] - p[a])) / w;
      return d > 0.02 && d < DEEP;
    })) continue;
    inner.forEach((k) => drop.add(k));
    notches++;
    break;
  }
  // víc zářezů je ozdobný tvar záhonu, ne místo pro předmět
  if (notches !== 1) return p;
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (!drop.has(i)) out.push(p[i * 2], p[i * 2 + 1]);
  return Float32Array.from(out);
}
