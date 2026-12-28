// Dvojice souběžných tramvajových kolejí: společný povrch a výplň mezi pásy. Bez ní prosvítal mezi kolejemi terén a jedna
// kolej mohla ležet v asfaltu a druhá ve štěrku podle toho, jak blízko je která z nich k okraji vozovky. Bez three.js.

/**
 * Otevřený svršek na vlastním tělese mezi jízdními pásy, ověřený na ortofotu IPR (Patočkova, Vršovická) [x0, z0, x1, z1].
 * Mezi úseky jsou křižovatky, přechody a zastávky se zpevněnou tratí.
 */
const OPEN_TRACKS: readonly (readonly [number, number, number, number])[] = [
  [-2556, -416, -2465, -538], [-2554, -594, -2468, -593],
  [1598, 2340, 1693, 2351], [1709, 2355, 1721, 2356], [1727, 2358, 1846, 2378], [1977, 2388, 2029, 2392], [2037, 2394, 2193, 2391],
  [2655, 2289, 2771, 2248], [2951, 2192, 3138, 2131], [3145, 2130, 3268, 2087], [3299, 2076, 3387, 2047],
];
/** kolej do této vzdálenosti od osy ověřeného úseku k němu patří (m); osy jsou odečtené z ortofota asi na 2 m */
const REACH = 7;
/** nejdál od sebe jsou osy dvojice kolejí (m), nejmenší kosinus úhlu mezi nimi a krok hledání podél koleje */
const PAIR = 4.8, PARALLEL = 0.96, STEP = 4;
const NEAR = PAIR + 2;

export function openTrack(x: number, z: number): boolean {
  return OPEN_TRACKS.some(([ax, az, bx, bz]) => {
    const dx = bx - ax, dz = bz - az, t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
    return t >= 0 && t <= 1 && Math.hypot(x - ax - dx * t, z - az - dz * t) < REACH;
  });
}

/** nejbližší souběžná kolej vpravo (side 1) nebo vlevo (−1) od směru (dx, dz): bod na ní a vzdálenost, jinak null */
export function besideTrack(others: readonly ArrayLike<number>[], x: number, z: number, dx: number, dz: number, side: 1 | -1): { x: number; z: number; d: number } | null {
  let best: { x: number; z: number; d: number } | null = null;
  const l = Math.hypot(dx, dz) || 1, rx = -dz / l * side, rz = dx / l * side;
  for (const p of others) for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], az = p[i - 1], bx = p[i], bz = p[i + 1];
    // průsečík leží nejvýš PAIR od bodu (s rezervou na přesah konců úseku), vzdálenější úsek přeskočit
    if ((ax < bx ? x < ax - NEAR || x > bx + NEAR : x < bx - NEAR || x > ax + NEAR) || (az < bz ? z < az - NEAR || z > bz + NEAR : z < bz - NEAR || z > az + NEAR)) continue;
    const ex = bx - ax, ez = bz - az, el = Math.hypot(ex, ez);
    if (!el || Math.abs(ex * dx + ez * dz) < PARALLEL * el * l) continue;
    // průsečík kolmice s druhou kolejí; na navazujících dílech téže koleje je vzdálenost nulová
    const den = rx * ez - rz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const d = ((ax - x) * ez - (az - z) * ex) / den, t = ((ax - x) * rz - (az - z) * rx) / den;
    if (t < -0.001 || t > 1.001 || d < 1 || d > PAIR || (best && best.d <= d)) continue;
    best = { x: x + rx * d, z: z + rz * d, d };
  }
  return best;
}

/** koleje, které mohou s `p` tvořit dvojici */
export function pairCandidates(p: ArrayLike<number>, all: readonly ArrayLike<number>[]): ArrayLike<number>[] {
  const box = (a: ArrayLike<number>) => { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (let i = 0; i < a.length; i += 2) { b[0] = Math.min(b[0], a[i]); b[1] = Math.min(b[1], a[i + 1]); b[2] = Math.max(b[2], a[i]); b[3] = Math.max(b[3], a[i + 1]); } return b; };
  const a = box(p);
  return all.filter((q) => { if (q === p) return false; const b = box(q); return a[0] < b[2] + PAIR && b[0] < a[2] + PAIR && a[1] < b[3] + PAIR && b[1] < a[3] + PAIR; });
}

/** kde se vzorkuje mezera mezi pásy: staničení po STEP m */
export function pairBreaks(p: ArrayLike<number>): number[] {
  let len = 0;
  for (let i = 2; i < p.length; i += 2) len += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  return Array.from({ length: Math.max(0, Math.ceil(len / STEP) - 1) }, (_, i) => (i + 1) * STEP);
}
