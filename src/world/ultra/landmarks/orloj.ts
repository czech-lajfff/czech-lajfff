// Staroměstský orloj podrobně: skříň z pískovcových kvádrů, astronomický ciferník ze skutečné projekce (orlojLogic.ts),
// kalendářní deska, okénka s apoštoly, prolamovaná výzdoba a oslí stříška. Pohyblivé díly mají jména a osy jako běžný
// model (orlojModel.ts), polohu jim dává tatáž logika. Figury a sochy jsou obecné: řezby V. Suchardy z let 1945–1948
// jsou chráněné do konce roku 2038.
import * as THREE from 'three';
import { DIAL_RE, ORLOJ as O } from '../../orlojModel';
import { almucantar, eclipticToEquatorial, LAT, OBLIQUITY, projR, rayToCircle } from '../../orlojLogic';
import { clockFace, flat, roman } from './clock';
import { COPPER, GOLD, IRON, bracket, helm, lantern, shield, slab } from './gothic';
import { KIND, LAYER, at, ellipse, foil, gothicArch, ngon, rect, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf, lettering, star, oldDigits } from './ornament';
import { place, type Statues } from './statues';

const paint = (color: string, rough = 0.6): Stone => ({ color, kind: KIND.paint, rough });
const BLOCK: Stone = { color: '#ab9b7d', kind: KIND.ashlar, soot: 0.2 }, TRIM: Stone = { color: '#857c6b', soot: 0.36 }, CARVED: Stone = { color: '#504d48', soot: 0.36 };
const BLACK = paint('#15151a', 0.5), SHEET: Stone = { ...COPPER, color: '#58705f' };
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), TAU = Math.PI * 2;
const tr = (m4: THREE.Matrix4, x: number, y: number, z = 0) => m4.clone().multiply(at(x, y, z));
const spin = (m4: THREE.Matrix4, a: number) => m4.clone().multiply(new THREE.Matrix4().makeRotationZ(-a));
const polar = (th: number, r: number): P2 => [r * Math.sin(th), r * Math.cos(th)];
const ID = new THREE.Matrix4(), FRONT = at(0, 0, O.face);

/** pás konstantní šířky podél čáry */
function ribbon(m: Mason, f: THREE.Matrix4, p: P2[], w: number, z: number, s: Stone): void {
  for (let i = 0; i + 1 < p.length; i++) {
    const [ax, ay] = p[i], [bx, by] = p[i + 1], l = Math.hypot(bx - ax, by - ay); if (l < 1e-5) continue;
    const u = -(by - ay) / l * w / 2, v = (bx - ax) / l * w / 2;
    m.quad(V(ax - u, ay - v, z).applyMatrix4(f), V(bx - u, by - v, z).applyMatrix4(f), V(bx + u, by + v, z).applyMatrix4(f), V(ax + u, ay + v, z).applyMatrix4(f), s);
  }
}
/** mezikruží s poloměry podle úhlu (pole dne, soumraku a noci) */
function band(m: Mason, f: THREE.Matrix4, r0: (th: number) => number, r1: (th: number) => number, n: number, z: number, s: Stone): void {
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU, b = (i + 1) / n * TAU, P = (th: number, r: number) => V(...polar(th, r), z).applyMatrix4(f), q = [P(a, r0(a)), P(a, r1(a)), P(b, r1(b)), P(b, r0(b))];
    m.quad(q[3], q[2], q[1], q[0], s);
  }
}
const ring = (m: Mason, f: THREE.Matrix4, a: number, b: number, z: number, s: Stone, n = 72) => band(m, f, () => a, () => b, n, z, s);

/** jednoduché kresby znamení zvěrokruhu v poli 4 × 4, tahy odděluje čárka */
const SIGNS = ['20 23 14 03 02,23 34 43 42', '04 13 33 44,13 02 01 10 30 41 42 33', '04 44,14 10,34 30,00 40', '43 33 34 44 43 34 14 03,01 11 10 00 01 10 30 41', '01 11 12 02 03 14 34 33 20 30 41', '00 04 13 10,13 24 20,24 34 31 40,32 43 31', '00 40,02 12 13 24 33 32 42', '00 04 13 10,13 24 20,24 34 31 40 42', '00 44,24 44 42,02 20', '04 11 14 31 30 41 42 31', '03 14 13 24 23 34 33 44,01 12 11 22 21 32 31 42', '04 13 11 00,44 33 31 40,02 42'];
const sign = (m: Mason, f: THREE.Matrix4, i: number, size: number, w: number, z: number, s: Stone) => { for (const t of SIGNS[i].split(',')) ribbon(m, f, t.split(' ').map((q) => [(Number(q[0]) / 4 - 0.5) * size, (Number(q[1]) / 4 - 0.5) * size] as P2), w, z, s); };

export function orloj(m: Mason, statues: Statues): void {
  casing(m);
  flank(m);
  spire(m);
  hood(m);
  dial(m);
  calendar(m);
  windows(m, statues);
  frame(m, statues);
  figures(m, statues);
}

const zone = 2.35;
function casing(m: Mason): void {
  const w = O.x1 - O.x0, cx = (O.x0 + O.x1) / 2, d = O.face - O.back, cz = (O.face + O.back) / 2, y0 = -m.under;
  const front = at(cx, 0, O.face), L = O.x0 - cx, R = O.x1 - cx, c = -cx;
  // čelo: boky pole a otvory okének
  const holes = [-1, 1].map((s) => shift(slab(O.winW, 0, O.winH), c + s * O.winX, O.winY));
  m.wall(front, [[L, y0], [R, y0], [R, O.eave], [L, O.eave]], holes, BLOCK);
  for (const h of holes) { m.reveal(front, h, 0, -0.5, TRIM); m.panel(front, h, -1.35, paint('#15120f')); }
  for (const h of holes) { const b = Math.min(...h.map((p) => p[0])), e = Math.max(...h.map((p) => p[0])); m.quad(V(b - 0.5, O.winY - 0.02, -0.4).applyMatrix4(at(cx, 0, 0)), V(e + 0.5, O.winY - 0.02, -0.4).applyMatrix4(at(cx, 0, 0)), V(e + 0.5, O.winY - 0.02, 0.6).applyMatrix4(at(cx, 0, 0)), V(b - 0.5, O.winY - 0.02, 0.6).applyMatrix4(at(cx, 0, 0)), paint('#241d17')); }
  for (const [x, yaw] of [[O.x0, -Math.PI / 2], [O.x1, Math.PI / 2]]) m.wall(at(x, 0, cz, yaw), slab(d, y0, O.eave), [], BLOCK);
  // šikmá krytá podnož, dělicí římsa a okap
  const plan = rect(cx, cz, w, d), open: P2[] = [[O.x1, O.back], [O.x1, O.face], [O.x0, O.face], [O.x0, O.back]];
  const gap = 2.72, ledge: P2[][] = [[[O.x1, O.back], [O.x1, O.face], [gap, O.face]], [[-gap, O.face], [O.x0, O.face], [O.x0, O.back]]];
  for (const p of ledge) {
    m.course(p, [[0.34, y0], [0.34, 2.0], [0.4, 2.02]], 0, BLOCK, false);
    m.course(p, [[0.38, 2.0], [0.44, 2.06], [0.44, 2.14], [0, 2.78]], 0, { color: '#54565c', layer: LAYER.slate, rough: 0.6 }, false);
  }
  for (const s of [-1, 1]) { m.box(s * (gap - 0.06), O.face + 0.24, 0.24, 0.5, y0, 2.86, TRIM); m.course(rect(s * (gap - 0.06), O.face + 0.24, 0.24, 0.5), [[0, -0.1], [0.06, 0], [0.06, 0.05], [-0.12, 0.2]], 2.86, TRIM); }
  m.course(open, [[0, -0.14], [0.08, -0.1], [0.16, 0.0], [0.18, 0.06], [0, 0.2]], 6.35, TRIM, false);
  m.course(open, [[0, -0.42], [0.06, -0.36], [0.1, -0.22], [0.24, -0.1], [0.3, 0.02], [0.3, 0.1], [0.0, 0.16]], O.eave, TRIM, false);
  // plechová pultová střecha s drážkami a hřebínkem
  const e = 0.42, a = V(O.x0 - e, O.eave + 0.12, O.face + e), b = V(O.x1 + e, O.eave + 0.12, O.face + e), p = V(O.x1 - 1.1, O.top - 0.1, O.back), q = V(O.x0 + 1.1, O.top - 0.1, O.back);
  m.quad(a, b, p, q, SHEET); m.tri(b, V(O.x1 + e, O.eave + 0.12, O.back), p, SHEET); m.tri(V(O.x0 - e, O.eave + 0.12, O.back), a, q, SHEET);
  m.fine(() => {
    for (const [u, v] of [[a, q], [b, p], [q, p]]) m.rod(u, v, 0.06, SHEET, 6);
    m.rod(a, b, 0.08, { ...IRON, color: '#2f3b36' }, 8);
    for (let i = 0; i <= 44; i++) { const x = O.x0 - e + (w + 2 * e) * i / 44; m.ball(x, O.eave + 0.22, O.face + e - 0.02, 0.045, SHEET, 6); m.rod(V(x, O.eave + 0.12, O.face + e - 0.02), V(x, O.eave + 0.34, O.face + e - 0.02), 0.014, SHEET, 5, 0.004); }
  });
  void plan;
}

/** západní bok: bílé hodiny v kamenném rámu, dva znaky a deska; východní bok jen znak */
function flank(m: Mason): void {
  const f = at(O.x0, 0, (O.face + O.back) / 2, -Math.PI / 2), g = tr(f, -0.05, 4.75), box = slab(1.72, -0.86, 0.86);
  m.plate(g, box, [], 0, 0.05, TRIM);
  m.trim(g, box, [[0.02, 0], [0.04, 0.16], [-0.06, 0.2], [-0.12, 0.12], [-0.17, 0.1], [-0.2, 0.05]], { ...TRIM, color: '#a07c48' }, true);
  m.trim(g, [[-1.0, 0.92], [1.0, 0.92]], [[-0.18, 0.02], [-0.16, 0.24], [-0.06, 0.2], [0.02, 0.1], [0.04, 0]], TRIM);
  clockFace(m, tr(g, 0, 0, 0.1), 0.62, 'W', paint('#e9e6dc', 0.35), paint('#17181c'), { ...TRIM, color: '#6d5a40' });
  shield(m, tr(f, -0.32, 6.0, 0.02), 0.44, '#8e2b27', '#d9d2c0', 2); shield(m, tr(f, 0.3, 6.0, 0.02), 0.44, '#7d2a2c', '#c9b27a', 1);
  m.plate(tr(f, -0.1, 1.05), slab(1.0, -0.7, 0.85), [], 0, 0.45, { ...BLACK, metal: 0.4 }); m.reveal(tr(f, -0.1, 1.05), slab(1.0, -0.7, 0.85), 0.45, 0, BLACK);
  shield(m, tr(at(O.x1, 0, (O.face + O.back) / 2, Math.PI / 2), 0, 7.6, 0.02), 0.5, '#8e2b27', '#d8b04a', 0);
}

/** měděná věžička na střeše skříně */
function spire(m: Mason): void {
  const { x, z, y0, y1 } = O.spire;
  m.prism(rect(x, z, 1.15, 1.15), y0, y0 + 1.5, SHEET, true);
  m.course(rect(x, z, 1.15, 1.15), [[0, -0.08], [0.1, 0], [0.1, 0.08], [-0.1, 0.16]], y0 + 1.5, SHEET);
  lantern(m, x, z, y0 + 1.55, y0 + 4.3, 0.56, SHEET, 6, 0.6);
  for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + Math.PI / 6, px = x + Math.sin(a) * 0.62, pz = z + Math.cos(a) * 0.62; m.fine(() => { m.loft(px, pz, [[0.07, y0 + 1.6], [0.06, y0 + 4.2], [0.09, y0 + 4.35], [0.012, y0 + 5.5]], 6, SHEET); m.ball(px, y0 + 5.55, pz, 0.05, GOLD, 8); }); }
  helm(m, x, z, y0 + 4.25, y1 - 1.1, 0.55, 6, SHEET, { copper: 0.12, ball: 0.17, flare: 0.05 });
  m.fine(() => { for (let i = 0; i < 6; i++) for (let k = 0; k < 7; k++) { const a = i / 6 * TAU + Math.PI / 6, t = (k + 0.5) / 7.5, r = 0.5 * (1 - t * 0.9); m.crocket(at(x + Math.sin(a) * r, y0 + 4.4 + t * 4.4, z + Math.cos(a) * r, a), 0.15, SHEET); } star(m, at(x, y1 - 0.1, z), 0.2, GOLD, 6); });
}

/** oslí stříška: měděný hřbet s kraby, kamenné čelo a pod ním valená klenbička s rovnými podhledy, tmavě modrá s hvězdami */
function hood(m: Mason): void {
  // obrys, klenbička a výška podhledu podle čelní fotografie (Wikimedia Commons, docs/ULTRA-PAMATKY.md), poměřeno ciferníkem
  const half: P2[] = [[2.48, 11.74], [2.22, 11.9], [1.94, 12.1], [1.7, 12.28], [1.52, 12.47], [1.33, 12.74], [1.2, 12.92], [1.07, 13.05], [0.88, 13.18], [0.67, 13.28], [0.46, 13.35], [0.28, 13.41], [0.13, 13.48], [0, 13.58]];
  const line: P2[] = [...half, ...half.slice(0, -1).reverse().map(([x, y]) => [-x, y] as P2)], z0 = O.face - 0.1, z1 = O.face + 1.42, low = 11.62, R = 1.42;
  const under = paint('#27304f', 0.75), edge: Stone = { color: '#a3926f', soot: 0.15 }, P = (p: P2, z: number) => V(p[0], p[1], z);
  const arc: P2[] = Array.from({ length: 21 }, (_, i) => { const a = Math.PI * i / 20; return [-R * Math.cos(a), low + 1.3 * Math.sin(a)]; });
  m.wall(at(0, 0, z1), [...line, [-2.48, low], ...arc, [2.48, low]], [], edge);
  const soffit = (a: P2, b: P2, seed: number) => {
    m.quad(P(b, z0), P(b, z1), P(a, z1), P(a, z0), under, null, [0.6, 1, 1, 0.6]);
    m.fine(() => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
      const f = new THREE.Matrix4().makeBasis(V(0, 0, 1), V(ux, uy, 0), V(uy === 0 ? 0 : -uy, ux, 0).multiplyScalar(-1)).setPosition((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z0);
      const n = Math.max(1, Math.round(l / 0.24));
      for (let j = 0; j < n; j++) for (let k = 0; k < 5; k++) star(m, tr(f, 0.2 + (k + ((j + seed) % 2) * 0.5) * 0.26, ((j + 0.5) / n - 0.5) * l, 0.008), 0.04, GOLD, 6);
    });
  };
  for (let i = 0; i < 20; i++) soffit(arc[i], arc[i + 1], i);
  soffit([-2.48, low], [-R, low], 0); soffit([R, low], [2.48, low], 1);
  for (const e of [-1, 1]) { const q = [V(e * 2.48, low, z1), V(e * 2.48, low, z0), V(e * 2.48, 11.74, z0), V(e * 2.48, 11.74, z1)]; if (e > 0) m.quad(q[0], q[1], q[2], q[3], edge); else m.quad(q[3], q[2], q[1], q[0], edge); }
  // hřbet přesahuje čelo úzkou lištou
  m.trim(ID, line, [[-0.09, z1], [-0.07, z1 + 0.05], [0, z1 + 0.07]], edge); m.trim(ID, line, [[-0.005, z1 + 0.07], [0.035, z1 + 0.1], [0.05, z1 + 0.08], [0.05, z0]], SHEET);
  m.fine(() => {
    m.trim(ID, arc, [[0.02, z1], [0.02, z1 + 0.035], [0.08, z1 + 0.035], [0.1, z1]].map(([o, z]): P2 => [-o, z]), edge);
    for (let i = 1; i + 1 < line.length; i++) if (i !== 13 && i % 2) { const [p, q] = [line[i], line[i + 1]]; m.crocket(at((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, z1).multiply(new THREE.Matrix4().makeRotationZ(Math.atan2(q[1] - p[1], q[0] - p[0]) + Math.PI)).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)), 0.22, SHEET); }
    // kytka na vrcholu a chrliče na koncích
    const top = 13.62;
    m.rod(V(0, top - 0.1, z1 - 0.05), V(0, top + 0.72, z1 - 0.05), 0.045, SHEET, 8, 0.02);
    for (const y of [0.3, 0.58]) for (let i = 0; i < 6; i++) leaf(m, at(0, top + y - 0.12, z1 - 0.05, i / 6 * TAU), 0.18, 0.28, 0.22, SHEET);
    for (const e of [-1, 1]) { m.rod(V(e * 2.36, 11.86, z1 - 0.02), V(e * 2.82, 11.78, z1 + 0.06), 0.075, SHEET, 7, 0.035); m.ball(e * 2.84, 11.79, z1 + 0.07, 0.07, SHEET, 8, 0.8); m.crocket(at(e * 2.5, 11.92, z1), 0.2, SHEET); }
  });
}

function dial(m: Mason): void {
  const f = at(0, O.dialY, O.face), rCap = O.rCap, RE = DIAL_RE, rOld = rCap + 0.25, rRim = rCap + 0.38, z = 0.06, line = 0.085;
  // kamenný prstenec s listovím a zvířátky, pozlacený okraj
  m.trim(f, ellipse(0, 0, rRim, rRim, 64), [[-0.02, 0.05], [0, 0.12], [0.05, 0.14], [0.08, 0.07], [0.24, 0.05], [0.3, 0.16], [0.36, 0.14], [0.4, 0]], CARVED, true);
  m.fine(() => { for (let i = 0; i < 40; i++) { const a = i / 40 * TAU; m.crocket(spin(f, a).multiply(at(0, rRim + 0.17, 0.06)), i % 2 ? 0.17 : 0.13, CARVED); } });
  m.panel(f, ellipse(0, 0, rRim, rRim, 64), 0.03, BLACK);
  ring(m, f, rOld, rRim, z, GOLD);
  const hor = almucantar(0), tw = almucantar(-18 * Math.PI / 180), rh = (th: number) => Math.min(rCap, RE * rayToCircle(th, hor.cy, hor.r)), rt = (th: number) => Math.min(rCap, RE * rayToCircle(th, tw.cy, tw.r));
  band(m, f, () => 0, (th) => rh(th) * 0.55, 96, z, paint('#7fb2d6', 0.4)); band(m, f, (th) => rh(th) * 0.55, rh, 96, z, paint('#2f6ea8', 0.4));
  band(m, f, rh, rt, 96, z, paint('#96592f', 0.4)); band(m, f, rt, () => rCap, 96, z, BLACK);
  ring(m, f, rCap, rOld, z, paint('#101015', 0.45));
  m.fine(() => {
    // Země uprostřed, obratníky, rovník, obzor a planetní hodiny
    m.panel(f, ellipse(0, 0, 0.13, 0.13, 24), z + 0.01, paint('#3f7a4c'));
    for (const r of [RE * projR(OBLIQUITY), RE, rCap - 0.012]) ring(m, f, r - 0.011, r + 0.011, line, GOLD);
    ring(m, f, rOld - 0.02, rOld, line, GOLD);
    for (const c of [hor, tw]) { let p: P2[] = []; for (let i = 0; i <= 144; i++) { const th = i / 144 * TAU, r = RE * rayToCircle(th, c.cy, c.r); if (r < rCap) p.push(polar(th, r)); else if (p.length) { ribbon(m, f, p, 0.02, line, GOLD); p = []; } } if (p.length) ribbon(m, f, p, 0.02, line, GOLD); }
    for (let k = 1; k < 12; k++) { const p: P2[] = []; for (let i = 0; i <= 10; i++) { const dec = -OBLIQUITY + 2 * OBLIQUITY * i / 10, h0 = Math.acos(-Math.tan(LAT) * Math.tan(dec)); p.push(polar(-h0 + k * 2 * h0 / 12, RE * projR(dec))); } ribbon(m, f, p, 0.014, line, GOLD); }
    // staročeské hodiny 1–24 a dvakrát dvanáct římských
    const ROM = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
    for (let i = 0; i < 24; i++) {
      lettering(m, spin(f, i / 24 * TAU + Math.PI / 24).multiply(at(0, rCap + 0.045, 0)), oldDigits(i + 1), 0.15, GOLD, 0.16, line);
      roman(m, spin(f, i / 24 * TAU).multiply(at(0, rCap - 0.165, 0)), ROM[i % 12], 0.125, GOLD, line);
    }
    for (let i = 0; i < 96; i++) ribbon(m, f, [polar(i / 96 * TAU, rRim - 0.1), polar(i / 96 * TAU, rRim - (i % 4 ? 0.05 : 0.02))], 0.012, z + 0.006, BLACK);
  });
  // zvěrokruh: excentrický prstenec se znameními
  const rCan = RE * projR(OBLIQUITY), rho = (rCap + rCan) / 2, zc = (rCap - rCan) / 2;
  m.part('zodiac', f, () => {
    const g = at(zc, 0, 0);
    ring(m, g, rho - 0.1, rho + 0.1, 0.16, paint('#1d2540', 0.45)); ring(m, g, rho - 0.115, rho - 0.095, 0.166, GOLD); ring(m, g, rho + 0.095, rho + 0.115, 0.166, GOLD); ring(m, g, rho + 0.028, rho + 0.038, 0.166, GOLD);
    m.reveal(g, ellipse(0, 0, rho + 0.115, rho + 0.115, 48), 0.16, 0.12, GOLD);
    for (let s = 0; s < 72; s++) {
      const eq = eclipticToEquatorial(s * 5 * Math.PI / 180), [px, py] = polar(-eq.ra, RE * projR(eq.dec)), l = Math.hypot(px - zc, py), ux = (px - zc) / l, uy = py / l, edge = s % 6 === 0;
      ribbon(m, ID, [[zc + ux * (rho + (edge ? -0.1 : 0.035)), uy * (rho + (edge ? -0.1 : 0.035))], [zc + ux * (rho + 0.1), uy * (rho + 0.1)]], edge ? 0.014 : 0.007, 0.168, GOLD);
    }
    for (let s = 0; s < 12; s++) { const eq = eclipticToEquatorial((s * 30 + 15) * Math.PI / 180), [px, py] = polar(-eq.ra, RE * projR(eq.dec)), a = Math.atan2(px - zc, py); sign(m, at(zc + Math.sin(a) * (rho - 0.034), Math.cos(a) * (rho - 0.034), 0).multiply(new THREE.Matrix4().makeRotationZ(-a)), s, 0.1, 0.015, 0.17, GOLD); }
    flat(m, ID, [[-0.012, 0], [0.012, 0], [0.012, rCap + 0.1], [-0.012, rCap + 0.1]], 0.19, GOLD); star(m, at(0, rCap + 0.14, 0.19), 0.085, GOLD, 6, 0.45);
  });
  m.part('moonHand', f, () => { flat(m, ID, [[-0.018, -0.25], [0.018, -0.25], [0.012, rCap + 0.12], [-0.012, rCap + 0.12]], 0.225, { ...GOLD, color: '#b9b4a6' }); });
  m.part('moon', at(0, O.dialY, O.face + 0.3), () => { m.mesh(new THREE.SphereGeometry(0.1, 24, 14, Math.PI, Math.PI), null, { color: '#d5d7da', kind: KIND.paint, metal: 0.8, rough: 0.25 }, true); m.mesh(new THREE.SphereGeometry(0.1, 24, 14, 0, Math.PI), null, BLACK, true); });
  m.part('sunHand', f, () => {
    flat(m, ID, [[-0.026, -0.45], [0.026, -0.45], [0.016, rCap + 0.02], [-0.016, rCap + 0.02]], 0.255, GOLD);
    // ukazující ruka
    flat(m, ID, [[-0.06, rCap - 0.14], [0.06, rCap - 0.14], [0.065, rCap - 0.02], [0.028, rCap + 0.0], [0.02, rCap + 0.17], [-0.004, rCap + 0.17], [-0.012, rCap], [-0.06, rCap - 0.03]], 0.262, GOLD); flat(m, ID, ellipse(0, -0.45, 0.07, 0.07, 14), 0.258, GOLD);
  });
  m.part('sun', at(0, O.dialY, O.face + 0.3), () => { star(m, ID, 0.24, GOLD, 16, 0.6); m.mesh(new THREE.SphereGeometry(0.115, 20, 12), new THREE.Matrix4().makeScale(1, 1, 0.45), GOLD, true); });
  m.mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.36, 14).rotateX(Math.PI / 2), tr(f, 0, 0, 0.2), GOLD, true);
}

/**
 * Kalendářní deska podle fotografií z let 2017 a 2026: poměry kruhů, zlaté pozadí, tmavá krajina a tmavý střed s hradbou.
 * Výjevy měsíců a zvířata jsou vlastní zjednodušené skupiny na tradiční náměty, malby desky nenapodobují.
 */
const MAROON = paint('#3a1d1b', 0.55), INK = paint('#2e2a27', 0.65), FLESH = paint('#c99a72', 0.6);
/** postava výjevu: x, y paty, výška, natočení trupu, barva šatu, sukně, směr a sklon nářadí (0 = bez), délka */
type Actor = readonly [x: number, y: number, h: number, lean: number, cloth: string, skirt: boolean, tool: number, len: number];
const LABOURS: readonly { ground: string; hill: readonly number[]; actors: readonly Actor[]; things: readonly (readonly [x: number, y: number, rx: number, ry: number, color: string])[] }[] = [
  { ground: '#4d4350', hill: [0.0, 0.03, -0.02, 0.02], actors: [[-0.05, -0.12, 0.17, 0.05, '#7a3a34', true, 0, 0], [0.04, -0.13, 0.15, -0.1, '#8d8a80', false, 1.1, 0.07]], things: [[0.1, -0.08, 0.035, 0.05, '#6b5136']] },
  { ground: '#4a3d3a', hill: [0.02, 0.0, 0.02, 0.05], actors: [[0.0, -0.13, 0.17, 0.25, '#5f3b46', false, -0.6, 0.1]], things: [[-0.09, -0.08, 0.05, 0.03, '#a4502c'], [0.1, 0.0, 0.02, 0.09, '#2f2a24']] },
  { ground: '#4b3f35', hill: [-0.02, 0.02, 0.05, 0.03], actors: [[-0.06, -0.12, 0.17, 0.35, '#6d4a38', false, -0.9, 0.13]], things: [[0.07, -0.07, 0.055, 0.03, '#7b5a48'], [0.11, -0.02, 0.02, 0.025, '#7b5a48']] },
  { ground: '#3f4437', hill: [0.03, 0.01, 0.0, 0.03], actors: [[0.05, -0.12, 0.17, -0.15, '#6a3f3b', false, 0.7, 0.12], [-0.06, -0.13, 0.14, 0.2, '#8a7a5e', true, 0, 0]], things: [[-0.11, 0.02, 0.012, 0.09, '#2f2a24']] },
  { ground: '#39442f', hill: [0.0, 0.04, 0.02, 0.0], actors: [[-0.04, -0.12, 0.17, 0.0, '#87463c', true, 0, 0], [0.05, -0.12, 0.18, 0.0, '#4b5a68', false, 1.3, 0.08]], things: [[0.11, 0.02, 0.045, 0.06, '#48583a']] },
  { ground: '#454a31', hill: [0.01, -0.01, 0.02, 0.0], actors: [[0.02, -0.13, 0.17, 0.3, '#8f7f68', false, -1.0, 0.16]], things: [[-0.09, -0.08, 0.05, 0.025, '#8a7c3e'], [0.1, -0.05, 0.03, 0.05, '#55603a']] },
  { ground: '#5a4a30', hill: [0.02, 0.03, 0.0, -0.01], actors: [[-0.05, -0.13, 0.15, 0.45, '#7c4038', true, -0.8, 0.07], [0.06, -0.12, 0.17, 0.1, '#6b6a55', false, 0, 0]], things: [[0.0, -0.09, 0.03, 0.055, '#b08d3e'], [0.11, -0.08, 0.025, 0.05, '#b08d3e']] },
  { ground: '#584231', hill: [-0.01, 0.02, 0.01, 0.02], actors: [[-0.06, -0.12, 0.17, 0.2, '#8a5a3c', false, 1.0, 0.13], [0.06, -0.12, 0.17, -0.2, '#743b36', false, -1.0, 0.13]], things: [[0.0, -0.1, 0.06, 0.02, '#a88742']] },
  { ground: '#47392f', hill: [0.03, 0.0, 0.03, 0.01], actors: [[-0.02, -0.13, 0.18, 0.05, '#6b3440', false, 0.4, 0.09]], things: [[0.09, -0.06, 0.045, 0.03, '#5b4a3c'], [-0.1, -0.05, 0.04, 0.03, '#4a3a30']] },
  { ground: '#4a3040', hill: [0.0, 0.02, -0.01, 0.03], actors: [[-0.05, -0.12, 0.16, 0.2, '#803f3c', true, 0, 0], [0.04, -0.12, 0.17, -0.15, '#5b5145', false, -1.2, 0.07]], things: [[0.1, -0.08, 0.04, 0.05, '#6d4a2e'], [-0.11, 0.0, 0.035, 0.06, '#4c4c31']] },
  { ground: '#40372f', hill: [0.04, 0.02, 0.0, 0.03], actors: [[0.03, -0.13, 0.18, -0.35, '#7d4a34', false, 1.0, 0.13]], things: [[-0.08, 0.0, 0.018, 0.11, '#2c251f'], [-0.08, -0.1, 0.05, 0.018, '#6a4d33']] },
  { ground: '#47434a', hill: [-0.02, 0.01, 0.02, 0.0], actors: [[-0.05, -0.12, 0.17, 0.3, '#6a3633', false, -0.7, 0.09]], things: [[0.05, -0.09, 0.07, 0.035, '#8a5b4e'], [0.12, -0.07, 0.025, 0.025, '#8a5b4e']] },
];
function actor(m: Mason, g: THREE.Matrix4, [x, y, h, lean, cloth, skirt, tool, len]: Actor): void {
  const C = paint(cloth, 0.6), k = h / 0.17, X = (u: number, v: number): P2 => [x + (u + lean * Math.max(0, v - 0.08)) * k, y + v * k];
  if (skirt) m.panel(g, [X(-0.034, 0), X(0.034, 0), X(0.016, 0.085), X(-0.016, 0.085)], 0.095, C);
  else for (const q of [-1, 1]) m.panel(g, [X(q * 0.02 - 0.009, 0), X(q * 0.02 + 0.009, 0), X(q * 0.007 + 0.01, 0.085), X(q * 0.007 - 0.01, 0.085)], 0.095, paint('#54483c'));
  m.panel(g, [X(-0.018, 0.075), X(0.018, 0.075), X(0.024, 0.13), X(0.008, 0.142), X(-0.008, 0.142), X(-0.024, 0.13)], 0.0955, C);
  m.panel(g, ellipse(...X(0, 0.158), 0.0125 * k, 0.015 * k, 10), 0.096, FLESH); m.panel(g, ellipse(...X(-0.002, 0.167), 0.014 * k, 0.008 * k, 8), 0.0965, INK);
  const s = tool ? Math.sign(Math.sin(tool)) : 1, hand = X(s * 0.05, 0.095); ribbon(m, g, [X(s * 0.02, 0.128), hand], 0.01, 0.0968, C); m.panel(g, ellipse(...hand, 0.006, 0.006, 6), 0.097, FLESH);
  if (tool) ribbon(m, g, [[hand[0] - Math.sin(tool) * len * 0.4, hand[1] - Math.cos(tool) * len * 0.4], [hand[0] + Math.sin(tool) * len * 0.6, hand[1] + Math.cos(tool) * len * 0.6]], 0.006, 0.0975, paint('#c9b083'));
}
/** siluety znamení od Berana po Ryby: elipsy [x, y, rx, ry, natočení] a tahy v poli −1 až 1 */
const BEASTS: readonly { e?: readonly (readonly number[])[]; t: readonly string[] }[] = [
  { e: [[0, 0.05, 0.42, 0.26], [0.5, 0.32, 0.17, 0.14]], t: ['-.3 -.1 -.32 -.6', '-.1 -.1 -.08 -.6', '.2 -.1 .22 -.6', '.36 0 .38 -.6', '.45 .42 .32 .55 .28 .32 .4 .28', '-.4 .1 -.52 -.1'] },
  { e: [[0, 0.02, 0.5, 0.27], [0.58, 0.28, 0.18, 0.15]], t: ['-.36 -.1 -.42 -.62', '-.18 -.1 -.16 -.62', '.26 -.1 .24 -.62', '.42 0 .46 -.62', '.5 .4 .42 .6', '.66 .4 .76 .58', '-.48 .1 -.66 .2 -.62 -.3'] },
  { e: [[-0.25, 0.5, 0.12, 0.13], [0.25, 0.5, 0.12, 0.13], [-0.25, 0.12, 0.15, 0.27], [0.25, 0.12, 0.15, 0.27]], t: ['-.3 -.1 -.36 -.65', '-.18 -.1 -.14 -.65', '.18 -.1 .14 -.65', '.3 -.1 .36 -.65', '-.14 .25 .14 .25', '.36 .25 .58 0'] },
  { e: [[0, 0, 0.36, 0.26]], t: ['-.25 .1 -.55 .4 -.35 .65', '.25 .1 .55 .4 .35 .65', '-.3 0 -.65 .05', '.3 0 .65 .05', '-.3 -.1 -.62 -.25', '.3 -.1 .62 -.25', '-.2 -.2 -.45 -.5', '.2 -.2 .45 -.5'] },
  { e: [[-0.02, 0, 0.42, 0.2], [0.45, 0.28, 0.23, 0.24]], t: ['-.32 -.1 -.42 -.6', '-.16 -.1 -.1 -.6', '.22 -.1 .4 -.55', '.3 0 .66 -.2', '-.4 .08 -.68 .2 -.6 .55'] },
  { e: [[0, 0.55, 0.13, 0.14], [0, 0.15, 0.17, 0.28], [0, -0.35, 0.27, 0.32]], t: ['.12 .3 .5 .15', '.5 .05 .5 .5', '-.12 .3 -.4 0'] },
  { e: [[-0.5, -0.25, 0.22, 0.09], [0.5, -0.25, 0.22, 0.09]], t: ['0 .6 0 -.6', '-.55 .42 .55 .42', '-.5 .42 -.66 -.2', '-.5 .42 -.34 -.2', '.5 .42 .34 -.2', '.5 .42 .66 -.2', '-.2 -.6 .2 -.6'] },
  { e: [[0, 0.1, 0.17, 0.32]], t: ['-.1 .35 -.35 .5 -.25 .7', '.1 .35 .35 .5 .25 .7', '-.12 .15 -.45 .2', '.12 .15 .45 .2', '-.12 0 -.45 -.1', '.12 0 .45 -.1', '0 -.2 .05 -.5 .35 -.62 .5 -.35'] },
  { e: [[-0.12, -0.05, 0.42, 0.2], [0.25, 0.32, 0.13, 0.22], [0.27, 0.62, 0.1, 0.11]], t: ['-.4 -.15 -.45 -.62', '-.22 -.15 -.2 -.62', '.1 -.15 .1 -.62', '.24 -.1 .34 -.62', '.3 .4 .62 .4', '.5 .72 .68 .4 .5 .1', '-.5 0 -.68 -.3'] },
  { e: [[-0.02, 0, 0.42, 0.2], [0.48, 0.3, 0.16, 0.13]], t: ['-.32 -.1 -.38 -.6', '-.16 -.1 -.12 -.6', '.2 -.1 .2 -.6', '.34 0 .4 -.6', '.45 .4 .3 .66 .1 .68', '.56 .18 .56 .05', '-.42 .08 -.52 .22'] },
  { e: [[-0.05, 0.55, 0.13, 0.14], [-0.05, 0.15, 0.17, 0.28], [0.42, 0.18, 0.13, 0.17]], t: ['-.12 -.1 -.2 -.65', '.04 -.1 .1 -.65', '.05 .3 .4 .25', '.42 0 .36 -.3 .5 -.62'] },
  { e: [[-0.02, 0.3, 0.45, 0.15], [0.02, -0.3, 0.45, 0.15]], t: ['-.42 .3 -.66 .48', '-.42 .3 -.66 .12', '.42 -.3 .66 -.12', '.42 -.3 .66 -.48', '.4 .28 .55 0 -.4 -.28'] },
];
function calendar(m: Mason): void {
  // kresba desky je v míře poloměru 1,15 m, K ji zvětší na skutečný (O.rCal)
  const f = at(0, O.calY, O.face), r = 1.15, K = O.rCal / r, E = O.rCal, ID = new THREE.Matrix4().makeScale(K, K, 1), on = (x: number, y: number) => ID.clone().multiply(at(x, y, 0));
  // černý kamenný prstenec: vnitřní hrana, hluboký žlab s věncem, vnější prut; nahoře nese ještě předsazený oblouk
  m.trim(f, ellipse(0, 0, E + 0.02, E + 0.02, 72), [[-0.03, 0.1], [0.0, 0.15], [0.03, 0.14], [0.05, 0.05], [0.17, 0.05], [0.19, 0.16], [0.23, 0.2], [0.27, 0.17], [0.3, 0]], CARVED, true);
  const arc = (q: number, w: number, n = 48): P2[] => Array.from({ length: n + 1 }, (_, k) => polar(w - k / n * 2 * w, q));
  m.trim(f, arc(E + 0.3, 1.62), [[0, 0], [0.01, 0.2], [0.05, 0.27], [0.1, 0.26], [0.13, 0.2], [0.17, 0.18], [0.2, 0]], CARVED);
  m.fine(() => {
    // věnec: vlnící se výhonek, listy střídavě dovnitř a ven, v ohybech bobule
    const n = 34, vine = (t: number) => { const a = t / n * TAU, q = E + 0.13 + 0.032 * Math.sin(t * Math.PI); return V(...polar(a, q), 0.12 + 0.015 * Math.cos(t * 2 * Math.PI)).applyMatrix4(f); };
    for (let k = 0; k < n * 4; k++) m.rod(vine(k / 4), vine((k + 1) / 4), 0.018, CARVED, 5);
    for (let k = 0; k < n; k++) {
      const s = k % 2 ? 1 : -1, g = spin(f, (k + 0.5) / n * TAU).multiply(at(0, E + 0.13 - s * 0.03, 0.09));
      for (const q of [-1, 1]) leaf(m, g.clone().multiply(new THREE.Matrix4().makeRotationZ((s > 0 ? 0 : Math.PI) + q * 0.95)), 0.17, 0.2, 0.17, CARVED);
      const b = V(...polar((k + 0.5) / n * TAU, E + 0.13 + s * 0.05), 0.14).applyMatrix4(f); m.ball(b.x, b.y, b.z, 0.026, CARVED, 6);
    }
    // kraby na hřbetu oblouku: zahnutý list na krátkém stonku, uprostřed kytka
    for (let k = -7; k <= 7; k++) { const g = spin(f, k * 0.205).multiply(at(0, E + 0.47, 0.17)); for (const q of k ? [Math.sign(k) * -0.5, Math.sign(k) * 0.75] : [-0.8, 0, 0.8]) leaf(m, g.clone().multiply(new THREE.Matrix4().makeRotationZ(q)), 0.2, 0.25, 0.2, CARVED); }
    // spodní cípy: přikrčené postavičky opřené o prstenec
    for (const s of [-1, 1]) {
      const B = (x: number, y: number, z: number) => V(s * x, y, O.face + z);
      m.mesh(new THREE.SphereGeometry(1, 12, 8), at(s * 1.52, 3.36, O.face + 0.12).multiply(new THREE.Matrix4().makeRotationZ(s * 0.5)).multiply(new THREE.Matrix4().makeScale(0.26, 0.16, 0.13)), CARVED, true);
      const h = B(1.24, 3.42, 0.24); m.ball(h.x, h.y, h.z, 0.1, CARVED, 12, 1.15); m.ball(h.x, h.y - 0.02, h.z + 0.09, 0.03, CARVED, 6); m.mesh(new THREE.SphereGeometry(0.115, 10, 6, 0, TAU, 0, 1.7), at(h.x, h.y + 0.02, h.z - 0.02), CARVED, true);
      for (const [x0, y0, x1, y1] of [[1.34, 3.33, 1.14, 3.16], [1.52, 3.3, 1.36, 3.15]]) m.rod(B(x0, y0, 0.2), B(x1, y1, 0.28), 0.045, CARVED, 7, 0.035); m.rod(B(1.68, 3.34, 0.14), B(1.72, 3.14, 0.22), 0.06, CARVED, 7, 0.04);
    }
    // horní cípy: vlevo svinutý výhonek, vpravo pták se složenými křídly
    for (let k = 0; k < 26; k++) { const q = (t: number) => { const a = t * 0.36, w = 0.17 * (1 - t / 30); return V(-1.36 + Math.cos(a) * w, 6.2 + Math.sin(a) * w, O.face + 0.16); }; m.rod(q(k), q(k + 1), 0.026, CARVED, 5); if (k % 4 === 0) leaf(m, at(-1.36 + Math.cos(k * 0.36) * 0.17, 6.2 + Math.sin(k * 0.36) * 0.17, O.face + 0.13).multiply(new THREE.Matrix4().makeRotationZ(k * 0.36 - Math.PI / 2)), 0.15, 0.2, 0.14, CARVED); }
    m.mesh(new THREE.SphereGeometry(1, 12, 8), at(1.37, 6.14, O.face + 0.2).multiply(new THREE.Matrix4().makeRotationZ(-0.35)).multiply(new THREE.Matrix4().makeScale(0.09, 0.19, 0.09)), CARVED, true); m.rod(V(1.32, 6.27, O.face + 0.22), V(1.27, 6.4, O.face + 0.26), 0.045, CARVED, 7, 0.035); m.ball(1.26, 6.42, O.face + 0.27, 0.05, CARVED, 8); m.rod(V(1.23, 6.42, O.face + 0.28), V(1.14, 6.39, O.face + 0.29), 0.022, CARVED, 6, 0.004);
    for (let k = 0; k < 5; k++) leaf(m, at(1.42 + k * 0.022, 6.28 - k * 0.03, O.face + 0.2 + k * 0.01).multiply(new THREE.Matrix4().makeRotationZ(Math.PI + 0.12 + k * 0.1)), 0.1, 0.34 - k * 0.03, 0.05, CARVED);
  });
  flat(m, f, [[-0.03, E + 0.05], [0, E - 0.28], [0.03, E + 0.05]], 0.13, GOLD);
  m.part('calendar', f, () => {
    const text = paint('#a8b6ba', 0.6), red = paint('#8a4038', 0.6), gold: Stone = { ...GOLD, rough: 0.26 }, R = 0.945, D = 0.752, B = 0.19, d = 0.432, b = 0.108, HALF = TAU / 24;
    m.panel(ID, ellipse(0, 0, r, r, 72), 0.08, text); m.panel(ID, ellipse(0, 0, R, R, 72), 0.086, gold); ring(m, ID, R - 0.004, R + 0.012, 0.0935, gold); ring(m, ID, r - 0.012, r, 0.0935, INK);
    // popis dní drobným písmem ve třech sloupcích po paprsku; čitelný text model nemá
    for (let q = 0; q < 365; q++) {
      const a = (q + 0.5) / 365 * TAU, n = (k: number) => Math.abs(Math.sin(q * 12.9898 + k * 4.1)) , ink = q % 7 ? INK : red;
      ribbon(m, ID, [polar(a, R + 0.022), polar(a, R + 0.034)], 0.007, 0.0935, ink); ribbon(m, ID, [polar(a, R + 0.046), polar(a, R + 0.075 + 0.035 * n(1))], 0.005, 0.0935, ink); ribbon(m, ID, [polar(a, R + 0.122), polar(a, R + 0.14 + 0.038 * n(2))], 0.005, 0.0935, INK);
    }
    // tmavě vínová pole mezi medailony: vnější, střední a vnitřní cípy
    const half = (q: number) => Math.min(...([[D, B + 0.016], [d, b + 0.013]] as const).map(([c, o]) => { const v = (q * q + c * c - o * o) / (2 * q * c); return HALF - (v >= 1 ? 0 : Math.acos(Math.max(-1, v))); }));
    const cells: number[][] = [[]]; for (let q = 0.325; q < R - 0.012; q += 0.008) { if (half(q) * q > 0.006) cells[cells.length - 1].push(q); else if (cells[cells.length - 1].length) cells.push([]); }
    const fields = cells.filter((c) => c.length > 2);
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * TAU;
      fields.forEach((qs, n) => {
        const pts = [...qs.map((q): P2 => polar(a + half(q), q)), ...[...qs].reverse().map((q): P2 => polar(a - half(q), q))], mid = (qs[0] + qs[qs.length - 1]) / 2; m.panel(ID, pts.reverse(), 0.09, MAROON);
        if (n === fields.length - 1) { // střídavě zlatá mříž a tečky
          const top = qs[qs.length - 1], bot = qs[0]; for (let k = 0; k < 5; k++) { const q = bot + (top - bot) * (0.35 + 0.14 * k), w = half(q) * 0.8; if (i % 2) ribbon(m, ID, [polar(a - w, q), polar(a + w, q)], 0.006, 0.0935, gold); else for (let u = 0; u <= k; u++) m.panel(ID, ellipse(...polar(a + (k ? (u / k * 2 - 1) * w * 0.85 : 0), q), 0.008, 0.008, 6), 0.0935, gold); }
          if (i % 2) for (const u of [-0.6, 0, 0.6]) ribbon(m, ID, [polar(a + u * half(bot + (top - bot) * 0.45), bot + (top - bot) * 0.3), polar(a + u * half(top), top)], 0.006, 0.0935, gold);
        } else if (n === 0) flat(m, spin(ID, a), [[-0.022, mid + 0.01], [0, mid - 0.035], [0.022, mid + 0.01], [0, mid + 0.03]], 0.0935, gold);
        else for (let k = 0; k < 4; k++) { const e = k * TAU / 4 + TAU / 8, [px, py] = polar(a, mid); m.panel(ID, ellipse(px + Math.cos(e) * 0.02, py + Math.sin(e) * 0.02, 0.013, 0.013, 8), 0.0935, k % 2 ? paint('#b9b39a') : gold); }
      });
    }
    for (let i = 0; i < 12; i++) {
      const a = (i + 0.5) / 12 * TAU, L = LABOURS[i], g = on(...polar(a, D)).multiply(new THREE.Matrix4().makeRotationZ(-a)), q = B - 0.006;
      // zlatá obloha je pozadí desky, krajina zakrývá spodek pole
      const low: P2[] = Array.from({ length: 19 }, (_, k) => { const t = Math.PI + k / 18 * Math.PI; return [Math.cos(t) * q, Math.sin(t) * q] as P2; }), ys = L.hill, top: P2[] = Array.from({ length: 9 }, (_, k) => { const u = 1 - k / 8 * 2, e = (1 - Math.abs(u)) ** 0.5, v = ys[Math.min(3, Math.floor(k / 2.1))]; return [u * q * 0.985, v * e + 0.03 * e * Math.sin(k * 1.9 + i)] as P2; });
      m.panel(g, [...low, ...top.slice(1, -1)], 0.0905, paint(L.ground, 0.65)); m.panel(g, [...low.slice(2, -2).map(([x, y]): P2 => [x * 0.97, y * 0.97]), [q * 0.5, -0.09], [0, -0.1], [-q * 0.6, -0.085]], 0.092, paint('#332a28', 0.65));
      for (const [x, y, rx, ry, c] of L.things) m.panel(g, ellipse(x, y, rx, ry, 12), 0.0935, paint(c, 0.65)); for (const p of L.actors) actor(m, g, p);
      m.trim(g, ellipse(0, 0, q, q, 32), [[-0.004, 0.088], [0, 0.101], [0.01, 0.101], [0.014, 0.085]], gold, true);
      const h = on(...polar(a, d)).multiply(new THREE.Matrix4().makeRotationZ(-a)), z = BEASTS[(i + 9) % 12], k = b * 0.82, C = paint(i % 3 ? '#5b3424' : '#474a35', 0.6);
      for (const [x, y, rx, ry] of z.e ?? []) m.panel(h, ellipse(x * k, y * k, rx * k, ry * k, 14), 0.092, C); for (const t of z.t) { const v = t.split(' ').map(Number), pts: P2[] = []; for (let n = 0; n < v.length; n += 2) pts.push([v[n] * k, v[n + 1] * k]); ribbon(m, h, pts, 0.11 * k, 0.093, C); }
      m.trim(h, ellipse(0, 0, b - 0.004, b - 0.004, 24), [[-0.003, 0.088], [0, 0.099], [0.008, 0.099], [0.012, 0.085]], gold, true);
    }
  });
  // střed se s deskou neotáčí, znak stojí na fotografiích z různých období vždy svisle
  const C = f.clone().multiply(ID); C.elements[14] += 0.002; const gold: Stone = { ...GOLD, rough: 0.26 };
  // tmavý střed se zlatým úponkem a hradbou Starého Města
  m.panel(C, ellipse(0, 0, 0.312, 0.312, 48), 0.094, paint('#2f2a24', 0.55)); m.trim(C, ellipse(0, 0, 0.312, 0.312, 48), [[-0.012, 0.094], [-0.004, 0.12], [0.004, 0.12], [0.012, 0.085]], gold, true); ring(m, C, 0.292, 0.297, 0.098, gold, 48); m.panel(C, ellipse(0, 0, 0.176, 0.176, 40), 0.096, MAROON); ring(m, C, 0.172, 0.179, 0.098, gold, 48);
  for (let i = 0; i < 12; i++) { // úponek: oblouk s dvěma svinutými výhonky
    const c = spin(C, i / 12 * TAU); ribbon(m, c, Array.from({ length: 9 }, (_, k) => polar((k / 8 - 0.5) * TAU / 12, 0.2 + 0.03 * Math.sin(k / 8 * Math.PI) ** 2)), 0.006, 0.098, gold);
    for (const q of [-1, 1]) ribbon(m, c, Array.from({ length: 14 }, (_, k) => { const t = k / 13, b = -0.4 + t * 5.2, w = 0.03 * (1 - 0.72 * t); return [q * (0.031 - Math.cos(b) * w), 0.25 + Math.sin(b) * w] as P2; }), 0.006, 0.098, gold); m.panel(c, ellipse(0, 0.275, 0.008, 0.013, 8), 0.098, gold);
  }
  const wall = (p: P2[]) => { m.plate(C, p, [], 0.096, 0.112, gold); }, cut = (p: P2[]) => { m.panel(C, p, 0.1135, MAROON); };
  wall(slab(0.196, -0.15, -0.045)); wall(slab(0.17, -0.045, 0.012)); for (let k = 0; k < 7; k++) wall(shift(slab(0.018, -0.045, -0.032), -0.087 + k * 0.029, 0));
  for (const x of [-0.066, 0, 0.066]) { const h = x ? 0.082 : 0.094; wall(shift(slab(0.044, 0.012, h), x, 0)); wall([[x - 0.028, h], [x + 0.028, h], [x, h + 0.036]]); cut(shift(roundArch(0.017, 0.03, 5), x, h - 0.052)); }
  cut(gothicArch(0.062, 0.045, 0.95, 5).map(([x, y]) => [x, y - 0.149] as P2)); for (const x of [-0.055, 0.055]) cut(shift(slab(0.016, -0.034, -0.006), x, 0)); ribbon(m, C, [[0, -0.149], [0, -0.075]], 0.004, 0.115, gold); ribbon(m, C, [[-0.03, -0.115], [0.03, -0.115]], 0.004, 0.115, gold);
}

function windows(m: Mason, statues: Statues): void {
  const { winX, winY, winH, winW, face } = O, robes = ['#7b2d26', '#2f4a7a', '#5d6b3a', '#8a6a2f', '#4f3a62', '#2f5f5a'], ids = ['kniha', 'biskup', 'svetice'];
  for (const s of [-1, 1]) {
    const cx = s * winX, arch = shift(slab(winW, 0, winH), cx, winY);
    m.trim(FRONT, arch, [[-0.01, 0], [-0.01, 0.06], [0.04, 0.1], [0.09, 0.05], [0.12, 0]], CARVED, true);
    // okenice s modrou vitráží v olovu
    m.part(s < 0 ? 'shutterL' : 'shutterR', at(cx + s * winW / 2, winY, face + 0.02), () => {
      const o = shift(slab(winW, 0, winH), -s * winW / 2, 0); m.panel(ID, o, 0, { color: '#3a5c9c', kind: KIND.glass, soot: 0.5, rough: 0.1 }); m.wall(at(0, 0, 0, Math.PI), o.map(([x, y]) => [-x, y] as P2).reverse(), [], paint('#4a3a28'));
      m.trim(ID, o, [[-0.045, 0], [-0.045, 0.025], [0, 0.025], [0, 0]], GOLD, true); for (let i = 0; i < 3; i++) for (let k = 0; k < 5; k++) star(m, at(-s * winW / 2 + (i - 1) * 0.15, 0.13 + k * 0.185, 0.008), 0.055, paint('#cfd6de', 0.4), 4, 0.3);
    });
    m.part(s < 0 ? 'carouselL' : 'carouselR', at(cx, winY, O.carouselZ), () => {
      m.loft(0, 0, [[0.62, -0.04], [0.62, 0], [0, 0.001]], 20, paint('#5a4630'));
      for (let i = 0; i < 6; i++) { const a = i / 6 * TAU, g = at(Math.sin(a) * 0.42, 0, Math.cos(a) * 0.42, a); if (statues.size) place(m, statues, ids[(i + (s > 0 ? 1 : 0)) % 3], g.clone().multiply(new THREE.Matrix4().makeScale(0.46, 0.46, 0.46)), paint(robes[i])); ring(m, tr(g, 0, 0.8, -0.05), 0.05, 0.085, 0, GOLD, 16); }
    });
  }
  // anděl mezi okénky, kohout ve výklenku nad nimi
  m.loft(0, face + 0.18, [[0.02, winY - 0.5], [0.12, winY - 0.3], [0.22, winY - 0.08], [0.22, winY]], 8, CARVED); m.prism(ngon(0, face + 0.18, 0.22, 8), winY - 0.01, winY, CARVED);
  if (statues.has('svetice')) m.fine(() => place(m, statues, 'svetice', at(0, winY, face + 0.18).multiply(new THREE.Matrix4().makeScale(0.62, 0.62, 0.5)), { color: '#a58f6c', soot: 0.25 }));
  m.fine(() => { for (const s of [-1, 1]) for (let k = 0; k < 7; k++) { const a = 0.5 + k * 0.2; m.rod(V(s * 0.08, winY + 0.82, face + 0.06), V(s * (0.1 + Math.sin(a) * (0.5 - k * 0.03)), winY + 0.82 + Math.cos(a) * 0.45 - k * 0.03, face + 0.05), 0.035, { color: '#a58f6c', soot: 0.25 }, 5, 0.012); } });
  const ry = winY + winH + 0.42, nic = shift(roundArch(0.5, 0.3, 8), 0, ry - 0.08);
  m.panel(FRONT, nic, 0.012, paint('#3b2f22')); m.trim(FRONT, nic, [[-0.01, 0], [-0.01, 0.09], [0.06, 0.12], [0.1, 0]], CARVED, true);
  m.fine(() => {
    m.mesh(new THREE.SphereGeometry(0.12, 14, 10), at(0, ry + 0.12, face + 0.14).multiply(new THREE.Matrix4().makeScale(1.25, 0.95, 0.8)), GOLD, true); m.rod(V(0.08, ry + 0.16, face + 0.14), V(0.14, ry + 0.33, face + 0.14), 0.06, GOLD, 8, 0.04); m.ball(0.15, ry + 0.35, face + 0.14, 0.055, GOLD, 10); m.rod(V(0.19, ry + 0.35, face + 0.14), V(0.26, ry + 0.33, face + 0.14), 0.02, GOLD, 5, 0.003);
    for (let k = 0; k < 6; k++) { const a = 0.35 + k * 0.22; m.rod(V(-0.1, ry + 0.14, face + 0.14), V(-0.12 - Math.sin(a) * 0.24, ry + 0.16 + Math.cos(a) * 0.26, face + 0.14), 0.03, GOLD, 5, 0.012); } for (const k of [0, 1, 2]) m.ball(0.12 + k * 0.035, ry + 0.41 - Math.abs(k - 1) * 0.015, face + 0.14, 0.02, paint('#a32a22'), 6);
  });
}

/** tmavá kamenná výzdoba kolem obou desek: svazkové sloupky, fiály, lávka s mříží a listový krakorec */
function frame(m: Mason, statues: Statues): void {
  const z = O.face;
  void statues;
  // zčernalé kamenné desky s kruhovým výřezem kolem obou ciferníků, v cípech listoví
  for (const [y0, y1, cy, r] of [[3.05, 6.56, O.calY, O.rCal + 0.2], [6.56, 10.42, O.dialY, O.rCap + 0.72]]) {
    m.plate(FRONT, slab(zone * 2, y0, y1), [ellipse(0, cy, r, r, 48)], 0, 0.09, CARVED);
    if (cy > 6) m.fine(() => { for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (let i = 0; i < 18; i++) { const a = Math.PI / 4 + (i - 8.5) * 0.075, q = r + 0.16 + 0.17 * (i % 4), x = sx * Math.sin(a) * q, y = cy + sy * Math.cos(a) * q; if (Math.abs(x) < zone - 0.1 && y > y0 + 0.1 && y < y1 - 0.1) leaf(m, at(x, y, z + 0.09).multiply(new THREE.Matrix4().makeRotationZ(-sx * sy * a + (sy < 0 ? Math.PI : 0) + (i % 2 ? 0.5 : -0.5))), 0.3, 0.42, 0.16, CARVED); } });
  }
  for (const s of [-1, 1]) {
    // hlavní pilířky od podnože po stříšku
    for (const [x, w, y0, y1, h] of [[zone, 0.3, 6.6, 10.4, 1.9], [3.15, 0.22, 6.6, 9.2, 1.5], [1.95, 0.22, 0, 6.02, 0.5]]) {
      const px = s * x;
      m.box(px, z + w / 2, w, w, y0, y1, CARVED);
      for (const q of [-1, 1]) m.loft(px + q * w * 0.5, z + w, [[0.05, y0], [0.05, y1]], 6, CARVED);
      for (let y = y0 + 1.3; y < y1 - 0.4; y += 1.55) m.course(rect(px, z + w / 2, w, w), [[0, -0.08], [0.06, -0.03], [0.07, 0.03], [0, 0.1]], y, CARVED);
      m.pinnacle(px, z + w / 2, y1, w * 0.92, h, CARVED, 0.4, 0, 6);
      m.fine(() => { for (let k = 0; k < 3; k++) leaf(m, at(px, y0 + 0.02, z + w, (k - 1) * 0.6), w * 0.8, 0.5, 0.22, CARVED); });
    }
    // slepé lomené pole mezi pilířky
    m.fine(() => { for (const [x, y, w, h] of [[2.75, 6.7, 0.5, 1.2], [2.75, 9.3, 0.5, 0.9]]) { m.trim(FRONT, shift(gothicArch(w, h, 0.95, 5), s * x, y), [[0, 0], [0, 0.08], [0.06, 0.08], [0.1, 0]], CARVED, true); m.trim(FRONT, shift(foil(0, h * 0.72, w * 0.3, 3, 4), s * x, y), [[0, 0], [0, 0.05], [0.04, 0.05], [0.06, 0]], CARVED, true); } });
  }
  // lávka před ciferníkem na listovém krakorci
  const y = 6.86;
  m.course([[2.5, z], [2.5, z + 0.62], [-2.5, z + 0.62], [-2.5, z]], [[-0.62, -0.3], [-0.3, -0.25], [-0.06, -0.13], [0.02, -0.07], [0.06, 0], [0.06, 0.07], [-0.6, 0.07]], y, CARVED, false);
  m.fine(() => {
    for (let i = 0; i < 20; i++) { const x = -2.35 + i * 4.7 / 19; leaf(m, at(x, y - 0.32, z + 0.14).multiply(new THREE.Matrix4().makeRotationX(0.95)), 0.24, 0.42, 0.14, CARVED); }
    for (let i = 0; i <= 40; i++) { const x = -2.48 + i * 4.96 / 40; m.rod(V(x, y + 0.07, z + 0.6), V(x, y + 0.52, z + 0.6), 0.008, IRON, 4); }
    for (const h of [0.52, 0.3]) m.rod(V(-2.48, y + h, z + 0.6), V(2.48, y + h, z + 0.6), 0.012, IRON, 5);
  });
  // balkonek s dveřmi vlevo: rám s listovou nadpraží, mříž, bohatý listový krakorec
  const door = shift(slab(0.82, 0, 1.55), -3.5, y + 0.12); m.panel(FRONT, door, 0.012, { color: '#30323a', kind: KIND.louvre, rough: 0.6 }); m.trim(FRONT, door, [[0, 0], [0, 0.08], [0.07, 0.14], [0.13, 0.08], [0.18, 0.16], [0.26, 0]], CARVED, true);
  m.course([[-2.75, z], [-2.75, z + 0.72], [-4.35, z + 0.72], [-4.35, z]], [[-0.7, -0.25], [-0.2, -0.2], [0, -0.1], [0.06, 0], [0.06, 0.08], [-0.7, 0.08]], y, CARVED, false);
  m.fine(() => {
    m.trim(FRONT, [[-4.15, y + 1.95], [-2.85, y + 1.95]], [[-0.22, 0], [-0.2, 0.22], [-0.08, 0.26], [0.02, 0.18], [0.05, 0]], CARVED);
    for (let i = 0; i < 9; i++) leaf(m, at(-4.05 + i * 0.14, y + 1.93, z + 0.12), 0.18, 0.26, 0.14, CARVED);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 9 - j; i++) { const x = -3.55 + (i - (8 - j) / 2) * (0.19 - j * 0.012); leaf(m, at(x, y - 0.42 - j * 0.24, z + 0.5 - j * 0.13).multiply(new THREE.Matrix4().makeRotationX(0.5)).multiply(new THREE.Matrix4().makeRotationZ(Math.sin(i * 3.1 + j) * 0.7)), 0.3, 0.42, 0.24, CARVED); }
    for (let i = 0; i <= 14; i++) { const x = -4.35 + i * 1.6 / 14; m.rod(V(x, y + 0.08, z + 0.7), V(x, y + 0.95, z + 0.7), 0.012, IRON, 5); } m.rod(V(-4.35, y + 0.95, z + 0.7), V(-2.75, y + 0.95, z + 0.7), 0.02, IRON, 6); m.rod(V(-4.35, y + 0.95, z), V(-4.35, y + 0.95, z + 0.7), 0.02, IRON, 6);
  });
  m.loft(-3.55, z + 0.12, [[0.04, y - 1.35], [0.25, y - 1.0], [0.5, y - 0.5], [0.62, y - 0.18]], 8, CARVED);
  // podnož desky: kamenný pás na dvou pilířcích, pod ním kvádrová stěna skříně s okovanými dveřmi
  m.course([[zone, z], [zone, z + 0.3], [-zone, z + 0.3], [-zone, z]], [[-0.3, -0.2], [-0.06, -0.16], [0.02, -0.08], [0.04, 0], [0.04, 0.05], [-0.3, 0.1]], 3.05, CARVED, false);
  const gate = shift(gothicArch(0.95, 1.35, 0.75, 7), -0.2, 0); m.panel(FRONT, gate, 0.014, paint('#4a4742', 0.6)); m.trim(FRONT, [...gate.slice(1), gate[0]], [[-0.03, 0], [-0.02, 0.05], [0.05, 0.08], [0.13, 0.05], [0.15, 0]], TRIM);
  m.fine(() => { for (let i = 0; i < 6; i++) m.rod(V(-0.64, 0.2 + i * 0.26, z + 0.025), V(0.24, 0.2 + i * 0.26, z + 0.025), 0.014, IRON, 5); m.rod(V(0.13, 0.95, z + 0.03), V(0.13, 1.12, z + 0.03), 0.02, IRON, 6); });
}

/** malovaná dřevěná figura: tvář, vlasy, plášť, světlejší spodní roucho a zlacené lemy (y v metrech sochy, 1,8 m vysoké) */
function dressed(cloak: string, robe: string, top?: Stone): (p: THREE.Vector3) => Stone {
  const C = paint(cloak, 0.55), R = paint(robe, 0.55), skin = paint('#e3b492', 0.6), hair = paint('#6b4a30', 0.7), hem: Stone = { ...GOLD, rough: 0.4 };
  return (p) => (p.y > 1.7 ? top ?? hair : p.y > 1.5 && Math.abs(p.x) < 0.12 ? (p.z > 0.02 ? skin : hair) : p.y > 0.1 && p.y < 0.17 || p.y > 1.38 && p.y < 1.43 ? hem : p.z > 0.02 && Math.abs(p.x) < 0.13 ? R : C);
}

function figures(m: Mason, statues: Statues): void {
  const y = O.dialY - 0.85, z = O.face + 0.2, h = 1.2, k = 0.66, scale = (g: THREE.Matrix4, q: number) => g.clone().multiply(new THREE.Matrix4().makeScale(q, q, q));
  const console_ = (x: number, yy: number, zz: number, r = 0.26) => { m.loft(x, zz, [[0.03, yy - 0.5], [0.12, yy - 0.32], [r, yy - 0.1], [r * 1.04, yy]], 8, CARVED); m.prism(ngon(x, zz, r * 1.04, 8), yy - 0.01, yy, CARVED); };
  const canopy = (x: number, yy: number, zz: number, top = 0.95) => { m.fine(() => { for (let i = 0; i < 6; i++) { const g = at(x, yy, zz, i * TAU / 6).multiply(at(0, 0, 0.21)), w = 0.25; m.plate(g, [[-w / 2, 0], [w / 2, 0], [w / 2, 0.16], [0, 0.4], [-w / 2, 0.16]], [shift(gothicArch(w * 0.7, 0.015, 0.9, 4), 0, 0.001)], -0.03, 0.02, CARVED, true); } }); m.pinnacle(x, zz, yy + 0.2, 0.17, top, CARVED, 0.3, 0, 4); };
  for (const x of [-2.75, -1.98, 1.98, 2.75]) { console_(x, y, z); if (x !== 1.98) canopy(x, y + h + 0.16, z); }
  const whole = (name: string | null, id: string, x: number, color: (p: THREE.Vector3) => Stone, extra: (g: THREE.Matrix4) => void) => { const g = at(x, y, z), f = () => { if (statues.has(id)) place(m, statues, id, scale(ID, k), color); extra(ID); }; if (name) m.part(name, g, f); else m.fine(() => { if (statues.has(id)) place(m, statues, id, scale(g, k), color); extra(g); }); };
  // Marnivec se zrcátkem, Lakomec s měšcem, Turek s loutnou
  whole('vanityHead', 'svetice', -2.75, dressed('#5f8fb8', '#d8c9a4'), (g) => { m.mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.02, 18).rotateX(Math.PI / 2), tr(g, 0.2, 0.92, 0.14), { color: '#ccd2d6', kind: KIND.paint, metal: 0.9, rough: 0.12 }, true); m.rod(V(0.2, 0.72, 0.14).applyMatrix4(g), V(0.2, 0.84, 0.14).applyMatrix4(g), 0.014, GOLD, 6); });
  whole(null, 'kniha', -1.98, dressed('#7f8a4e', '#b98d5a'), (g) => { const p = V(-0.2, 0.62, 0.3).applyMatrix4(g); m.ball(p.x, p.y, p.z, 0.085, GOLD, 12, 1.2); m.rod(V(-0.3, 0, 0.2).applyMatrix4(g), V(-0.27, 1.05, 0.26).applyMatrix4(g), 0.016, paint('#4a3826'), 6); });
  whole('turkHead', 'biskup', 2.75, dressed('#b8504a', '#d9b45c', paint('#efe9da')), (g) => { m.mesh(new THREE.TorusGeometry(0.075, 0.04, 8, 18).rotateX(Math.PI / 2), tr(g, 0, 1.12, 0.02), paint('#e8e2d2'), true); m.mesh(new THREE.SphereGeometry(0.13, 14, 10), tr(g, 0.05, 0.6, 0.24).multiply(new THREE.Matrix4().makeScale(1, 0.8, 0.35)), paint('#8a5a30'), true); m.rod(V(0.12, 0.66, 0.24).applyMatrix4(g), V(0.36, 0.86, 0.2).applyMatrix4(g), 0.02, paint('#6b4322'), 6); });
  skeleton(m, at(1.98, y, z), y);
  // čtyři postavy u kalendáře na sloupcích
  const plate: Stone = { ...GOLD, rough: 0.42 }, foot = O.calY - 0.5, hair = paint('#4a2d1c', 0.7), robe = paint('#86502f', 0.55), low: [number, string, number, (p: THREE.Vector3) => Stone][] = [[-2.2, 'kniha', 0.6, dressed('#5d2a28', '#8a6a3c')], [-1.7, 'svetice', 0.65, (p) => (p.y > 1.42 ? (p.z > 0.05 && Math.abs(p.x) < 0.06 && p.y < 1.68 ? FLESH : p.y > 1.5 ? hair : robe) : p.y > 0.1 && p.y < 0.16 ? GOLD : robe)], [1.74, 'biskup', 0.6, dressed('#b79e72', '#24554f', paint('#2f6a58'))], [2.2, 'kniha', 0.6, dressed('#5f2c34', '#7d7a3e', plate)]];
  for (const [x, id, size, color] of low) {
    const zz = O.face + 0.34, g = at(x, foot, zz, -x * 0.12); console_(x, foot, zz, 0.2);
    m.fine(() => { for (let i = 0; i < 6; i++) leaf(m, at(x, foot - 0.34, zz, i * TAU / 6).multiply(at(0, 0, 0.12)), 0.15, 0.27, 0.12, CARVED); for (const q of [-0.05, 0.05]) m.rod(V(x + q, 0, zz - 0.14), V(x + q, foot - 0.42, zz - 0.14), 0.055, CARVED, 8); m.loft(x, zz - 0.14, [[0.17, 0], [0.17, 0.35], [0.12, 0.45]], 6, CARVED); });
    if (statues.has(id)) m.fine(() => place(m, statues, id, g.clone().multiply(new THREE.Matrix4().makeScale(size, size, size)), color));
    canopy(x, 5.86, O.face + 0.22, 0.42);
    if (id === 'svetice') angel(m, g.clone().multiply(new THREE.Matrix4().makeScale(1.226, 1.226, 1.226)));
  }
}
/** archanděl u desky: zlatá křídla, zdvižený meč, oválný štít s křížem a zlaté kopí */
function angel(m: Mason, g: THREE.Matrix4): void {
  const wood = paint('#86502f', 0.55), steel: Stone = { color: '#d3d6d2', kind: KIND.paint, metal: 0.7, rough: 0.3 }, P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(g);
  m.fine(() => {
    for (const s of [-1, 1]) for (let k = 0; k < 8; k++) { // pera od lopatek vzhůru a ven, spodní kratší
      const t = k / 7, a = s * (0.2 + 0.95 * t), l = 0.42 - 0.2 * t, x = s * (0.07 + 0.07 * t), y = 0.76 - 0.07 * t, q = tr(g, x, y, -0.09 - 0.012 * k).multiply(new THREE.Matrix4().makeRotationZ(-a));
      m.plate(q, [[-0.03, 0], [0.03, 0], [0.036, l * 0.7], [0.012, l], [-0.02, l * 0.93], [-0.036, l * 0.6]], [], -0.012, 0.012, { ...GOLD, rough: 0.32 }, true); m.rod(V(0, 0.02, 0.014).applyMatrix4(q), V(0, l * 0.94, 0.014).applyMatrix4(q), 0.007, GOLD, 5, 0.003);
    }
    // paže s mečem nad hlavou
    m.rod(P(0.12, 0.74, 0.0), P(0.21, 0.84, 0.05), 0.042, wood, 8, 0.036); m.rod(P(0.21, 0.84, 0.05), P(0.17, 1.0, 0.1), 0.034, wood, 8, 0.026); m.ball(...P(0.17, 1.02, 0.1).toArray(), 0.032, paint('#d9a87e'), 8);
    m.rod(P(0.175, 0.96, 0.1), P(0.165, 1.08, 0.1), 0.013, GOLD, 6); m.rod(P(0.09, 1.08, 0.1), P(0.245, 1.085, 0.1), 0.014, GOLD, 6);
    m.plate(tr(g, 0.165, 1.085, 0.1), [[-0.024, 0], [0.024, 0], [0.02, 0.42], [0, 0.5], [-0.02, 0.42]], [], -0.007, 0.007, steel, true);
    // štít a kopí
    const h = tr(g, 0.13, 0.5, 0.2).multiply(new THREE.Matrix4().makeRotationZ(-0.15)); m.mesh(new THREE.SphereGeometry(1, 20, 10), h.clone().multiply(new THREE.Matrix4().makeScale(0.088, 0.135, 0.03)), steel, true); m.trim(h, ellipse(0, 0, 0.088, 0.135, 24), [[-0.012, 0], [-0.008, 0.022], [0.006, 0.022], [0.01, 0]], GOLD, true);
    for (const [x, y, w, l] of [[0, 0, 0.016, 0.17], [0, 0.025, 0.09, 0.016]]) m.plate(h, shift(slab(w, -l / 2, l / 2), x, y), [], 0.024, 0.036, GOLD);
    m.rod(P(0.03, 0.42, 0.17), P(0.36, 0.76, 0.16), 0.009, GOLD, 6); m.rod(P(0.35, 0.75, 0.16), P(0.395, 0.797, 0.16), 0.018, GOLD, 6, 0.002);
  });
}

/** Smrtka: kostra se žebry, zvedá ruku k provazu zvonku, v druhé přesýpací hodiny */
function skeleton(m: Mason, g: THREE.Matrix4, y: number): void {
  const bone = paint('#d6cdb4', 0.7), P = (x: number, yy: number, z: number) => V(x, yy, z).applyMatrix4(g), rod = (a: number[], b: number[], r: number, r2 = r) => m.rod(P(a[0], a[1], a[2]), P(b[0], b[1], b[2]), r, bone, 7, r2), ball = (x: number, yy: number, z: number, r: number, s = 1) => m.ball(...P(x, yy, z).toArray(), r, bone, 10, s);
  m.fine(() => {
    for (const s of [-1, 1]) {
      rod([s * 0.06, 0.52, 0], [s * 0.07, 0.28, 0.04], 0.022, 0.018); ball(s * 0.07, 0.28, 0.04, 0.03); rod([s * 0.07, 0.28, 0.04], [s * 0.07, 0.04, 0], 0.018, 0.014); rod([s * 0.07, 0.03, -0.02], [s * 0.08, 0.02, 0.12], 0.018, 0.01); ball(s * 0.14, 0.92, 0, 0.03); rod([0, 0.9, 0.03], [s * 0.14, 0.92, 0], 0.012);
      for (let k = 0; k < 7; k++) { const yy = 0.66 + k * 0.037, w = 0.115 - Math.abs(k - 3) * 0.008, a = [0, 0.4, 0.8, 1].map((t) => [s * w * Math.sin(t * Math.PI * 0.85 + 0.15), yy - t * 0.03, -0.05 + 0.13 * t * (1.2 - 0.2 * t)]); for (let i = 0; i < 3; i++) rod(a[i], a[i + 1], 0.009); }
    }
    for (let k = 0; k < 10; k++) ball(0, 0.54 + k * 0.045, -0.045, 0.024, 0.8);
    m.mesh(new THREE.SphereGeometry(0.1, 14, 8), tr(g, 0, 0.53, -0.01).multiply(new THREE.Matrix4().makeScale(1.15, 0.6, 0.75)), bone, true);
    ball(0, 1.05, 0, 0.085, 1.1); m.mesh(new THREE.BoxGeometry(0.075, 0.05, 0.07), tr(g, 0, 0.965, 0.045), bone); for (const s of [-1, 1]) ball(s * 0.03, 1.05, 0.068, 0.001); for (const s of [-1, 1]) m.mesh(new THREE.SphereGeometry(0.024, 8, 6), tr(g, s * 0.032, 1.055, 0.068), paint('#1a1512'), true); m.mesh(new THREE.ConeGeometry(0.014, 0.03, 4), tr(g, 0, 1.015, 0.082), paint('#1a1512'));
    rod([0.14, 0.92, 0], [0.16, 0.8, 0.14], 0.015); rod([0.16, 0.8, 0.14], [0.14, 0.8, 0.3], 0.013);
    // zvonek
    m.rod(P(-0.14, 1.62, -0.3), P(-0.14, 1.62, 0.04), 0.018, IRON, 6); const c = P(-0.14, 0, 0.02); m.loft(c.x, c.z, [[0.1, y + 1.42], [0.085, y + 1.46], [0.06, y + 1.54], [0.035, y + 1.6], [0.01, y + 1.62]], 14, { ...GOLD, color: '#b08a48' }, 0, true);
  });
  const hand = 0.32;
  m.part('hourglass', tr(g, 0.14, 0.92 - hand * Math.cos(1.2), hand * Math.sin(1.2)), () => { const glass: Stone = { color: '#cfc9b4', kind: KIND.paint, rough: 0.15 }; m.loft(0, 0, [[0.045, -0.085], [0.05, -0.05], [0.012, 0], [0.05, 0.05], [0.045, 0.085]], 14, glass, 0, true); for (const s of [-1, 1]) m.mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.014, 14), at(0, s * 0.092, 0), GOLD, true); for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; m.rod(V(Math.sin(a) * 0.055, -0.09, Math.cos(a) * 0.055), V(Math.sin(a) * 0.055, 0.09, Math.cos(a) * 0.055), 0.006, GOLD, 5); } });
  m.part('deathArm', tr(g, -0.14, 0.92, 0), () => { m.rod(V(0, 0, 0), V(0, 0.16, 0.05), 0.015, bone, 7); m.rod(V(0, 0.16, 0.05), V(0, 0.31, 0.02), 0.013, bone, 7); m.ball(0, 0.32, 0.02, 0.022, bone, 8); m.rod(V(0, 0.3, 0.02), V(0, 0.5, 0.02), 0.006, paint('#8a7a5a'), 5); });
}
