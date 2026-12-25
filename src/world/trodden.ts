// Stopy z doby před příchodem hráče (#1408): kudy a jak hustě se tu chodilo, z tras chodců a stánků trhu. Čistá logika.
// Otisk závisí jen na trase a pořadí chodce, takže sousední pole na sebe navazují a stejné místo vypadá pokaždé stejně.
import { hash01 } from '../core/util';
import { PRINT, type PrintKind, type PrintLayer, type PrintRing } from './printLog';

/** pěšina: lomená čára s délkami od začátku, půlka šířky, po které se chodí, a počet průchodů */
export interface Trail { pts: ArrayLike<number>; cum: ArrayLike<number>; half: number; walks: number; bridge: boolean }

export const trail = (pts: number[], half: number, walks: number, bridge = false): Trail => {
  const cum = [0];
  for (let i = 2; i < pts.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]));
  return { pts, cum, half, walks, bridge };
};

/** část úseku i pěšiny `t` nad čtvercem (s okrajem na odsazení): délky od začátku úseku, mimo čtverec null */
function clip(t: Trail, i: number, x0: number, z0: number, size: number): [number, number] | null {
  const { pts, cum } = t, reach = t.half * 1.5 + 0.5, len = cum[i + 1] - cum[i];
  if (len < 1e-3) return null;
  let from = 0, to = len;
  for (let c = 0; c < 2; c++) {
    const p = pts[i * 2 + c], d = (pts[i * 2 + 2 + c] - p) / len, lo = (c ? z0 : x0) - reach, hi = (c ? z0 : x0) + size + reach;
    if (Math.abs(d) < 1e-6) { if (p < lo || p > hi) return null; continue; }
    const u = (lo - p) / d, v = (hi - p) / d;
    from = Math.max(from, Math.min(u, v)); to = Math.min(to, Math.max(u, v));
  }
  return from < to ? [from, to] : null;
}

/** sloup nebo kmen, kolem kterého se chodí */
export interface Post { x: number; z: number; r: number }
/** jak daleko od sloupu jde bota a kočárek (střed) a na jaké délce se dráha vyhne (m) */
const PASS = { boot: 0.35, pram: 0.5 }, SWERVE = 1.1;

/** nejvýš tolik otisků v poli 16 × 16 m: hustší by se slily do hladké plochy a do `PrintLog.past` by se nevešlo celé okno */
export const CELL_MAX = 1800;

/** otisky průchodů po `trails` uvnitř čtverce od (x0, z0) o hraně `size`, nejvýš asi `max`; `layer` vrací null tam, kde stopa být nemá */
export function treadCell(ring: PrintRing, trails: readonly Trail[], x0: number, z0: number, size: number, cover: number, layer: (x: number, z: number, bridge: boolean) => PrintLayer | null, max = CELL_MAX, posts: readonly Post[] = []): void {
  const x1 = x0 + size, z1 = z0 + size;
  let steps = 0;
  for (const t of trails) for (let i = 0; i + 1 < t.cum.length; i++) {
    const c = clip(t, i, x0, z0, size);
    if (c) steps += (c[1] - c[0]) / 0.67 * t.walks * (t.walks > 6 ? 1.3 : 1.1); // i s ušlapaným pásem, kočárky a psy
  }
  // kde se kříží mnoho tras, projde po každé jen část lidí
  const keep = Math.min(1, max / Math.max(1, steps));
  for (const t of trails) {
    const { pts, cum } = t, n = cum.length, seed = Math.round(pts[0] * 8) * 31 + Math.round(pts[1] * 8) * 17 + Math.round(cum[n - 1] * 8);
    for (let i = 0; i + 1 < n; i++) {
      const c = clip(t, i, x0, z0, size);
      if (!c) continue;
      const [from, to] = c, ax = pts[i * 2], az = pts[i * 2 + 1], len = cum[i + 1] - cum[i], dx = (pts[i * 2 + 2] - ax) / len, dz = (pts[i * 2 + 3] - az) / len;
      // sloupy v souřadnicích úseku: délka po čáře a odsazení od ní
      const near = posts.map((p) => ({ s: cum[i] + (p.x - ax) * dx + (p.z - az) * dz, o: (p.z - az) * dx - (p.x - ax) * dz, r: p.r })).filter((p) => p.s > cum[i] + from - 4 && p.s < cum[i] + to + 4 && Math.abs(p.o) < t.half * 1.5 + 1.5);
      for (let j = 0; j < t.walks; j++) {
        const h = (k: number) => hash01(seed + j * 7919 + k * 104729);
        if (h(10) >= keep) continue;
        // na úzkém chodníku se chodí vpravo od osy (`FOOT_LAT` v Pedestrians.ts), na širokém kdekoli
        const child = h(2) < 0.14, size1 = child ? 0.6 + h(2) : 0.8 + 0.32 * (h(2) - 0.14), step = child ? 0.42 + 0.1 * h(1) : 0.6 + 0.18 * h(1), dir = h(3) < 0.5 ? 1 : -1, narrow = t.half < 1;
        const lat = narrow ? dir * t.half * (0.4 + 0.7 * h(4)) : t.half * (h(4) + h(5) - 1), wob = narrow ? 0.16 : Math.min(t.half * 0.45, 1.1) + 0.06, f = 0.09 + 0.12 * h(6), ph = h(7) * 6.28;
        const start = h(8) * step * 2, age = narrow ? 0.25 + 0.55 * h(9) : 0.08 + 0.84 * h(9) ** 1.4, // na úzkém chodníku by staré stopy zakryly čerstvé
          s0 = cum[i] + from, s1 = cum[i] + to, worn = t.walks > 6 && Math.abs(lat) < Math.max(0.7, t.half * 0.28), mate = child ? 1 : h(11);
        const swerve = near.flatMap((p) => {
          const gap = lat + wob * Math.sin(p.s * f + ph) - p.o, clear = p.r + (mate < 0.018 ? PASS.pram : PASS.boot);
          return Math.abs(gap) < clear ? [{ s: p.s, by: (gap < 0 ? -1 : 1) * (clear - Math.abs(gap)) }] : [];
        });
        for (let k = Math.ceil((s0 - start) / step); start + k * step < s1; k++) {
          const s = start + k * step, side = k & 1 ? 1 : -1, r = hash01(seed + j * 613 + k * 37), around = (at: number) => swerve.reduce((sum, p) => sum + p.by * Math.exp(-(((at - p.s) / SWERVE) ** 2)), 0);
          const bend = lat + wob * Math.sin(s * f + ph) + around(s), slope = Math.atan(wob * f * Math.cos(s * f + ph) + (swerve.length ? (around(s + 0.1) - around(s - 0.1)) / 0.2 : 0));
          /** otisk o `along` m dál po čáře a `off` m vpravo od dráhy; čtverec i vrstva rozhodnou, zda vznikne */
          const put = (along: number, off: number, turn: number, l: number, w: number, kind: PrintKind, foot: number, old: number): void => {
            const u = s - cum[i] + along, o = bend + off, x = ax + dx * u - dz * o, z = az + dz * u + dx * o;
            if (x < x0 || x >= x1 || z < z0 || z >= z1) return;
            const at = layer(x, z, t.bridge);
            if (at) ring.push(x, z, Math.atan2(dx, dz) - slope + (dir < 0 ? Math.PI : 0) + turn, l, w, kind, foot, cover - old, at);
          };
          // o míří vpravo od směru čáry; kdo jde proti ní, má pravou nohu na opačné straně
          const foot = side * dir, slip = r > 0.95 ? 1.4 + 8 * (r - 0.95) : 1;
          put((r - 0.5) * 0.08, 0.095 * size1 * side + (r - 0.5) * 0.05, -0.12 * foot, 0.3 * size1, 0.108 * size1, PRINT.boot, foot * slip, age);
          // kudy chodí nejvíc lidí, tam stopy splynou do ušlapaného pásu
          if (worn && k % 2 === 0) put(0, (r - 0.5) * 0.3, 0, 1.9, 0.5, PRINT.trod, 0, 0.76 + 0.1 * r);
          if (mate < 0.018) for (const wheel of [-0.27, 0.27]) put(0.7 * dir, wheel, 0, step * 1.04, 0.04, PRINT.tyre, 0, age); // kočárek
          else if (mate < 0.08) for (let q = 0; q < 3; q++) put((q / 3) * step, 0.62 * dir + (q + k & 1 ? 0.05 : -0.05), 0, 0.075, 0.065, PRINT.paw, 1, age * 0.8); // pes na vodítku
        }
      }
    }
  }
}

/** u stánků: příchody k pultu z různých stran, obchůzka podél sousedních pultů a přecházení po celém trhu */
export function stallTrails(stalls: readonly { x: number; z: number; heading: number }[]): Trail[] {
  const out: Trail[] = [], front = (s: { x: number; z: number; heading: number }, d: number, side = 0): [number, number] => [s.x + Math.sin(s.heading) * d + Math.cos(s.heading) * side, s.z + Math.cos(s.heading) * d - Math.sin(s.heading) * side];
  stalls.forEach((s, i) => {
    for (let j = 0; j < 14; j++) {
      const h = (k: number) => hash01(i * 977 + j * 131 + k * 53), [x, z] = front(s, 1.75 + 0.7 * h(1), (h(2) - 0.5) * 2.6), a = s.heading + (h(3) - 0.5) * 2.4, r = 3 + 11 * h(4);
      out.push(trail([x + Math.sin(a) * r, z + Math.cos(a) * r, x, z], 0.12, 1));
    }
    stalls.forEach((o, k) => {
      const d = Math.hypot(o.x - s.x, o.z - s.z);
      if (k > i && d < 45) out.push(d < 9 ? trail([...front(s, 3.4), ...front(o, 3.4)], 1.4, 8) : trail([...front(s, 2.6), ...front(o, 2.6)], 2.4, 3));
    });
  });
  return out;
}
