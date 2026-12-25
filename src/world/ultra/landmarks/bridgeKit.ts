// Společná stavebnice kamenných mostů v Ultra (Palackého most, most Legií): čtyřúhelníky lícem ven, plochy podél líce,
// tažené profily a řady kvádrů. Osa mostu je v `at` (staničení, odsazení, výška) a `dir` (směr v týchž osách).
import * as THREE from 'three';
import type { Mason, P2, Stone } from './mason';

type V3 = THREE.Vector3;
/** bod líce: staničení, odsazení od osy a směr ven v osách mostu */
export interface Spot { s: number; o: number; ns: number; no: number }
export type Path = (t: number) => Spot;

/** spára mezi kvádry (m) */
const GAP = 0.007;
export const random = (a: number, b: number) => { const h = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return h - Math.floor(h); };
export const range = (a: number, b: number, step: number, shift = 0) => {
  const out = [a];
  for (let t = Math.ceil((a - shift) / step) * step + shift; t < b - 0.2; t += step) if (t > a + 0.2) out.push(t);
  return [...out, b];
};
export const level = (y: number) => () => y;

export function bridgeKit(m: Mason, at: (s: number, o: number, y: number) => V3, dir: (s: number, y: number, o: number) => V3) {
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  /** čtyřúhelník lícem k normále; se čtyřmi normálami se stínuje hladce */
  const quad = (p: [V3, V3, V3, V3], n: V3 | [V3, V3, V3, V3], st: Stone, uv: [P2, P2, P2, P2] | null = null, ao: [number, number, number, number] = [1, 1, 1, 1]) => {
    const out = Array.isArray(n) ? n[0].clone().add(n[2]) : n;
    const back = e1.subVectors(p[2], p[0]).cross(e2.subVectors(p[3], p[1])).dot(out) < 0;
    const [i, j, k, l] = back ? [0, 3, 2, 1] : [0, 1, 2, 3];
    for (const [a, b, c] of [[i, j, k], [i, k, l]])
      m.tri(p[a], p[b], p[c], st, Array.isArray(n) ? [n[a], n[b], n[c]] : null, uv && [uv[a], uv[b], uv[c]], [ao[a], ao[b], ao[c]]);
  };

  /** plocha mezi dvěma body dráhy, výškami a vyložením dole a nahoře */
  const patch = (path: Path, t0: number, t1: number, y0: (s: number) => number, y1: (s: number) => number, g0: number, g1: number, st: Stone, ao: [number, number] = [1, 1], down = false) => {
    const a = path(t0), b = path(t1), out = (q: Spot, g: number, y: number) => at(q.s + q.ns * g, q.o + q.no * g, y);
    const lo = [y0(a.s), y0(b.s)], hi = [y1(a.s), y1(b.s)];
    // oříznutá plocha s vrškem pod spodkem se vynechá; profil vedený shora dolů (`down`) je naopak vnitřní líc
    if (!down && hi[0] - lo[0] < 1e-4 && hi[1] - lo[1] < 1e-4 && Math.abs(g1 - g0) < 1e-4) return;
    const rise = (hi[0] + hi[1] - lo[0] - lo[1]) / 2, l = Math.hypot(rise, g1 - g0) || 1;
    const n = (q: Spot) => dir(q.ns * rise / l, (g0 - g1) / l, q.no * rise / l), na = n(a), nb = n(b);
    // na ležatých plochách se textura odměřuje napříč; podle výšky by se protáhla do podélných pruhů
    const lying = Math.abs(g1 - g0) > Math.abs(rise), v = lying ? [lo[0] + g1 - g0, lo[1] + g1 - g0] : hi;
    quad([out(a, g0, lo[0]), out(b, g0, lo[1]), out(b, g1, hi[1]), out(a, g1, hi[0])], [na, nb, nb, na], st,
      [[t0, lo[0]], [t1, lo[1]], [t1, v[1]], [t0, v[0]]], [ao[0], ao[0], ao[1], ao[1]]);
  };
  /** profil [vyložení, výška] tažený podél dráhy; `up` výškou sleduje mostovku */
  const sweep = (path: Path, stops: number[], profile: P2[], up: (s: number) => number, st: Stone | ((i: number) => Stone)) => {
    for (let i = 1; i < stops.length; i++) for (let k = 1; k < profile.length; k++) {
      const [g0, h0] = profile[k - 1], [g1, h1] = profile[k];
      patch(path, stops[i - 1], stops[i], s => up(s) + h0, s => up(s) + h1, g0, g1, typeof st === 'function' ? st(k) : st, undefined, h1 < h0);
    }
  };
  /** řada kvádrů: každý má vlastní odstín, u bosáže i sražené hrany */
  const row = (path: Path, stops: number[], arc: number, y0: (s: number) => number, y1: (s: number) => number, g: number, boss: number, pick: (i: number) => Stone) => {
    for (let i = 1; i < stops.length; i++) {
      const a = stops[i - 1] + GAP, b = stops[i] - GAP, st = pick(i), n = Math.max(1, Math.ceil((b - a) / arc));
      for (let j = 0; j < n; j++) {
        const u = a + (b - a) * j / n, v = a + (b - a) * (j + 1) / n, lo = (s: number) => y0(s) + GAP, hi = (s: number) => y1(s) - GAP;
        if (!boss) { patch(path, u, v, lo, hi, g, g, st); continue; }
        patch(path, u, v, lo, s => lo(s) + 0.05, g, g + boss, st, [0.6, 1]);
        patch(path, u, v, s => lo(s) + 0.05, s => hi(s) - 0.05, g + boss, g + boss, st);
        patch(path, u, v, s => hi(s) - 0.05, hi, g + boss, g, st);
      }
    }
  };
  /** půlkruh kolem středu [s, side·c]; parametr je délka oblouku */
  const half = (s: number, side: number, c: number, r: number, across = r): Path => t => {
    const a = t / r, x = Math.cos(a), y = Math.sin(a), l = Math.hypot(x / r, y / across);
    return { s: s + r * x, o: side * (c + across * y), ns: x / r / l, no: side * y / across / l };
  };
  return { quad, patch, sweep, row, half };
}
