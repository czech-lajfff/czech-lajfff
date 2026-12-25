// Dřevěný kolotočový kůň ve skoku: vlastní model ze stejných průřezů ve třech podrobnostech, takže má silueta všude
// týž tvar. Počátek je vrchol sedla (sem dosedá jezdec), +z hlava, +x levý bok. Tyč prochází trupem v `POLE_Z`.
import * as THREE from 'three';
import { Carver, FINISH, ringAt, type Ring, type V3 } from './carver';

/** 0 = zdálky, 1 = nízká až vysoká kvalita zblízka, 2 = Ultra */
export type HorseDetail = 0 | 1 | 2;
export interface Coat { body: string; shade: string; mane: string; cloth: string; trim: string; saddle: string }

/** tyč před sedlem (m) */
export const POLE_Z = 0.27;
/** nejnižší kopyto pod sedlem (m) */
export const HOOF_Y = -0.93;
/** třmen pod chodidlem jezdce */
export const STIRRUP: V3 = [0.245, -0.53, 0.07];

export const COATS: readonly Coat[] = [
  { body: '#efe9dc', shade: '#b9b2a6', mane: '#c9a24a', cloth: '#a81f2c', trim: '#e6b94a', saddle: '#5b2c17' },
  { body: '#8a4a22', shade: '#54290f', mane: '#231712', cloth: '#1d5f8a', trim: '#e6b94a', saddle: '#c23a2b' },
  { body: '#d9a860', shade: '#a67432', mane: '#f3ead6', cloth: '#2c7350', trim: '#f0d27a', saddle: '#6d2434' },
  { body: '#35302f', shade: '#1a1716', mane: '#d8d2c6', cloth: '#7c3a8c', trim: '#e6b94a', saddle: '#c98a2c' },
];

const r = (x: number, y: number, z: number, w: number, h: number): Ring => ({ at: [x, y, z], w, h });
/** trup od zádi přes hřbet a hruď do vyklenutého krku */
const BODY: readonly Ring[] = [
  r(0, -0.185, -0.615, 0.05, 0.06), r(0, -0.185, -0.565, 0.125, 0.14), r(0, -0.2, -0.45, 0.172, 0.195), r(0, -0.23, -0.27, 0.172, 0.195),
  r(0, -0.25, -0.02, 0.168, 0.19), r(0, -0.24, 0.17, 0.17, 0.205), r(0, -0.19, 0.335, 0.158, 0.225), r(0, -0.075, 0.455, 0.122, 0.195),
  r(0, 0.075, 0.53, 0.09, 0.15), r(0, 0.23, 0.575, 0.072, 0.118), r(0, 0.365, 0.625, 0.064, 0.098), r(0, 0.45, 0.685, 0.058, 0.08), r(0, 0.468, 0.735, 0.04, 0.05),
];
/** hlava od týla k pyskům, sklopená k hrudi */
const HEAD: readonly Ring[] = [
  r(0, 0.525, 0.665, 0.034, 0.035), r(0, 0.5, 0.705, 0.062, 0.075), r(0, 0.44, 0.76, 0.069, 0.1), r(0, 0.365, 0.815, 0.058, 0.085),
  r(0, 0.29, 0.862, 0.043, 0.06), r(0, 0.225, 0.898, 0.04, 0.05), r(0, 0.175, 0.924, 0.045, 0.05), r(0, 0.14, 0.935, 0.032, 0.032),
];
const FRONT_LEFT: readonly Ring[] = [
  r(0.03, -0.12, 0.29, 0.07, 0.12), r(0.082, -0.23, 0.32, 0.082, 0.145), r(0.105, -0.34, 0.35, 0.066, 0.1), r(0.115, -0.415, 0.47, 0.047, 0.062), r(0.115, -0.46, 0.605, 0.039, 0.043),
  r(0.115, -0.545, 0.6, 0.027, 0.032), r(0.115, -0.66, 0.525, 0.024, 0.027), r(0.115, -0.715, 0.488, 0.031, 0.034), r(0.115, -0.765, 0.485, 0.028, 0.03),
];
const FRONT_RIGHT: readonly Ring[] = [
  r(0.03, -0.12, 0.29, 0.07, 0.12), r(0.082, -0.23, 0.32, 0.082, 0.145), r(0.105, -0.34, 0.37, 0.066, 0.1), r(0.115, -0.36, 0.51, 0.047, 0.06), r(0.115, -0.375, 0.655, 0.039, 0.043),
  r(0.115, -0.46, 0.675, 0.027, 0.032), r(0.115, -0.58, 0.625, 0.024, 0.027), r(0.115, -0.635, 0.595, 0.031, 0.034), r(0.115, -0.685, 0.6, 0.028, 0.03),
];
const HIND_LEFT: readonly Ring[] = [
  r(0.03, -0.1, -0.45, 0.08, 0.13), r(0.075, -0.21, -0.435, 0.1, 0.18), r(0.1, -0.33, -0.41, 0.09, 0.145), r(0.112, -0.44, -0.455, 0.058, 0.088), r(0.115, -0.55, -0.585, 0.037, 0.05),
  r(0.115, -0.61, -0.62, 0.032, 0.036), r(0.115, -0.73, -0.625, 0.026, 0.029), r(0.115, -0.795, -0.61, 0.033, 0.036), r(0.115, -0.84, -0.585, 0.029, 0.031),
];
const HIND_RIGHT: readonly Ring[] = [
  r(0.03, -0.1, -0.45, 0.08, 0.13), r(0.075, -0.21, -0.445, 0.1, 0.18), r(0.1, -0.32, -0.44, 0.09, 0.145), r(0.112, -0.415, -0.52, 0.058, 0.088), r(0.115, -0.49, -0.68, 0.037, 0.05),
  r(0.115, -0.545, -0.73, 0.032, 0.036), r(0.115, -0.655, -0.775, 0.026, 0.029), r(0.115, -0.715, -0.79, 0.033, 0.036), r(0.115, -0.76, -0.775, 0.029, 0.031),
];
const LEGS = [[FRONT_LEFT, false], [FRONT_RIGHT, true], [HIND_LEFT, false], [HIND_RIGHT, true]] as const;

/** bod nad povrchem trupu v místě `t`, `a` = úhel od hřbetu k levému boku */
function onBody(t: number, a: number, lift: number): V3 {
  const q = ringAt(BODY, t), p = ringAt(BODY, Math.max(0, t - 0.05)), n = ringAt(BODY, Math.min(BODY.length - 1, t + 0.05));
  const ty = n.at[1] - p.at[1], tz = n.at[2] - p.at[2], l = Math.hypot(ty, tz);
  const c = Math.cos(a) * (q.h + lift);
  return [Math.sin(a) * (q.w + lift), q.at[1] + (tz / l) * c, q.at[2] - (ty / l) * c];
}

/** barva srsti: světlejší hřbet, tmavší břicho a nohy; bělouš má v Ultra jemné skvrny */
function hide(coat: Coat, detail: HorseDetail): (x: number, y: number, z: number) => THREE.Color {
  const light = new THREE.Color(coat.body), dark = new THREE.Color(coat.shade), out = new THREE.Color(), dapple = coat === COATS[0] && detail === 2;
  return (x, y, z) => {
    let k = THREE.MathUtils.smoothstep(-y, 0.18, 0.75) * 0.75 + THREE.MathUtils.smoothstep(z, 0.86, 0.94) * 0.55;
    if (dapple && z < 0.3 && y > -0.5) k += 0.3 * Math.max(0, Math.sin(z * 47 + Math.sin(y * 30)) * Math.sin(y * 52 + x * 20));
    return out.copy(light).lerp(dark, Math.min(1, k));
  };
}

export function horseGeometry(coat: Coat, detail: HorseDetail): THREE.BufferGeometry {
  const c = new Carver(), fine = detail === 2, coatPaint = hide(coat, detail);
  const sides = [5, 8, 18][detail], limb = [3, 5, 10][detail], sub = [1, 1, 3][detail];
  const lacquer = FINISH.lacquer, gold = FINISH.gold, { trim, mane, cloth } = coat;
  const thin = (rings: readonly Ring[]) => detail ? rings : rings.filter((_, i) => i === rings.length - 1 || i % 2 === 0);
  c.tube(thin(BODY), { sides, sub, paint: coatPaint, finish: lacquer });
  c.tube(thin(HEAD), { sides: fine ? 16 : limb + 1, sub, paint: coatPaint, finish: lacquer });
  for (const [rings, mirror] of LEGS) {
    c.tube(thin(rings), { sides: limb, sub: fine ? 3 : 1, mirror, paint: coatPaint, finish: lacquer });
    const [a, b] = [rings[rings.length - 2].at, rings[rings.length - 1].at], l = Math.hypot(b[1] - a[1], b[2] - a[2]);
    const dy = (b[1] - a[1]) / l, dz = (b[2] - a[2]) / l, at = (s: number): V3 => [b[0], b[1] + dy * s, b[2] + dz * s];
    c.tube([{ at: at(-0.012), w: 0.034, h: 0.036 }, { at: at(0.06), w: 0.045, h: 0.05 }], { sides: limb, mirror, flatEnd: true, paint: coat === COATS[3] ? '#b98a2e' : '#2b2320', finish: lacquer });
  }

  // hříva: prameny od hřebene krku, na vnějším (pravém) boku delší
  const locks = [3, 6, 15][detail], lockSides = [3, 3, 6][detail], lockSub = fine ? 3 : 1;
  for (let i = 0; i < locks; i++) {
    const t = 7.1 + (i / (locks - 1)) * 4.3, wave = Math.sin(i * 2.4) * 0.015;
    for (const s of [-1, 1]) {
      const long = (s < 0 ? 1 : 0.62) * (0.85 + 0.15 * Math.sin(i * 1.7)), wide = (fine ? 0.026 : 0.04) * (s < 0 ? 1 : 0.85);
      const top = onBody(t, s * 0.05, 0.012), a = onBody(t, s * 0.62, 0.028), b = onBody(t - 0.35 * long, s * 1.05, 0.034), e = onBody(t - 0.75 * long, s * 1.45, 0.022);
      const down = 0.06 * long;
      c.tube([
        { at: top, w: wide * 0.8, h: 0.02 }, { at: [a[0], a[1], a[2] - 0.012], w: wide, h: 0.022 },
        { at: [b[0], b[1] - down * 0.5, b[2] - 0.035 + wave], w: wide * 0.9, h: 0.018 }, { at: [e[0], e[1] - down, e[2] - 0.05 - wave], w: 0.006, h: 0.006 },
      ], { sides: lockSides, sub: lockSub, paint: mane, finish: lacquer });
    }
  }
  if (detail) for (const s of fine ? [-1, 0, 1] : [0]) c.tube([r(s * 0.016, 0.54, 0.66, 0.02, 0.018), r(s * 0.03, 0.565, 0.735, 0.022, 0.018), r(s * 0.034, 0.49, 0.812, 0.016, 0.014), r(s * 0.02, 0.425, 0.848, 0.004, 0.004)], { sides: lockSides, sub: lockSub, paint: mane, finish: lacquer });
  // ohon ve vlně
  for (let i = 0; i < [1, 2, 5][detail]; i++) {
    const s = fine ? (i - 2) * 0.02 : detail ? (i - 0.5) * 0.03 : 0, k = fine ? 1 : 1.5, d = Math.abs(i - (fine ? 2 : 0)) * 0.03;
    c.tube([r(s * 0.4, -0.12, -0.585, 0.02 * k, 0.022 * k), r(s, -0.07 - d * 0.4, -0.69, 0.028 * k, 0.03 * k), r(s * 1.6, -0.17 - d, -0.785, 0.033 * k, 0.034 * k),
      r(s * 2, -0.34 - d, -0.8 + d, 0.034 * k, 0.034 * k), r(s * 1.6, -0.5 + d, -0.86, 0.022 * k, 0.022 * k), r(s, -0.58 + d, -0.92, 0.005, 0.005)],
    { sides: lockSides + (fine ? 2 : 0), sub: lockSub, paint: mane, finish: lacquer });
  }

  // uši, oči, nozdry
  for (const s of [-1, 1]) {
    c.tube([r(s * 0.036, 0.52, 0.688, 0.019, 0.013), r(s * 0.044, 0.572, 0.684, 0.021, 0.013), r(s * 0.043, 0.632, 0.7, 0.003, 0.003)], { sides: detail ? limb : 3, sub: fine ? 3 : 1, paint: coatPaint, finish: lacquer });
    if (!detail) continue;
    c.ball([s * 0.061, 0.442, 0.778], [0.013, 0.018, 0.018], '#0d0a09', lacquer, fine ? 10 : 4, fine ? 8 : 3);
    if (fine) {
      c.ball([s * 0.0705, 0.449, 0.784], [0.0035, 0.004, 0.004], '#ffffff', lacquer, 6, 4);
      c.tube([r(s * 0.055, 0.466, 0.75, 0.007, 0.006), r(s * 0.068, 0.468, 0.778, 0.009, 0.007), r(s * 0.055, 0.448, 0.806, 0.006, 0.005)], { sides: 6, sub: 3, paint: coatPaint, finish: lacquer });
      c.ball([s * 0.037, 0.186, 0.944], [0.01, 0.014, 0.009], '#2a1614', FINISH.matte, 8, 6);
      c.wire([[s * 0.041, 0.188, 0.895], [s * 0.043, 0.163, 0.915], [s * 0.02, 0.146, 0.948]], 0.0045, { paint: '#3a1f1a', sub: 3 });
    }
  }

  // pokrývka pod sedlem s vlnitým okrajem, sedlo s přední a zadní rozsochou
  const span = [3, 4, 20][detail], arc = [4, 6, 14][detail];
  const hem = (u: number) => 1.3 + (fine ? 0.07 * Math.abs(Math.sin(u * Math.PI * 5)) : 0);
  const clothAt = (lift: number) => (u: number, w: number): V3 => {
    const edge = Math.min(u, 1 - u, w, 1 - w) < 1e-6;
    return onBody(2.75 + u * 2.35, (w * 2 - 1) * hem(u), edge ? 0.001 : lift);
  };
  c.patch(span, arc, clothAt(0.012), cloth, FINISH.matte);
  if (detail) {
    for (const s of [-1, 1]) {
      const line: V3[] = [];
      for (let i = 0; i <= (fine ? 30 : 4); i++) line.push(onBody(2.78 + (i / (fine ? 30 : 4)) * 2.29, s * (hem(i / (fine ? 30 : 4)) - 0.04), 0.015));
      c.wire(line, fine ? 0.009 : 0.013, { sides: fine ? 6 : 3, paint: trim, finish: gold });
    }
    for (const t of [2.79, 5.06]) {
      const line: V3[] = [];
      for (let i = 0; i <= (fine ? 14 : 3); i++) line.push(onBody(t, -1.25 + (i / (fine ? 14 : 3)) * 2.5, 0.015));
      c.wire(line, fine ? 0.009 : 0.013, { sides: fine ? 6 : 3, paint: trim, finish: gold });
    }
  }
  const seat = (u: number, w: number): V3 => {
    const a = (w * 2 - 1) * 0.98, rim = Math.min(u, 1 - u, w, 1 - w) < 1e-6 ? 0 : 1, end = Math.abs(u * 2 - 1), mid = 1 - Math.abs(w * 2 - 1);
    const rise = 0.03 + 0.075 * end ** 4 * mid;
    return onBody(3.05 + u * 1.72, a * (1 - 0.18 * end), rim ? rise : fine ? 0.012 : 0.022);
  };
  c.patch([3, 5, 16][detail], [2, 4, 12][detail], seat, coat.saddle, lacquer);
  if (!detail) return c.build();

  // postroj: podbřišník, prsní řemen, ohlávka, uzda s otěžemi
  const strap = fine ? 0.007 : 0.011;
  c.band(BODY, 4.25, 4.5, strap, sides, trim, gold);
  c.band(BODY, 6.55, 6.82, strap, sides, cloth, lacquer);
  c.band(HEAD, 4.35, 4.62, strap, fine ? 16 : 7, trim, gold);
  c.band(HEAD, 1.62, 1.8, strap, fine ? 16 : 7, cloth, lacquer);
  if (fine) {
    c.band(BODY, 6.5, 6.55, 0.01, sides, trim, gold); c.band(BODY, 6.82, 6.87, 0.01, sides, trim, gold);
    c.band(BODY, 1.75, 1.9, strap, sides, cloth, lacquer);
    // růžice na prsou, kamínky na řemenech
    for (let i = 0; i < 9; i++) { const [x, y, z] = onBody(6.68, Math.PI + (i - 4) * 0.36, 0.012); c.ball([x, y, z], [0.014, 0.014, 0.014], i % 2 ? '#2f8f6a' : trim, i % 2 ? lacquer : gold, 7, 5); }
  }
  for (const s of [-1, 1]) {
    c.wire([[s * 0.062, 0.455, 0.735], [s * 0.052, 0.36, 0.83], [s * 0.046, 0.262, 0.872]], fine ? 0.006 : 0.009, { sides: fine ? 6 : 3, sub: fine ? 3 : 1, paint: cloth, finish: lacquer });
    c.wire([[s * 0.047, 0.245, 0.888], [s * 0.1, 0.13, 0.75], [s * 0.125, 0.07, 0.56], [s * 0.1, 0.055, 0.33], [s * 0.03, 0.05, 0.18]], fine ? 0.006 : 0.009, { sides: fine ? 6 : 3, sub: fine ? 5 : 1, paint: cloth, finish: lacquer });
    if (fine) c.ball([s * 0.05, 0.245, 0.885], [0.007, 0.016, 0.016], trim, gold, 10, 6);
    // třmen na řemeni
    const [sx, sy, sz] = STIRRUP;
    c.wire([[s * 0.17, -0.14, sz - 0.01], [s * 0.21, -0.27, sz], [s * sx, sy + 0.14, sz]], fine ? 0.008 : 0.01, { sides: fine ? 6 : 3, sub: fine ? 3 : 1, paint: '#4a2a18', finish: lacquer });
    c.wire([[s * sx, sy + 0.14, sz], [s * (sx - 0.055), sy + 0.06, sz], [s * (sx - 0.055), sy, sz], [s * (sx + 0.055), sy, sz], [s * (sx + 0.055), sy + 0.06, sz], [s * sx, sy + 0.14, sz]], fine ? 0.007 : 0.01, { sides: fine ? 6 : 3, sub: fine ? 3 : 1, paint: trim, finish: gold });
  }
  return c.build();
}
