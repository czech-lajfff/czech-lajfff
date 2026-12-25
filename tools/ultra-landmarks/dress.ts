// Oděvy, vlasy a pokrývky hlavy soch (statues.ts, charles.ts) nad postavou ze sculpt.ts.
import { add, ball, cap, drape, hang, mix, noise, sheet, strands, union, type Block, type Figure, type Pose, type Sdf, type V3 } from './sculpt';

export interface Statue { block: () => Block; min: V3; max: V3; h?: number; tris?: number }
const lower = (p: V3, y: number): V3 => [p[0], y, p[2]];
/** roucho od ramen k zemi podle póze: trup, sukně napnutá mezi nohama, záhyby */
export function robe(f: Figure, o: { hem?: number; flare?: number; folds?: number; depth?: number; belt?: number; seed?: number; loose?: number; trail?: V3 } = {}): Sdf {
  const A = f.at, hem = o.hem ?? 0.03, fl = o.flare ?? 0.06, w = o.loose ?? 0;
  const sh = (s: 'L' | 'R') => mix(A.CHEST, A[`${s}_UPPER_ARM`], 0.52), hip = (s: 'L' | 'R') => add(A[`${s}_THIGH`], [0, 0.06, -0.01]);
  const torso = union(0.09, cap(add(sh('L'), [0, 0.02, 0]), hip('L'), 0.1 + w, 0.115 + w), cap(add(sh('R'), [0, 0.02, 0]), hip('R'), 0.1 + w, 0.115 + w),
    cap(A.L_UPPER_ARM, A.R_UPPER_ARM, 0.068, 0.068), ball(add(A.PELVIS, [0, 0.02, -0.03]), 0.15 + w));
  const kl = A.L_SHIN, kr = A.R_SHIN, al = lower(A.L_FOOT, hem), ar = lower(A.R_FOOT, hem), hl = hip('L'), hr = hip('R'), r = 0.115 + w, k = 0.1 + fl * 0.4 + w, b = 0.1 + fl + w;
  const skirt = union(0.07, sheet(hl, hr, kl, r, r, k), sheet(hr, kr, kl, r, k, k), sheet(kl, kr, al, k, k, b), sheet(kr, ar, al, k, b, b), ...(o.trail ? [sheet(al, ar, o.trail, b, b, 0.05)] : []));
  const top = add(A.PELVIS, [0, 0.12, 0]), foot = mix(al, ar, 0.5), cloth = union(0.06, hang(torso, add(A.CHEST, [0, 0.1, 0]), top, 11, 0.006, 0.014, o.seed ?? 1), hang(skirt, top, foot, o.folds ?? 11, 0.014, o.depth ?? 0.045, (o.seed ?? 1) + 3));
  const by = o.belt === undefined ? 0 : A.PELVIS[1] + o.belt;
  return (x, y, z) => Math.max(cloth(x, y, z) + (o.belt === undefined ? 0 : 0.028 * Math.exp(-(((y - by) / 0.035) ** 2))), hem - 0.03 - y, y - A.CHEST[1] - 0.225 + Math.abs(x) * 0.35);
}
/** rukáv od ramene k zápěstí, `wide` šířka u ruky, `drop` cíp visící dolů */
export function sleeve(f: Figure, s: 'L' | 'R', wide = 0.07, drop = 0, seed = 2): Sdf {
  const a = f.at[`${s}_UPPER_ARM`], e = f.at[`${s}_FOREARM`], h = mix(e, f.at[`${s}_HAND`], 0.9), list = [cap(a, e, 0.08, 0.072), cap(e, h, 0.07, wide)];
  if (drop) list.push(sheet(e, h, add(mix(e, h, 0.85), [0, -drop, 0]), 0.05, 0.05, 0.03));
  return drape(union(0.03, ...list), a, h, 5, 0.016, seed);
}
export const beard = (f: Figure, len = 0.12, wide = 0.06, seed = 3): Sdf => {
  const c = f.near('HEAD', [0, 0.075, 0.105]), t = f.near('HEAD', [0, 0.075 - len, 0.11]);
  return strands(union(0.03, cap(c, t, wide, wide * 0.45), cap(f.near('HEAD', [0.06, 0.11, 0.06]), c, 0.022, 0.03), cap(f.near('HEAD', [-0.06, 0.11, 0.06]), c, 0.022, 0.03),
    cap(f.near('HEAD', [0.03, 0.1, 0.135]), f.near('HEAD', [-0.03, 0.1, 0.135]), 0.012)), 0.012, 60, seed);
};
/** vlnité vlasy: čepice kolem lebky s prameny až k `len` pod uši */
export const mane = (f: Figure, len = 0.1, r = 0.112, seed = 5): Sdf => {
  const face = f.near('HEAD', [0, 0.145, 0.13]), c = ball(face, 0.084, 0.94, 1.32, 1);
  const lock = (x: number): Sdf => union(0.03, cap(f.near('HEAD', [x * 0.93, 0.215, 0.02]), f.near('HEAD', [x * 1.08, 0.19 - len, 0.005]), 0.034, 0.03), cap(f.near('HEAD', [x * 0.85, 0.2, -0.04]), f.near('HEAD', [x, 0.17 - len, -0.045]), 0.04, 0.034));
  const cap0 = strands(union(0.03, ball(f.near('HEAD', [0, 0.195, 0.012]), r, 0.88, 0.98, 1.04), lock(0.088), lock(-0.088), cap(f.near('HEAD', [0, 0.17, -0.055]), f.near('HEAD', [0, 0.17 - len, -0.075]), 0.075, 0.055)), 0.014, 46, seed);
  return (x, y, z) => Math.max(cap0(x, y, z), -c(x, y, z));
};
export const rough = (f: Sdf, amp: number, freq: number, seed = 0): Sdf => (x, y, z) => { const d = f(x, y, z); return d > 0.1 ? d : d + amp * (noise(x * freq + seed, y * freq, z * freq) + 0.5 * noise(x * freq * 2.3, y * freq * 2.3, z * freq * 2.3 + seed) - 0.75); };
export const base = (): Sdf => rough(ball([0, -0.01, 0], 0.4, 1, 0.16, 0.9), 0.02, 9);
/** plášť přes rameno a šikmo přes boky */
export const sash = (f: Figure, s: 'L' | 'R', seed: number): Sdf => {
  const A = f.at, o = s === 'L' ? 'R' : 'L', k = s === 'L' ? 1 : -1;
  return hang(union(0.05, sheet(add(A[`${s}_UPPER_ARM`], [0, 0.0, 0.03]), add(A[`${o}_THIGH`], [-0.06 * k, 0.12, 0.02]), add(A[`${s}_THIGH`], [0.08 * k, 0.02, 0.02]), 0.085, 0.09, 0.09), sheet(add(A[`${o}_THIGH`], [-0.06 * k, 0.12, 0.02]), add(A[`${s}_THIGH`], [0.08 * k, 0.05, 0.02]), add(A[`${s}_SHIN`], [0.02 * k, -0.02, 0.05]), 0.09, 0.09, 0.08)), A.CHEST, add(A.PELVIS, [0, -0.2, 0]), 12, 0.02, 0.04, seed, 2);
};
/** kniha nebo deska: poloviční rozměry a sklon kolem osy x */
export const slab = (c: V3, a: number, b: number, d: number, tilt: number): Sdf => { const s = Math.sin(tilt), q = Math.cos(tilt); return (x, y, z) => { const X = Math.abs(x - c[0]) - a, u = y - c[1], v = z - c[2], Y = Math.abs(u * q + v * s) - b, Z = Math.abs(-u * s + v * q) - d; return Math.max(X, Y, Z); }; };

/** záporné otočení x = vpřed; ruce v ose těla */
export const PRAY: Pose = { L_UPPER_ARM: [-22, 0, 6], R_UPPER_ARM: [-22, 0, -6], L_FOREARM: [-108, -38, 0], R_FOREARM: [-108, 38, 0], L_HAND: [-12, 0, -10], R_HAND: [-12, 0, 10] };
