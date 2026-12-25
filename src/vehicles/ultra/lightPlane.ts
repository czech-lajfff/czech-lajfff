// Lehké letadlo Ultra s horním křídlem (rozpětí 10 m, délka 7,7 m): trup, prosklená kabina pro čtyři, místo pilota,
// křídlo se vzpěrami, ocasní plochy a podvozek. Země je v y = 0, příď míří k +z, levá strana je +x. Rozměry drží
// jednoduchý model `planeModel`. Obecný tvar bez značek. Čistá logika bez DOM, počítá ji worker. Vrtule je zvlášť.
import * as THREE from 'three';
import { DETAIL } from './carShell';
import { carSeat, panel } from './interior';
import { grid, pane, type V3 } from './motorboat';
import { MAT, Parts, wheelParts, type MatId } from './parts';
import { CABIN_FLOOR, FLIGHT_DISPLAY, PILOT_SEAT, POWER_LEVER, YOKE } from './planeCabin';
import { RIM_RADIUS } from './steeringRim';

const WIDEST = 1.2, BELT = 1.6, ROOF = 2.15, BACK = -0.85, SCUTTLE = 1.42;
type Ring = { z: number; low: number; top: number; half: number; round: number; /** výška nejširšího místa, jinak střed */ mid?: number };
const TAIL: Ring[] = [
  { z: BACK, low: 0.7, top: ROOF, half: 0.58, round: 0.42, mid: WIDEST }, { z: -1.5, low: 0.84, top: 2.06, half: 0.47, round: 0.5 },
  { z: -2.4, low: 1.14, top: 1.98, half: 0.3, round: 0.62 }, { z: -3.4, low: 1.5, top: 1.95, half: 0.12, round: 0.75 }, { z: -3.85, low: 1.68, top: 1.92, half: 0.03, round: 0.9 },
];
const COWL: Ring[] = [
  { z: SCUTTLE, low: 0.7, top: 1.62, half: 0.58, round: 0.42, mid: WIDEST }, { z: 1.8, low: 0.72, top: 1.6, half: 0.555, round: 0.46 }, { z: 2.6, low: 0.77, top: 1.57, half: 0.5, round: 0.52 },
  { z: 3.25, low: 0.84, top: 1.53, half: 0.42, round: 0.62 }, { z: 3.52, low: 0.92, top: 1.47, half: 0.33, round: 0.75 }, { z: 3.6, low: 1.0, top: 1.42, half: 0.24, round: 0.85 },
];
/** bod půlobvodu průřezu, k 0 dole uprostřed až 1 nahoře uprostřed */
function ringAt(r: Ring, k: number): V3 {
  const a = (k - 0.5) * Math.PI, e = r.round, sq = (v: number) => Math.sign(v) * Math.abs(v) ** e;
  const mid = r.mid ?? (r.low + r.top) / 2, s = sq(Math.sin(a));
  return [r.half * sq(Math.cos(a)), mid + (s < 0 ? mid - r.low : r.top - mid) * s, r.z];
}
/** průřezy zahuštěné hladkou křivkou */
function smooth(rings: readonly Ring[], n: number): Ring[] {
  const f = (z: number): Ring => {
    const i = Math.max(1, rings.findIndex((r) => Math.abs(r.z - rings[0].z) >= Math.abs(z - rings[0].z) - 1e-9)), a = rings[i - 1], b = rings[i], t = (z - a.z) / (b.z - a.z);
    const p = rings[Math.max(0, i - 2)], q = rings[Math.min(rings.length - 1, i + 1)];
    const at = (k: 'low' | 'top' | 'half' | 'round') => at4([p[k], a[k], b[k], q[k]]), centre = (r: Ring) => r.mid ?? (r.low + r.top) / 2;
    const at4 = ([kp, ka, kb, kq]: readonly number[]) => {
      const d = b.z - a.z, m0 = i > 1 ? (kb - kp) / (b.z - p.z) * d : kb - ka, m1 = i < rings.length - 1 ? (kq - ka) / (q.z - a.z) * d : kb - ka, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ka + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * kb + (t3 - t2) * m1;
    };
    return { z, low: at('low'), top: at('top'), half: Math.max(0.01, at('half')), round: at('round'), mid: at4([centre(p), centre(a), centre(b), centre(q)]) };
  };
  const z0 = rings[0].z, z1 = rings[rings.length - 1].z;
  return Array.from({ length: n + 1 }, (_, i) => f(z0 + (z1 - z0) * i / n));
}

/** profil křídla: podíl hloubky od náběžné hrany a poloviční tloušťka vůči hloubce */
const foil = (t: number, thick: number) => thick * 2.97 * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1036 * t ** 4) * 1.68;
/** plocha s profilem: řezy s náběžnou hranou `at`, hloubkou a svislou nebo vodorovnou tloušťkou */
function airfoil(P: Parts, cuts: readonly { at: V3; chord: number }[], thick: number, n: number, mat: (part: number) => MatId, upright = false, both = true): void {
  const ts = Array.from({ length: n + 1 }, (_, i) => (1 - Math.cos(i / n * Math.PI)) / 2);
  const ring = (c: { at: V3; chord: number }) => [...ts.map((t) => [t, foil(t, thick)] as const).reverse(), ...ts.slice(1).map((t) => [t, -foil(t, thick) * 0.7] as const)]
    .map(([t, h]): V3 => (upright ? [c.at[0] + h * c.chord, c.at[1], c.at[2] - t * c.chord] : [c.at[0], c.at[1] + h * c.chord, c.at[2] - t * c.chord]));
  const rows = cuts.map(ring);
  for (let i = 1; i < rows.length; i++) grid(P, [rows[i - 1], rows[i]], mat(i - 1), upright, both);
  // uzavřený konec
  const end = rows[rows.length - 1], mid = end.map((_, i): V3 => { const p = end[Math.min(i, end.length - 1 - i)], q = end[Math.max(i, end.length - 1 - i)]; return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, p[2]]; });
  grid(P, [end, mid], mat(rows.length - 2), upright, both);
}

/** `lever` = plynová páka, otáčí se kolem `POWER_LEVER.at`; `gear` = vysunutý podvozek */
export function lightPlane(level: keyof typeof DETAIL, gear: boolean): { body: THREE.BufferGeometry; glass: THREE.BufferGeometry; steering?: THREE.BufferGeometry; lever?: THREE.BufferGeometry } {
  const { fine, bare } = DETAIL[level], P = new Parts(), seg = fine ? 3 : bare ? 0 : 1, sides = fine ? 12 : bare ? 4 : 7, around = fine ? 28 : bare ? 8 : 16;
  const skin = (rings: readonly Ring[], from: number, to: number, mat: MatId, flip: boolean, n = around) =>
    grid(P, rings.map((r) => Array.from({ length: n + 1 }, (_, k) => ringAt(r, from + (to - from) * k / n))), mat, flip);
  /** podíl obvodu ve výšce y */
  const level01 = (r: Ring, y: number) => { let a = 0, b = 1; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (ringAt(r, m)[1] < y) a = m; else b = m; } return (a + b) / 2; };

  // ---------- trup: ocas, spodek kabiny, kryt motoru ----------
  const tail = smooth(TAIL, fine ? 26 : bare ? 4 : 12), cowl = smooth(COWL, fine ? 30 : bare ? 4 : 14);
  skin(tail, 0, 1, MAT.PAINT, true);
  { const e = tail[tail.length - 1], c = Array.from({ length: around + 1 }, (_, k) => ringAt(e, k / around)); grid(P, [c, c.map(([, y, z]): V3 => [0, y, z])], MAT.PAINT, true); }
  const cab = Array.from({ length: (fine ? 10 : 3) + 1 }, (_, i, ): Ring => ({ ...TAIL[0], z: BACK + (SCUTTLE - BACK) * i / (fine ? 10 : 3) })), belt = level01(TAIL[0], BELT);
  skin(cab, 0, belt, MAT.PAINT, false);
  skin(cowl, 0, 1, MAT.PAINT, false);
  // náběh mezi kapotou, bokem kabiny a spodní hranou čelního skla
  {
    const m = fine ? 14 : 5, r: Ring = { ...cowl[0], z: SCUTTLE + 0.16, half: 0.575, top: 1.615 }, k0 = level01(r, WIDEST);
    const edge = (k: number): V3 => (k < 0.5 ? [0.58, WIDEST + (BELT - WIDEST) * k * 2, SCUTTLE] : [0.565 * (2 - 2 * k), BELT + 0.012 + 0.04 * Math.sin((k - 0.5) * Math.PI), SCUTTLE + 0.12 * Math.sin((k - 0.5) * Math.PI)]);
    grid(P, [Array.from({ length: m + 1 }, (_, i) => edge(i / m)), Array.from({ length: m + 1 }, (_, i) => ringAt(r, k0 + (1 - k0) * i / m))], MAT.PAINT);
  }
  // pruh podél trupu a červená příď
  for (const [rings, flip, out] of [[tail, true, 0.004], [[...cab, { ...cab[cab.length - 1], z: SCUTTLE + 0.17, half: 0.576 }], false, 0.005], [cowl, false, 0.004]] as const)
    grid(P, rings.map((r) => [1.2, 1.24, 1.28, 1.32].map((y): V3 => { const h = Math.min(r.top - 0.04, Math.max(r.low + 0.04, y + Math.max(0, BACK - r.z) * 0.2)), p = ringAt(r, level01(r, h)); return [p[0] + out, p[1], p[2]]; })), MAT.LAK_RED, flip);
  const nose = cowl.filter((r) => r.z > 3.2).map((r) => ({ ...r, low: r.low - 0.004, top: r.top + 0.004, half: r.half + 0.004 }));
  skin(nose, 0, 1, MAT.LAK_RED, false);
  { const r = nose[nose.length - 1]; grid(P, [Array.from({ length: around + 1 }, (_, k) => ringAt(r, k / around)), Array.from({ length: around + 1 }, (): V3 => [0, 1.22, r.z + 0.02])], MAT.LAK_RED); }
  if (!bare) {
    // sání chladiče, výfuk, spáry krytu a dveří
    for (const s of [-1, 1]) P.box([0.17, 0.12, 0.05], [s * 0.17, 1.24, 3.59], MAT.GAP, { r: 0.045, seg });
    P.box([0.2, 0.07, 0.06], [0, 0.99, 3.56], MAT.GAP, { r: 0.03, seg });
    P.tube([[-0.18, 0.86, 2.3], [-0.19, 0.7, 2.2], [-0.2, 0.62, 2.05]], 0.03, MAT.STEEL, { sides });
    for (const z of [1.62, 2.75]) { const r = smooth(COWL, 200).reduce((a, b) => (Math.abs(b.z - z) < Math.abs(a.z - z) ? b : a)); P.tube(Array.from({ length: 13 }, (_, k) => { const p = ringAt(r, 0.06 + 0.88 * k / 12); return [p[0] + 0.001, p[1], p[2]] as V3; }), 0.004, MAT.GAP, { both: true, sides: 4, steps: around }); }
    const door: V3[] = [[0.582, BELT, 0.98], [0.584, 1.0, 0.98], [0.55, 0.82, 0.9], [0.55, 0.82, 0.08], [0.584, 1.0, -0.02], [0.582, BELT, -0.04]];
    for (let i = 1; i < door.length; i++) P.tube([door[i - 1], door[i]], 0.004, MAT.GAP, { both: true, sides: 4, steps: 3 });
    P.box([0.02, 0.025, 0.11], [0.59, 1.47, 0.12], MAT.CHROME, { r: 0.008, seg, both: true });
    P.box([0.1, 0.02, 0.2], [0.6, 0.72, 0.35], MAT.LAK_DARK, { r: 0.008, seg, both: true }); // stupačka
  }

  // ---------- zasklení a strop ----------
  const tube = bare ? 0 : fine ? 0.022 : 0.026, neg = ([x, y, z]: V3): V3 => [-x, y, z], up = ROOF - 0.03;
  const f0: V3 = [0.565, BELT + 0.005, SCUTTLE - 0.02], t0: V3 = [0.52, up, 0.85], fm: V3 = [0, BELT + 0.045, SCUTTLE + 0.12], tm: V3 = [0, up + 0.01, 0.95];
  pane(P, [f0, fm, tm, t0], bare, 0, sides); pane(P, [fm, neg(f0), neg(t0), tm], bare, 0, sides);
  if (tube) for (const [a, m, b] of [[f0, fm, neg(f0)], [t0, tm, neg(t0)]]) P.tube([a, m, b], tube * 0.8, MAT.PAINT, { sides, steps: fine ? 16 : 6 });
  const g0 = f0, g1: V3 = [0.572, BELT, -0.02], g2: V3 = [0.572, BELT, BACK + 0.08], u0 = t0, u1: V3 = [0.52, up, 0.02], u2: V3 = [0.52, up, BACK + 0.2];
  for (const m of [(p: V3) => p, neg]) { pane(P, [m(g0), m(g1), m(u1), m(u0)], bare, tube, sides, MAT.PAINT); pane(P, [m(g1), m(g2), m(u2), m(u1)], bare, tube, sides, MAT.PAINT); }
  // zadní sloupek vyplní místo mezi oknem a ocasem
  for (const s of [-1, 1]) P.box([0.05, 0.58, 0.2], [s * 0.548, 1.87, BACK + 0.06], MAT.PAINT, { r: 0.02, seg: Math.min(seg, 2), rot: [0.1, 0, s * 0.08] });
  P.box([1.1, 0.05, 0.86 - BACK], [0, ROOF + 0.005, (0.86 + BACK) / 2 + 0.02], MAT.PAINT, { r: 0.02, seg });
  P.inner = true;
  P.box([1.02, 0.012, 0.8 - BACK], [0, ROOF - 0.028, (0.8 + BACK) / 2], MAT.LINER, { r: 0.004, seg: Math.min(seg, 1) });
  P.inner = false;

  // ---------- křídlo, vzpěry, ocasní plochy ----------
  const n = fine ? 16 : bare ? 4 : 9, wing = [0, 0.6, 2.4, 4.2, 4.7, 4.88, 4.96, 5].map((x, i) => { const tip = i > 4 ? (i - 4) / 3 : 0; return { at: [x, 2.24 + x * 0.018, 1.3 - tip ** 2 * 0.35] as V3, chord: 1.5 - tip ** 2 * 0.7 }; });
  airfoil(P, wing, 0.14, n, (i) => (i > 2 ? MAT.LAK_RED : MAT.PAINT));
  airfoil(P, [0, 1.2, 1.55, 1.7].map((x, i) => ({ at: [x, 1.79, -2.75 - i * 0.05] as V3, chord: i === 3 ? 0.6 : 0.95 - i * 0.04 })), 0.09, n, () => MAT.PAINT);
  airfoil(P, [1.9, 2.3, 2.75, 2.98, 3.03].map((y, i) => ({ at: [0, y, -2.72 - (y - 1.9) * 0.62 - (i === 4 ? 0.1 : 0)] as V3, chord: 1.12 - (y - 1.9) * 0.4 - (i === 4 ? 0.2 : 0) })), 0.09, n, (i) => (i > 1 ? MAT.LAK_RED : MAT.PAINT), true, false);
  airfoil(P, [1.9, 2.3, 2.75, 2.98, 3.03].map((y, i) => ({ at: [0, y, -2.72 - (y - 1.9) * 0.62 - (i === 4 ? 0.1 : 0)] as V3, chord: 1.12 - (y - 1.9) * 0.4 - (i === 4 ? 0.2 : 0) })), -0.09, n, (i) => (i > 1 ? MAT.LAK_RED : MAT.PAINT), false, false);
  if (!bare) {
    // spáry klapek a křidélek na horní i spodní straně, spára výškovky a směrovky
    for (const y of [0.052, -0.028]) for (const [a, b] of [[0.72, 2.5], [2.56, 4.55]]) {
      const w = (x: number): V3 => [x, 2.24 + x * 0.018 + y, 0.14];
      P.tube([w(a), w((a + b) / 2), w(b)], 0.005, MAT.GAP, { both: true, sides: 4, steps: 4 });
      for (const x of [a, b]) P.tube([w(x), [x, 2.24 + x * 0.018 + (y > 0 ? 0.004 : 0), -0.18]], 0.004, MAT.GAP, { both: true, sides: 4, steps: 2 });
    }
    P.tube([[0.12, 1.815, -3.4], [0.8, 1.815, -3.42], [1.5, 1.808, -3.45]], 0.005, MAT.GAP, { both: true, sides: 4, steps: 4 });
    P.tube([[0.09, 2.15, -0.6], [0.09, 2.22, -0.62], [0.09, 2.5, -0.75]], 0.008, MAT.LAK_WHITE, { sides: 5 }); // anténa
    P.tube([[3.4, 2.24, 1.2], [3.4, 2.16, 1.24], [3.4, 2.15, 1.42]], 0.009, MAT.STEEL, { sides: 5 }); // Pitotova trubice
  }
  P.tube([[0.56, 0.86, 0.62], [1.6, 1.52, 0.64], [2.62, 2.22, 0.66]], bare ? 0.035 : 0.032, MAT.PAINT, { both: true, sides, steps: 4 });
  for (const s of [-1, 1]) P.box([0.05, 0.05, 0.13], [s * 4.99, 2.33, 1.02], MAT.NAV, { r: 0.022, seg: Math.min(seg, 2) });
  P.box([0.05, 0.05, 0.06], [0, 1.86, -3.9], MAT.HEAD, { r: 0.02, seg: Math.min(seg, 2) }); // bílé světlo na ocasu
  P.box([0.05, 0.07, 0.08], [0, 3.06, -3.6], MAT.LAK_RED, { r: 0.02, seg: Math.min(seg, 2) });

  // ---------- podvozek ----------
  if (gear) for (const [x, z] of [[1.2, 0.1], [0, 2.75]] as const) {
    const both = x > 0;
    P.tube(both ? [[0.45, 0.82, z], [0.85, 0.62, z], [x - 0.02, 0.3, z]] : [[0, 0.85, z - 0.08], [0, 0.6, z - 0.03], [0, 0.34, z]], both ? 0.035 : 0.04, both ? MAT.PAINT : MAT.STEEL, { both, sides, steps: 6 });
    const w = new Parts(); wheelParts(w, 0.2, 0.13, { spokes: 5, width: 0.02, twin: 0, cover: true }, fine ? 32 : bare ? 8 : 16);
    P.add(w.solid.build().translate(x, 0.2, z), MAT.RUBBER, {}, both);
    const hub = new THREE.CylinderGeometry(0.15, 0.15, 0.07, fine ? 24 : 8); hub.rotateZ(Math.PI / 2); hub.translate(x, 0.2, z); P.add(hub, MAT.RUBBER, {}, both);
    // kapkovitý kryt kola
    const fair = new THREE.SphereGeometry(1, fine ? 24 : 8, fine ? 14 : 5, 0, Math.PI * 2, 0, Math.PI * 0.62), p = fair.getAttribute('position');
    for (let i = 0; i < p.count; i++) { const back = Math.max(0, -p.getZ(i)); p.setXYZ(i, x + p.getX(i) * 0.115 * (1 - back * 0.45), 0.24 + p.getY(i) * 0.2, z + p.getZ(i) * (p.getZ(i) > 0 ? 0.32 : 0.52)); }
    fair.computeVertexNormals(); P.add(fair, MAT.LAK_RED, {}, both);
  }

  // ---------- kabina ----------
  P.inner = P.steer.inner = true;
  const [yx, yy, yz] = YOKE.hub, F = CABIN_FLOOR, lining = (z: number): Ring => ({ ...TAIL[0], z, low: 0.725, top: ROOF - 0.03, half: 0.555 });
  P.box([0.92, 0.02, SCUTTLE - BACK], [0, F - 0.01, (SCUTTLE + BACK) / 2], MAT.FLOOR, { seg: 0 });
  { const m = fine ? 20 : 8, w = Array.from({ length: m + 1 }, (_, i) => { const r = lining(BACK + 0.03); return ringAt(i * 2 > m ? { ...r, round: 0.12, half: 0.54 } : r, i / m); }); grid(P, [w, w.map(([, y, z]): V3 => [0, y, z])], MAT.LINER); }
  { // výplně boků drží tvar trupu
    const a = level01(lining(0), F - 0.02), b = level01(lining(0), BELT), m = fine ? 14 : 5;
    grid(P, [BACK + 0.02, 0, SCUTTLE - 0.02].map((z) => Array.from({ length: m + 1 }, (_, i) => ringAt(lining(z), a + (b - a) * i / m))), MAT.TRIM_SOFT, true);
    P.box([0.035, 0.014, SCUTTLE - BACK - 0.06], [0.563, BELT - 0.004, (SCUTTLE + BACK) / 2], MAT.TRIM_SOFT, { r: 0.006, seg: Math.min(seg, 2), both: true });
  }
  P.box([1.09, 0.44, 0.04], [0, 1.38, 1.05], MAT.DASH, { r: 0.012, seg: Math.min(seg, 2) });
  P.box([1.09, 0.03, 0.42], [0, 1.592, 1.19], MAT.DASH, { r: 0.016, seg });
  P.box([0.84, 0.024, 0.24], [0, 1.584, 1.48], MAT.DASH, { r: 0.01, seg: Math.min(seg, 1) });
  const seats = [[PILOT_SEAT[0], PILOT_SEAT[2]], [-PILOT_SEAT[0], PILOT_SEAT[2]], [0.27, -0.5], [-0.27, -0.5]] as const;
  for (const [x, z] of seats) {
    const y = PILOT_SEAT[1] - 0.02;
    if (fine) carSeat(P, x, y, z, 0.47); else { P.box([0.44, 0.13, 0.46], [x, y, z + 0.03], MAT.SEAT, { r: 0.05, seg }); P.box([0.44, 0.6, 0.12], [x, y + 0.34, z - 0.26], MAT.SEAT, { r: 0.05, seg, rot: [-0.2, 0, 0] }); }
    P.box([0.36, y - F - 0.06, 0.36], [x, (y + F) / 2 - 0.03, z + 0.02], MAT.PLASTIC, { r: 0.02, seg: Math.min(seg, 1) });
  }
  let lever: THREE.BufferGeometry | undefined;
  if (fine) {
    const { at, size, tilt } = FLIGHT_DISPLAY;
    for (const x of [at[0], -at[0]]) P.box([size[0] + 0.035, size[1] + 0.035, 0.024], [x, at[1], at[2] + 0.014], MAT.GLOSS, { r: 0.01, rot: [tilt, 0, 0], seg: 2 });
    panel(P, size[0], size[1], [-at[0], at[1], at[2]], tilt, MAT.SCREEN);
    // střední sloupec: rádia, záložní budíky a spínače
    for (let i = 0; i < 3; i++) { P.box([0.17, 0.045, 0.014], [0, 1.54 - i * 0.055, 1.026], MAT.GLOSS, { r: 0.005, seg: 1 }); for (const s of [-1, 1]) { const k = new THREE.CylinderGeometry(0.009, 0.01, 0.02, 12); k.rotateX(Math.PI / 2); k.translate(s * 0.07, 1.54 - i * 0.055, 1.012); P.add(k, MAT.TRIM_DARK); } }
    for (let i = 0; i < 8; i++) P.box([0.026, 0.034, 0.014], [0.46 - i * 0.045, 1.24, 1.024], i ? MAT.BACKLIT : MAT.LAK_RED, { r: 0.004, seg: 1 });
    for (const x of [-0.18, -0.28, -0.38]) { const ring = new THREE.TorusGeometry(0.034, 0.005, 6, 24); ring.translate(x, 1.27, 1.026); P.add(ring, MAT.CHROME); const face = new THREE.CircleGeometry(0.033, 24); face.rotateY(Math.PI); face.translate(x, 1.27, 1.027); P.add(face, MAT.GLOSS); P.box([0.004, 0.026, 0.003], [x + 0.005, 1.278, 1.024], MAT.LAK_WHITE, { seg: 0, rot: [0, 0, 0.6 + x * 4] }); }
    // kompas na držáku z horního rámu skla
    P.tube([[0, 2.01, 1], [0, 2.075, 0.99], [0, 2.135, 0.955]], 0.009, MAT.TRIM_DARK, { sides: 10 }); P.box([0.06, 0.012, 0.04], [0, 2.112, 0.955], MAT.TRIM_DARK, { r: 0.004, seg: 1 });
    P.box([0.075, 0.06, 0.06], [0, 1.99, 1.0], MAT.TRIM_DARK, { r: 0.02, seg: 3 }); P.box([0.055, 0.028, 0.004], [0, 1.99, 0.969], MAT.BACKLIT, { r: 0.0015, seg: 1 });
    // pult s pákami: plyn se hýbe zvlášť, vedle něj směs a klapky
    const [lx, ly, lz] = POWER_LEVER.at;
    P.box([0.17, ly - F, 0.2], [lx, (ly + F) / 2, lz + 0.03], MAT.TRIM_DARK, { r: 0.025, seg: 3 });
    P.tube([[lx - 0.05, ly, lz], [lx - 0.05, ly + 0.06, lz + 0.03], [lx - 0.05, ly + 0.11, lz + 0.055]], 0.006, MAT.CHROME, { sides: 8 }); P.box([0.026, 0.026, 0.026], [lx - 0.05, ly + 0.12, lz + 0.06], MAT.LAK_RED, { r: 0.011, seg: 3 });
    // dvojí řízení: sloupek a rohy, za které drží ruce
    const horns = (S: Parts, x: number) => {
      const m = new THREE.Matrix4().makeRotationX(YOKE.tilt).setPosition(x, yy, yz), R = RIM_RADIUS * YOKE.scale, arc = (s: number) => [-0.55, -0.25, 0.1, 0.45, 0.72].map((a) => new THREE.Vector3(s * R * Math.cos(a), R * Math.sin(a), 0));
      for (const s of [-1, 1]) {
        const c = new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.02, -0.03, 0.012), new THREE.Vector3(s * R * 0.55, -R * 0.62, 0.006), ...arc(s)]);
        S.add(new THREE.TubeGeometry(c, 40, 0.0155, 12).applyMatrix4(m), MAT.WHEEL_WRAP);
        const cap = new THREE.SphereGeometry(0.0158, 12, 8); cap.translate(s * R * Math.cos(0.72), R * Math.sin(0.72), 0); S.add(cap.applyMatrix4(m), MAT.WHEEL_WRAP);
      }
      S.boxAt([0.11, 0.075, 0.035], new THREE.Matrix4().copy(m).multiply(new THREE.Matrix4().makeTranslation(0, -0.02, 0.012)), MAT.TRIM_DARK, 0.015);
    };
    horns(P.steer, yx); horns(P, -yx);
    for (const x of [yx, -yx]) P.tube([[x, yy - 0.02, yz + 0.02], [x, yy - 0.01, yz + 0.12], [x, yy, 1.05]], 0.018, MAT.STEEL, { sides: 12 });
    // pedály, madla nad dveřmi, sluneční clony
    for (const x of [yx, -yx]) for (const s of [-1, 1]) P.box([0.075, 0.13, 0.02], [x + s * 0.075, F + 0.12, 1.16], MAT.STEEL, { r: 0.008, seg: 2, rot: [0.5, 0, 0] });
    P.tube([[0.5, 2.03, 0.5], [0.47, 2.0, 0.46], [0.47, 2.0, 0.24], [0.5, 2.03, 0.2]], 0.01, MAT.TRIM_SOFT, { both: true, sides: 8, steps: 18 });
    P.box([0.34, 0.12, 0.012], [0.27, 2.095, 0.72], MAT.TRIM_SOFT, { r: 0.005, seg: 1, rot: [-1.5, 0, 0], both: true });
    const L = new Parts(); L.inner = true;
    L.tube([[0.025, 0, 0], [0.025, 0.07, 0], [0.025, 0.13, 0]], 0.007, MAT.CHROME, { sides: 9 }); L.box([0.036, 0.042, 0.036], [0.025, 0.145, 0], MAT.PLASTIC, { r: 0.016, seg: 4 });
    lever = L.solid.build();
  }
  P.inner = P.steer.inner = false;
  return { body: P.solid.build(), glass: P.glass.build(), ...(fine ? { steering: P.steer.solid.build(), lever } : {}) };
}
