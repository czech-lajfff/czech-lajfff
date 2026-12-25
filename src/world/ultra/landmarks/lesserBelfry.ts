// Svatomikulášská městská zvonice v Ultra: pískovcová podsada s portálem, tři řády, ochoz, dřík s hodinami a měděná helmice.
// Rozměry sdílí s běžným modelem (BELL v mikulasPlan.ts); postavy na nárožích zastupují sochy ze sady `brana`.
import * as THREE from 'three';
import { BELL } from '../../mikulasPlan';
import { clockFace, DARK_FACE } from './clock';
import { GLASS, GOLD } from './gothic';
import { at, ellipse, roundArch, shift, type Mason, type P2 } from './mason';
import { leaf, volute } from './ornament';
import { V, block, palace, tr } from './palace';
import type { Statues } from './statues';
import { DARK, DOORS, FOOT, LOUVRE, WARM_TRIM as MOULD, WARM_PALE as PALE, WARM as PLASTER, SAND, SEAM, SHADE, SHELL, box, cartouche, cornice, entablature, figure, glory, lid, modillions, opening, pilaster, ribbon, span, type M4 } from './mikulasParts';

const { rail } = palace({ rustic: MOULD, trim: MOULD });
const chamfer = (h: number, c: number): P2[] => [[-h, -h + c], [-h, h - c], [-h + c, h], [h - c, h], [h, h - c], [h, -h + c], [h - c, -h], [-h + c, -h]];

/** jedno patro: stěny s otvory po stranách, pilastry u nároží a kladí */
function storey(m: Mason, plan: P2[], y0: number, y1: number, top: number, order: { w: number; foot: number; cap: 'c' | 'i'; h: number }, holes: (i: number, f: M4, len: number) => P2[][]): void {
  const n = plan.length;
  for (let i = 0; i < n; i++) {
    const { m: f, len } = span(plan[i], plan[(i + 1) % n]); m.wall(f, [[0, y0], [len, y0], [len, top], [0, top]], len > 5 ? holes(i, f, len) : [], PLASTER);
    const xs = len > 5 ? [order.w * 0.62, len - order.w * 0.62] : len > 1.4 ? (len > order.w * 2.3 ? [len / 2 - order.w * 0.6, len / 2 + order.w * 0.6] : [len / 2]) : [];
    for (const x of xs) { const w = tr(f, x, 0); pilaster(m, w, order.w, y0, y1, 0.2, { cap: order.cap, s: PALE, t: MOULD, foot: order.foot, h: order.h }); entablature(m, w, order.w, y1, top - 0.02, 0.2, MOULD); }
  }
}

export function lesserBelfry(m: Mason, st: Statues): void {
  const B = BELL, body = B.body as P2[], upper = B.upper as P2[], open = (i: number): boolean => i === 2 || i === 4 || i === 5;
  // podsada z pískovcových kvádrů a portál do ulice
  for (let i = 0; i < body.length; i++) {
    const { m: f, len } = span(body[i], body[(i + 1) % body.length]), hole: P2[][] = [];
    if (i === 2) {
      const c = tr(f, len / 2, 0), h = 3.35; hole.push(shift(box(1.35, 0.65, h), len / 2, 0)); m.panel(c, box(1.35, 0.65, h), -0.5, DOORS); m.reveal(c, box(1.35, 0.65, h), 0.3, -0.5, SAND); for (const e of [-1, 1]) { block(m, c, e * 0.95 - 0.27, e * 0.95 + 0.27, -m.under, h, 0, 0.36, SAND); block(m, c, e * 1.05 - 0.36, e * 1.05 + 0.36, h + 0.1, h + 0.5, 0, 0.56, SAND); m.fine(() => volute(m, tr(c, e * 1.2, h + 0.95, 0.3), 0.42, 0.22, SAND, 1.6, -e)); }
      block(m, c, -1.25, 1.25, h, h + 0.35, 0, 0.42, SAND); cartouche(m, tr(c, 0, h + 0.95, 0.45), 0.95, SAND); const o = shift(roundArch(1.05, 0.55, 12), 0, 4.45); m.panel(c, o, 0.3, GLASS); m.trim(c, o, [[0, 0.3], [0, 0.4], [0.12, 0.42], [0.18, 0.36], [0.2, 0]], SAND, true);
      m.trim(c, Array.from({ length: 17 }, (_, k): P2 => { const x = 2.3 * (1 - k / 8); return [x, 5.6 + 0.75 * Math.cos(Math.min(1, Math.abs(x) / 1.7) * Math.PI / 2)]; }), [[-0.1, 0.2], [0, 0.42], [0.12, 0.62], [0.24, 0.66], [0.28, 0]], SAND);
      m.box(0, 7.1, 2.2, 1.2, -m.under, 0.65, SAND);
    }
    m.wall(f, [[0, -m.under], [len, -m.under], [len, B.plinth], [0, B.plinth]], hole, FOOT); if (i !== 2) for (let k = 0; k < 7; k++) block(m, f, 0.02, len - 0.02, k * 0.8 + 0.04, k * 0.8 + 0.78, 0, 0.07, FOOT); else for (let k = 0; k < 7; k++) for (const [a, b] of [[0.02, len / 2 - 1.5], [len / 2 + 1.5, len - 0.02]]) block(m, f, a, b, k * 0.8 + 0.04, k * 0.8 + 0.78, 0, 0.07, FOOT);
  }
  ribbon(m, body, B.plinth - 0.35, [[0, 0], [0.16, 0.06], [0.28, 0.24], [0.28, 0.42], [0, 0.6]], SAND, true);
  // tři řády; k chrámu obrácené stěny nemají v přízemí okna
  storey(m, body, B.plinth, B.first[0] - 1.1, B.first[1], { w: 1.15, foot: 0.9, cap: 'i', h: 0.95 }, (i, f, len) => {
    if (!open(i)) return []; const c = tr(f, len / 2, 0), d = ellipse(0, 7.6, 0.75, 0.75, 24); m.panel(c, d, 0.05, PALE); m.trim(c, d, [[0, 0], [0, 0.1], [0.1, 0.12], [0.16, 0]], MOULD, true); return [shift(opening(m, c, { w: 1.9, y: 9.3, top: 13, hood: 'tri', s: MOULD, pane: LOUVRE, strips: true }), len / 2, 0)];
  });
  storey(m, body, B.first[1], B.second[0] - 1.1, B.second[1], { w: 1.15, foot: 1.5, cap: 'c', h: 1.3 }, (i, f, len) => i % 2 && i !== 5 ? [] : [shift(opening(m, tr(f, len / 2, 0), { w: 2, y: 18, top: 23.4, hood: 'scroll', s: MOULD, pane: LOUVRE, strips: true, boss: 0.45 }), len / 2, 0)]);
  storey(m, upper, B.second[1], B.third[0] - 1, B.third[1], { w: 1, foot: 1.7, cap: 'c', h: 1.15 }, (_, f, len) => [shift(opening(m, tr(f, len / 2, 0), { w: 1.75, y: 30, top: 35, hood: 'scroll', s: MOULD, pane: LOUVRE, strips: true }), len / 2, 0)]);
  for (const [p, [a, b], d] of [[body, B.first, 0.85], [body, B.second, 0.95], [upper, B.third, 0.85]] as const) { const loop = p as P2[], h = b - a; ribbon(m, loop, a, cornice(h, d), MOULD, true); ribbon(m, loop, a, [...lid(h, d, 0).slice(0, 3), [p === body && a > 20 ? -1.6 : -0.1, h + 0.3]], p === body && a > 20 ? SEAM : MOULD, true); modillions(m, [...loop, loop[0]], a + h * 0.5, 0.7, d * 0.8, MOULD, 0.22, 0.28); }
  // segmentové štíty nad druhým patrem
  for (const i of [0, 2, 4, 6]) {
    const { m: f, len } = span(body[i], body[(i + 1) % 8]), c = tr(f, len / 2, B.second[1] - 0.2), A = Math.min(3.4, len / 2), arc: P2[] = Array.from({ length: 17 }, (_, k) => { const x = A * (1 - k / 8); return [x, 1.75 * Math.sqrt(Math.max(0, 1 - (x / A) ** 2)) ** 1.2]; });
    m.panel(c, arc, 0.1, PALE); m.trim(c, arc, [[-0.5, 0.1], [-0.4, 0.24], [-0.3, 0.28], [-0.24, 0.66], [-0.06, 0.8], [0, 0.82]], MOULD); m.trim(c, arc, [[0, 0.82], [0.05, 0.84], [0.1, 0.84], [0.16, -1.2]], SEAM); m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(c, e * 0.6, 0.55, 0.1), 0.34, 0.1, MOULD, 1.5, e); leaf(m, tr(c, e * 1.1, 0.25, 0.1).multiply(new THREE.Matrix4().makeRotationZ(-e * 1.2)), 0.45, 0.9, 0.12, MOULD); } });
  }
  // ochoz
  const q = chamfer(5.05, 1.35); m.prism(q, B.third[1], B.third[1] + 0.08, MOULD); rail(m, q.map(([x, z]): P2 => [x, z]).reverse(), B.third[1] + 0.05, B.rail - B.third[1] + 0.15, true, MOULD, 0.4);
  // dřík se zvukovými okny a hodinami
  const h = B.shaft, plan = chamfer(h, 0.75), stop = B.cornice[1];
  for (let i = 0; i < 8; i++) {
    const { m: f, len } = span(plan[i], plan[(i + 1) % 8]), wide = i % 2 === 0, c = tr(f, len / 2, 0), hole = wide ? [shift(opening(m, c, { ...B.window, s: MOULD, pane: LOUVRE, hood: 'none' }), len / 2, 0)] : [];
    m.wall(f, [[0, B.third[1]], [len, B.third[1]], [len, B.brow], [0, B.brow]], hole, PLASTER);
    if (wide) for (const e of [-1, 1]) { const w = tr(c, e * 1.95, 0); pilaster(m, w, 0.8, B.belt - 0.2, B.cornice[0], 0.2, { s: PALE, t: MOULD, foot: 1, h: 1 }); entablature(m, w, 0.8, B.cornice[0], stop - 0.02, 0.2, MOULD); block(m, w, -0.4, 0.4, stop, B.brow - 0.55, 0, 0.16, PALE); m.fine(() => volute(m, tr(w, e * 0.35, B.clock - 0.6, 0.16), 0.55, 0.2, MOULD, 1.7, -e)); }
    if (!wide) block(m, c, -0.4, 0.4, B.third[1], B.brow - 0.5, 0, 0.18, PALE);
  }
  ribbon(m, plan, B.belt - 0.5, [[0, 0], [0.18, 0.06], [0.24, 0.3], [0, 0.42]], MOULD, true); ribbon(m, plan, B.cornice[0] + 0.55, cornice(0.65, 0.62), MOULD, true); ribbon(m, plan, B.cornice[0] + 0.55, lid(0.65, 0.62, 0), MOULD, true);
  // okřídlené svitky po stranách ciferníků a římsa prohnutá nad nimi
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2, f = at(h * Math.sin(a), 0, h * Math.cos(a), a), arc: P2[] = Array.from({ length: 21 }, (_, k) => { const x = 3 * (1 - k / 10), t = Math.min(1, Math.abs(x) / 2.35); return [x, B.brow - 0.55 + (1.05 + 0.5) * Math.sqrt(Math.max(0, 1 - t * t)) * (t < 1 ? 1 : 0)]; });
    m.panel(f, [[-2.4, B.brow - 0.7], [2.4, B.brow - 0.7], ...arc.slice(3, -3)], 0.1, PALE); m.trim(f, arc, [[-0.22, 0.1], [-0.16, 0.24], [-0.06, 0.3], [-0.02, 0.62], [0.1, 0.72], [0.16, 0.72], [0.22, -0.4]], MOULD);
    clockFace(m, tr(f, 0, B.clock, 0.24), B.clockR, String(i), DARK_FACE, { ...GOLD, metal: 0.7 }, { ...MOULD });
    m.fine(() => { for (const e of [-1, 1]) leaf(m, tr(f, e * 1.95, B.clock - 1.9, 0.18).multiply(new THREE.Matrix4().makeRotationZ(-e * 0.5)), 0.6, 1.1, 0.2, MOULD); });
    // nárožní postavy na soklech
    const b = a + Math.PI / 4, d = (h + 0.1) * Math.SQRT2 * 0.93, s = at(d * Math.sin(b), 0, d * Math.cos(b), b); block(m, s, -0.5, 0.5, B.brow - 0.4, B.brow + 0.5, -0.5, 0.5, MOULD); figure(m, st, ['josef', 'biskup', 'svetice', 'kniha'][i], tr(s, 0, B.brow + 0.5), 2.7, DARK);
    m.ball(d * Math.sin(b), B.brow + 3.5, d * Math.cos(b), 0.1, GOLD, 6);
  }
  ribbon(m, plan, B.brow - 0.55, cornice(0.5, 0.5), MOULD, true); m.prism(chamfer(h + 0.2, 0.8), B.brow - 0.1, B.brow, SEAM);
  // měděné patro s vikýři v kartuších
  const C = B.copper, box4 = chamfer(C.half, 0.5); m.prism(box4, B.brow - 0.1, C.y, SHELL, false); ribbon(m, box4, B.brow, [[0.3, 0], [0.3, 0.12], [0.1, 0.35], [0, 0.4]], SEAM, true); ribbon(m, chamfer(C.half, 0.12), C.y - 0.3, [[0, 0], [0.12, 0.05], [0.2, 0.22], [0.55, 0.4], [0.68, 0.6], [0.68, 0.74], [0.5, 0.86], [-0.2, 1.1]], SHELL, true);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2, f = at(C.half * Math.sin(a), 58.9, C.half * Math.cos(a), a), o = ellipse(0, 0, 0.82, 0.58, 22); m.panel(f, o, 0.12, SHADE); m.trim(f, o, [[0, 0.12], [0, 0.42], [0.12, 0.52], [0.28, 0.44], [0.34, 0.2], [0.36, 0]], SHELL, true);
    m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(f, e * 1.02, -0.72, 0.05), 0.42, 0.22, SHELL, 1.5, e); volute(m, tr(f, e * 0.92, 0.78, 0.05), 0.34, 0.22, SHELL, 1.5, -e); leaf(m, tr(f, e * 0.45, 0.72, 0.25).multiply(new THREE.Matrix4().makeRotationZ(-e * 0.7)), 0.5, 0.7, 0.2, SHELL); } leaf(m, tr(f, 0, 0.78, 0.3), 0.7, 0.75, 0.25, SHELL); m.ball(...(V(0, -0.72, 0.3).applyMatrix4(f).toArray() as [number, number, number]), 0.22, SHELL, 8); });
  }
  // prohnutý jehlan s hranami, články krku, makovice a hvězda
  const E = B.spire, K = Math.SQRT2, sp = new THREE.SplineCurve(E.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(14).map((p): P2 => [p.x * 0.98, p.y]); m.loft(0, 0, sp.map(([r, y]): P2 => [r * K, y]), 4, SHELL, Math.PI / 4);
  for (let i = 0; i < 4; i++) { const a = (i + 0.5) * Math.PI / 2; for (let j = 1; j < sp.length; j++) m.rod(V(sp[j - 1][0] * K * Math.sin(a), sp[j - 1][1], sp[j - 1][0] * K * Math.cos(a)), V(sp[j][0] * K * Math.sin(a), sp[j][1], sp[j][0] * K * Math.cos(a)), 0.09, SHELL, 5); const b = i * Math.PI / 2, f = at(1.72 * Math.sin(b), 65, 1.72 * Math.cos(b), b).multiply(new THREE.Matrix4().makeRotationX(-0.3)); m.trim(f, ellipse(0, 0, 0.45, 0.62, 18), [[0, 0], [0, 0.1], [0.1, 0.1], [0.12, 0]], SHELL, true); }
  m.loft(0, 0, [[1.15 * K, 67.3], [1.6 * K, 67.45], [1.68 * K, 67.65], [1.5 * K, 67.9], [0.95 * K, 68.3], [0.72 * K, 68.7]], 4, SHELL, Math.PI / 4); m.loft(0, 0, [[0.8, 68.6], [0.72, 69.1], [0.95, 69.35], [0.9, 69.6], [0.5, 69.9], [0.42, 70.4], [0.55, 70.6], [0.3, 70.85], [0.22, B.ball - 0.4]], 16, SHELL, 0, true);
  m.ball(0, B.ball, 0, 0.62, GOLD, 20); glory(m, 0, B.star, 0, B.starR, B.ball, B.tip);
}
