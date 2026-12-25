// Koleje z OSM mají v obloucích body po desítkách metrů, takže by se pás i kolejnice viditelně lámaly. Tady se mezi body
// proloží hladká křivka; stejnou dostane kreslení i jízdní cesty vlaků (tools/build-rail-yards.ts).
type Point = readonly [number, number];
type Line = ArrayLike<number>;

/** nejvyšší lom mezi dvěma úseky (rad) */
const STEP = 1.5 * Math.PI / 180;
/** větší lom už není oblouk ani výhybka (cos) */
const TURN = Math.cos(25 * Math.PI / 180);
const key = (x: number, z: number): string => `${Math.round(x * 10)},${Math.round(z * 10)}`;

/** úsek vycházející z uzlu: směr a délka */
interface Arm { dx: number; dz: number; l: number }

function arm(p: Line, from: number, to: number): Arm {
  const dx = p[to * 2] - p[from * 2], dz = p[to * 2 + 1] - p[from * 2 + 1], l = Math.hypot(dx, dz) || 1;
  return { dx: dx / l, dz: dz / l, l };
}
/** tečna průjezdu z ramene `a` do ramene `b`; delší úsek má větší váhu, rovinka tak zůstane rovná */
const through = (a: Arm, b: Arm): Point => { const x = b.dx * b.l - a.dx * a.l, z = b.dz * b.l - a.dz * a.l, l = Math.hypot(x, z) || 1; return [x / l, z / l]; };
const same = (a: Arm, b: Arm) => a === b || (Math.abs(a.dx - b.dx) < 1e-9 && Math.abs(a.dz - b.dz) < 1e-9);
/** rameno, do kterého kolej uzlem nejpříměji pokračuje */
const partner = (a: Arm, arms: readonly Arm[]): Arm | null => {
  let best: Arm | null = null, cos = TURN;
  for (const b of arms) { const c = -(a.dx * b.dx + a.dz * b.dz); if (!same(a, b) && c > cos) { cos = c; best = b; } }
  return best;
};

/** body blíž než 3 m u sebe dávají náhodný směr (souřadnice jsou na 0,1 m); zůstanou jen konce a výhybky */
function tidy(tracks: readonly Line[]): Line[] {
  const uses = new Map<string, number>();
  for (const p of tracks) for (let i = 0; i < p.length; i += 2) { const k = key(p[i], p[i + 1]); uses.set(k, (uses.get(k) ?? 0) + 1); }
  return tracks.map((p) => {
    const out = [p[0], p[1]], n = p.length;
    for (let i = 2; i < n - 2; i += 2) {
      const x = p[i], z = p[i + 1], near = Math.min(Math.hypot(x - out[out.length - 2], z - out[out.length - 1]), Math.hypot(x - p[n - 2], z - p[n - 1]));
      if (near >= 3 || uses.get(key(x, z))! > 1) out.push(x, z);
    }
    out.push(p[n - 2], p[n - 1]);
    return out;
  });
}

/** Koleje proložené hladkou křivkou, která prochází původními body; ve výhybce odbočka začíná tečnou průběžné koleje. */
export function curveTracks(raw: readonly Line[]): number[][] {
  const tracks = tidy(raw), nodes = new Map<string, Arm[]>();
  for (const p of tracks) for (let i = 0, n = p.length / 2; i < n; i++) {
    const k = key(p[i * 2], p[i * 2 + 1]), arms = nodes.get(k) ?? [];
    if (i) arms.push(arm(p, i, i - 1));
    if (i < n - 1) arms.push(arm(p, i, i + 1));
    nodes.set(k, arms);
  }
  return tracks.map((p) => {
    const n = p.length / 2;
    if (n < 2) return Array.from(p);
    // tečna konce ve směru ven z koleje
    const end = (i: number, inner: number): Point => {
      const own = arm(p, i, inner), arms = nodes.get(key(p[i * 2], p[i * 2 + 1]))!, b = partner(own, arms);
      if (!b) return [-own.dx, -own.dz];
      const back = partner(b, arms);
      return through(back && !same(back, own) ? back : own, b);
    };
    const tan: Point[] = [];
    for (let i = 0; i < n; i++) {
      if (i === 0) { const [x, z] = end(0, 1); tan.push([-x, -z]); } else if (i === n - 1) tan.push(end(i, i - 1));
      else {
        const a = arm(p, i, i - 1), b = arm(p, i, i + 1);
        tan.push(-(a.dx * b.dx + a.dz * b.dz) > TURN ? through(a, b) : [b.dx, b.dz]);
      }
    }
    const out: number[] = [p[0], p[1]];
    for (let i = 1; i < n; i++) {
      const x0 = p[i * 2 - 2], z0 = p[i * 2 - 1], x1 = p[i * 2], z1 = p[i * 2 + 1], d = arm(p, i - 1, i), a = tan[i - 1], b = tan[i];
      const bend = (t: Point) => Math.acos(Math.max(-1, Math.min(1, t[0] * d.dx + t[1] * d.dz)));
      // křivka se na koncích stáčí až čtyřikrát, resp. dvakrát rychleji než průměr
      const steps = d.l < 1 ? 1 : Math.min(16, Math.ceil(2.4 * (bend(a) + bend(b)) / STEP));
      for (let k = 1; k < steps; k++) {
        const t = k / steps, t2 = t * t, t3 = t2 * t, h0 = 2 * t3 - 3 * t2 + 1, h1 = t3 - 2 * t2 + t, h2 = 3 * t2 - 2 * t3, h3 = t3 - t2;
        out.push(h0 * x0 + h1 * d.l * a[0] + h2 * x1 + h3 * d.l * b[0], h0 * z0 + h1 * d.l * a[1] + h2 * z1 + h3 * d.l * b[1]);
      }
      out.push(x1, z1);
    }
    return out;
  });
}
