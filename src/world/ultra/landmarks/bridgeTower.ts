// Staroměstská mostecká věž podrobně. Půdorys, výšky ochozu, věžiček, schodiště a hřebene jsou z 3D dat IPR Praha
// (CC BY 4.0), členění průčelí podle fotografií. Znaky jsou záměrně prázdné štíty, sochy obecné.
// Rámec: x podél mostu k městu, z k jihu, y od dlažby náměstí.
import * as THREE from 'three';
import { ogee } from '../../powderPlan';
import { COPPER, GLASS, GOLD, IRON, SLATE, bracket, gargoyle, slab } from './gothic';
import { KIND, at, foil, gothicArch, ngon, offset, rect, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf, lettering, volute } from './ornament';
import { V, block, bud, scaled, tr } from './palace';
import { console8, crockets, vane } from './powder';
import { place, type Statues } from './statues';

const WALL: Stone = { color: '#786b5d', kind: KIND.medley, soot: 0.36 }, TRIM: Stone = { color: '#574d43', soot: 0.48 }, DARK: Stone = { color: '#433b34', soot: 0.5 }, UPPER: Stone = { color: '#80705c', kind: KIND.medley, soot: 0.3 };
const FIGURE: Stone = { color: '#cdbf9f', soot: 0.06 }, FIELD: Stone = { color: '#8c6350', soot: 0.16 }, ROOF: Stone = { ...SLATE, color: '#3d4247' }, HOLE: Stone = { color: '#131211', kind: KIND.paint }, SLAB: Stone = { color: '#3a3632', soot: 0.3 };
const RIB: Stone = { color: '#6f4436', kind: KIND.paint, rough: 0.9 }, PLASTER: Stone = { color: '#94836b', kind: KIND.paint, rough: 0.95 }, PATINA: Stone = { ...COPPER, color: '#6f9c86' }, LETTER: Stone = { color: '#d3a452', kind: KIND.gold, metal: 1, rough: 0.35 };

/** polovina hmoty, průjezd (šířka, patka, vrchol) a výšky: římsy, okna, ochoz, atika, hřeben */
const BX = 5.5, BZ = 5.59, GATE = { a: 3.49, hs: 4.2, apex: 10.2 }, Y = { low: 12.8, mid: 21.8, rail: 23.2, win: 25.15, spring: 25.2, tip: 26.8, trefoil: 29.1, cornice: 30.7, walk: 31.6, top: 33.4, cone: 38.4, ridge: 46.2 };
const TX = 5.1, TZ = 5.4, STAIR = { x: 0.03, z: 7.0, w: 3, d: 2.9, top: 33.8, cone: 41.9 };
const FRAMES = [{ yaw: Math.PI / 2, d: BX, w: 2 * BZ }, { yaw: -Math.PI / 2, d: BX, w: 2 * BZ }, { yaw: 0, d: BZ, w: 2 * BX }, { yaw: Math.PI, d: BZ, w: 2 * BX }];

/** lomený oblouk průjezdu rozšířený o `grow`, od pravé paty k levé */
function gate(grow = 0, seg = 14): P2[] {
  const { a, hs, apex } = GATE, k = apex - hs, c = (k * k - a * a) / (2 * a), R = a + c + grow, top = Math.acos(c / R), out: P2[] = [];
  for (let i = 0; i <= seg; i++) { const f = top * i / seg; out.push([R * Math.cos(f) - c, hs + R * Math.sin(f)]); }
  return [...out, ...out.slice(0, seg).reverse().map(([x, y]) => [-x, y] as P2)];
}
const closed = (arc: P2[], y0: number): P2[] => [[arc[arc.length - 1][0], y0], [arc[0][0], y0], ...arc];
const legs = (arc: P2[], y0: number): P2[] => [[arc[0][0], y0], ...arc, [arc[arc.length - 1][0], y0]];
/** oblouk kružnice mezi dvěma úhly (0 = vpravo) */
const bow = (x: number, y: number, r: number, a0: number, a1: number, n: number): P2[] => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [x + r * Math.cos(a), y + r * Math.sin(a)] as P2; });

const MOULD: Profile = [[-0.06, 0], [-0.06, 0.1], [0.04, 0.18], [0.12, 0.12], [0.17, 0]], HOOD: Profile = [[0, 0], [0, 0.16], [0.08, 0.26], [0.18, 0.22], [0.24, 0.06], [0.25, 0]];
const STRING: Profile = [[0, -0.34], [0.07, -0.28], [0.1, -0.16], [0.22, -0.04], [0.24, 0.04], [0.2, 0.1], [0, 0.32]];
const FINE: Profile = [[-0.02, 0], [-0.02, 0.09], [0.05, 0.1], [0.08, 0]];

/** trojlistý oblouk mezi pruty, od pravé paty k levé */
const trefoil = (w: number, y: number): P2[] => [...bow(w * 0.27, y + w * 0.1, w * 0.23, -0.7, 1.75, 6), ...bow(0, y + w * 0.44, w * 0.27, -0.45, Math.PI + 0.45, 9), ...bow(-w * 0.27, y + w * 0.1, w * 0.23, Math.PI - 1.75, Math.PI + 0.7, 6)];

/** prázdný gotický štít s vystouplým lemem */
function blank(m: Mason, f: THREE.Matrix4, w: number, s: Stone): void {
  const h = w * 1.18, o: P2[] = [[-w / 2, h * 0.5], [-w / 2, 0], [-w * 0.36, -h * 0.28], [0, -h * 0.5], [w * 0.36, -h * 0.28], [w / 2, 0], [w / 2, h * 0.5]].reverse() as P2[];
  m.panel(f, o, 0.08, s); m.reveal(f, o, 0.08, 0, s); m.fine(() => m.trim(f, o, [[0, 0.02], [0, 0.11], [-0.05, 0.11], [-0.07, 0.08]], s, true));
}
function saint(m: Mason, st: Statues, id: string, f: THREE.Matrix4, size: number): void {
  if (!st.has(id)) return;
  const g = scaled(f, size); m.fine(() => place(m, st, id, g, FIGURE)); m.far(() => place(m, st, `${id}~`, g, FIGURE));
}
/** kytka na vrcholu v rovině stěny */
const top = (m: Mason, f: THREE.Matrix4, x: number, y: number, z: number, size: number, s: Stone = DARK): void => { const p = V(x, y, z).applyMatrix4(f); m.fine(() => m.finial(p.x, p.y, p.z, size, s)); };
/** zlacená koruna: obruč a hroty */
function crown(m: Mason, f: THREE.Matrix4, y: number, r: number, z = 0): void {
  m.fine(() => { for (let i = 0; i < 10; i++) { const p = (k: number, h: number) => V(Math.sin(k * Math.PI / 5) * r, y + h, z + Math.cos(k * Math.PI / 5) * r).applyMatrix4(f); m.rod(p(i, 0), p(i + 1, 0), 0.028, GOLD, 5); m.rod(p(i, 0), p(i, i % 2 ? 0.12 : 0.2), 0.03, GOLD, 5, 0.008); } });
}

/** horní patro: zábradlí se čtyřlisty, osm polí s nosatými oblouky, kytkami a pruty až k trojlistům pod římsou */
function gallery(m: Mason, f: THREE.Matrix4, w: number, windows: number[]): P2[][] {
  const n = 8, W = w - 2.1, c = W / n, holes: P2[][] = [], X = (i: number) => (i - (n - 1) / 2) * c;
  const niche = (i: number): P2[] => shift(gothicArch(c - 0.2, Y.spring - Y.rail, 0.95, 5), X(i), Y.rail);
  for (let i = 0; i < n; i++) {
    const o = niche(i), g = tr(f, X(i), 0), glass = windows.includes(i), hole = shift(slab(c * 0.6, 0, Y.win - Y.rail - 0.05), X(i), Y.rail + 0.03);
    holes.push(o); m.reveal(f, o, 0, -0.26, TRIM);
    m.wall(f, o, glass ? [hole] : [], glass ? TRIM : UPPER, -0.26);
    if (glass) { m.reveal(f, hole, -0.26, -0.5, TRIM); m.panel(f, hole, -0.48, GLASS); m.fine(() => { for (let k = 1; k < 5; k++) m.rod(V(-c * 0.3, Y.rail + k * 0.39, -0.42).applyMatrix4(g), V(c * 0.3, Y.rail + k * 0.39, -0.42).applyMatrix4(g), 0.012, IRON, 4); }); }
    const arc = ogee(c - 0.14, Y.spring - 0.05, Y.tip, 6);
    m.trim(g, arc, [[-0.06, 0], [-0.06, 0.1], [0, 0.22], [0.08, 0.2], [0.1, 0]], TRIM);
    // nosy oblouku a trojlist nahoře v poli
    m.fine(() => {
      const head = gothicArch(c - 0.2, Y.spring - Y.rail, 0.95, 6).slice(2).map(([a, b]) => [a, b + Y.rail] as P2);
      m.plate(g, head, [foil(0, Y.spring + 0.29, 0.31, 3, 6)], -0.2, -0.06, TRIM);
      m.trim(g, trefoil(c - 0.17, Y.trefoil), FINE, TRIM);
    });
    crockets(m, g, arc.slice(2, -2), 0.26, 0.2, 0.04, 0.16, DARK);
    block(m, g, -0.06, 0.06, Y.tip - 0.05, Y.tip + 0.62, 0, 0.2, DARK); top(m, g, 0, Y.tip + 0.62, 0.14, 0.34);
    // zábradlí pod okny
    const q = foil(X(i), (Y.mid + 0.32 + Y.rail) / 2, 0.47, 4, 5), pl = shift(slab(c + 0.001, Y.mid + 0.3, Y.rail), X(i), 0);
    m.plate(f, pl, [q], 0.04, 0.24, TRIM); m.panel(f, q, 0.03, UPPER);
  }
  // pruty mezi poli
  for (let i = 0; i <= n; i++) { const x = (i - n / 2) * c; block(m, f, x - 0.085, x + 0.085, Y.mid + 0.3, Y.cornice - 0.3, 0, 0.3, TRIM); m.rod(V(x, Y.mid + 0.3, 0.3).applyMatrix4(f), V(x, Y.cornice - 0.3, 0.3).applyMatrix4(f), 0.055, TRIM, 6); }
  block(m, f, -W / 2 - 0.05, W / 2 + 0.05, Y.rail - 0.02, Y.rail + 0.1, 0, 0.36, TRIM);
  return holes;
}

/** portál: odstupněné ostění, klenáky a nadpražní profil */
function portal(m: Mason, f: THREE.Matrix4, rich: boolean): void {
  const y0 = -m.under + 0.02, out = gate(0.62), mid = gate(0.3), inn = gate(0);
  m.reveal(f, closed(out, y0), 0, -0.26, TRIM); m.wall(f, closed(out, y0), [closed(mid, y0)], TRIM, -0.26);
  m.reveal(f, closed(mid, y0), -0.26, -0.55, TRIM); m.wall(f, closed(mid, y0), [closed(inn, y0)], TRIM, -0.55); m.reveal(f, closed(inn, y0), -0.55, -1, TRIM);
  m.trim(f, legs(out, 0), HOOD, TRIM);
  m.fine(() => {
    for (const [g, z] of [[0.46, -0.2], [0.16, -0.46]]) m.trim(tr(f, 0, 0, z), legs(gate(g), 0), [[-0.08, 0], [-0.06, 0.09], [0.06, 0.09], [0.08, 0]], TRIM);
    // spáry klenáků
    const a = gate(0.32, 11), b = gate(0.6, 11); a.forEach((p, i) => { if (i && i < a.length - 1) { const u = V(p[0], p[1], -0.255).applyMatrix4(f), v = V(b[i][0], b[i][1], -0.255).applyMatrix4(f); m.rod(u, v, 0.012, HOLE, 4); } });
  });
  if (!rich) return;
  // k městu oslí hřbet s kraby a kytkou pod konzolou římsy
  const peak: P2[] = [[2.2, 9.5], [1.5, 10.35], [0.75, 11.05], [0.25, 11.6], [0, 12.1], [-0.25, 11.6], [-0.75, 11.05], [-1.5, 10.35], [-2.2, 9.5]];
  m.trim(f, peak, MOULD, TRIM); crockets(m, f, out.slice(3, 9), 0.55, 0.3, 0.17, 0.14, DARK); crockets(m, f, out.slice(-9, -3), 0.55, 0.3, 0.17, 0.14, DARK); crockets(m, f, peak.slice(2, -2), 0.36, 0.28, 0.1, 0.12, DARK);
  block(m, f, -0.1, 0.1, 11.9, Y.low - 0.2, 0, 0.24, TRIM); top(m, f, 0, 12.0, 0.2, 0.36);
}

/** městské průčelí: řada štítů, most se svatým Vítem, trůnící panovníci, oblouk s kraby a socha lva */
function east(m: Mason, st: Statues, f: THREE.Matrix4): P2[][] {
  for (const x of [0.95, 1.86, 2.78, 3.7, 4.62]) for (const e of [-1, 1]) blank(m, tr(f, e * x, 11.42), 0.68, FIELD);
  const holes: P2[][] = [];
  // most o dvou obloucích pod prostřední sochou
  for (const e of [-1, 1]) {
    const arch = shift(roundArchLow(0.78), e * 0.58, Y.low + 0.32);
    m.plate(f, shift(slab(1.16, Y.low + 0.32, 14.1), e * 0.58, 0), [arch], 0, 0.42, TRIM); m.fine(() => m.trim(tr(f, 0, 0, 0.42), arch, FINE, TRIM, true));
  }
  block(m, f, -1.35, 1.35, 14.05, 14.22, 0, 0.5, TRIM);
  for (const x of [-1.2, 0, 1.2]) { block(m, f, x - 0.16, x + 0.16, Y.low + 0.3, 14.05, 0, 0.66, TRIM); const p = V(x, 0, 0.3).applyMatrix4(f); m.loft(p.x, p.z, [[0.05, Y.low - 0.75], [0.2, Y.low - 0.5], [0.3, Y.low - 0.2], [0.34, Y.low + 0.02]], 8, DARK); m.fine(() => { for (let i = -2; i <= 2; i++) bud(m, tr(f, x, Y.low - 0.6, 0.3).multiply(at(0, 0, 0, i * 0.7)).multiply(at(0, 0, 0.2)), 0.26, 0.44, 0.16, DARK); }); }
  console8(m, tr(f, 0, 0), 14.62, 0.5, 0.42, 0.32); saint(m, st, 'kniha', tr(f, 0, 14.62, 0.34), 1.3);
  for (const e of [-1, 1]) {
    // trůn na konzole, koruna a nosatý baldachýn
    console8(m, tr(f, e * 1.98, 0), 13.68, 0.56, 0.62, 0.34); block(m, f, e * 1.98 - 0.5, e * 1.98 + 0.5, 13.68, 14.5, 0, 0.4, FIGURE);
    saint(m, st, 'kral', tr(f, e * 1.98, 13.68, 0.36), 1.6); crown(m, tr(f, e * 1.98, 0, 0.36), 15.86, 0.2, 0.05);
    canopy(m, tr(f, e * 1.98, 0), 16.35, 1.3);
    // štít s přilbou beze znaku
    blank(m, tr(f, e * 0.98, 14.72, 0.05), 0.78, FIELD); const h = V(e * 0.98, 15.42, 0.2).applyMatrix4(f); m.loft(h.x, h.z, [[0.24, 15.16], [0.22, 15.42], [0.16, 15.66], [0.02, 15.74]], 8, FIGURE); crown(m, tr(f, e * 0.98, 0, 0.2), 15.68, 0.17);
    m.fine(() => { for (const d of [-1, 1]) m.rod(V(e * 0.98 + d * 0.08, 15.75, 0.2).applyMatrix4(f), V(e * 0.98 + d * 0.2, 16.7, 0.2).applyMatrix4(f), 0.07, FIGURE, 6, 0.015); });
    // čtvercové okénko, boční oblouk a fiála nesoucí velký oblouk
    const win = shift(slab(0.44, 14.45, 15.3), e * 3.35, 0); holes.push(win); m.reveal(f, win, 0, -0.35, TRIM); m.panel(f, win, -0.33, GLASS);
    const side = bow(e * 2.65, 12.9, 3.3, e > 0 ? 0.92 : Math.PI / 2, e > 0 ? Math.PI / 2 : Math.PI - 0.92, 8); m.trim(f, side, MOULD, TRIM);
    const p = V(e * 2.72, 0, 0.16).applyMatrix4(f); m.pinnacle(p.x, p.z, Y.low + 0.3, 0.3, 8.4, TRIM, 0.72, Math.PI / 2, 6);
    // rovný štít s kraby od nároží k vrcholu
    const slope: P2[] = e > 0 ? [[4.75, 15.4], [2.72, 18.05], [0.42, 20.3], [0, 21.1]] : [[0, 21.1], [-0.42, 20.3], [-2.72, 18.05], [-4.75, 15.4]];
    m.trim(f, slope, MOULD, TRIM); crockets(m, f, slope, 0.62, 0.36, 0.1, 0.12, DARK);
    // věnec s ledňáčkem
    m.fine(() => { m.trim(tr(f, e * 4.15, 17.7), foil(0, 0, 0.3, 12, 2), [[-0.05, 0], [-0.03, 0.08], [0.03, 0.08], [0.05, 0]], DARK, true); const q = V(e * 4.15, 17.72, 0.06).applyMatrix4(f); m.ball(q.x, q.y, q.z, 0.11, DARK, 8, 0.8); for (const d of [-1, 1]) leaf(m, tr(f, e * 4.15 + d * 0.16, 17.12, 0.03), 0.16, 0.3, 0.05, DARK); });
    // svatí patroni nahoře mezi okny
    console8(m, tr(f, e * 0.57, 0), 23.42, 0.46, 0.9, 0.42); saint(m, st, e < 0 ? 'biskup' : 'josef', tr(f, e * 0.57, 23.42, 0.42), 1.3);
  }
  crown(m, tr(f, 0.57, 0, 0.42), 25.62, 0.19, 0.04);
  canopy(m, tr(f, 0, 0), 17.7, 1.25);
  const big = bow(0, 16.65, 2.62, 0, Math.PI, 18); m.trim(f, legs(big, 16.1), MOULD, TRIM);
  blank(m, tr(f, 0, 19.95, 0.02), 0.72, FIELD);
  block(m, f, -0.12, 0.12, 20.9, Y.mid - 0.1, 0, 0.26, TRIM); { const p = V(0, 0, 0.24).applyMatrix4(f); m.loft(p.x, p.z, [[0.14, 21.3], [0.36, 21.75], [0.4, 21.95], [0.4, 22.12]], 8, TRIM); m.prism(ngon(p.x, p.z, 0.4, 8), 22.1, 22.12, TRIM); }
  lion(m, tr(f, 0, 22.12, 0.42));
  return holes;
}
const roundArchLow = (w: number): P2[] => [[-w / 2, 0], [w / 2, 0], [w / 2, 0.52], [w * 0.3, 0.7], [0, 0.78], [-w * 0.3, 0.7], [-w / 2, 0.52]];

/** nosatý baldachýn: oslí hřbet před lícem s kružbou, kraby a štítky na patkách */
function canopy(m: Mason, f: THREE.Matrix4, y: number, w: number): void {
  const g = tr(f, 0, 0, 0.42), arc = ogee(w, y, y + 1.02, 7);
  m.trim(g, arc, [[-0.08, -0.12], [-0.08, 0.02], [0.02, 0.08], [0.1, 0.02], [0.1, -0.12]], TRIM);
  m.fine(() => { m.plate(g, [...arc, [-w / 2, y]] as P2[], [foil(0, y + 0.42, w * 0.2, 4, 5), foil(-w * 0.27, y + 0.18, w * 0.11, 3, 4), foil(w * 0.27, y + 0.18, w * 0.11, 3, 4)], -0.1, 0, TRIM, true); });
  crockets(m, g, arc.slice(1, -1), 0.3, 0.2, 0.04, 0.02, DARK); block(m, g, -0.05, 0.05, y + 0.95, y + 1.3, -0.08, 0.04, TRIM); top(m, g, 0, y + 1.28, 0, 0.3);
  // střecha výklenku ke stěně
  for (let i = 0; i + 1 < arc.length; i++) { const [a, b] = [arc[i], arc[i + 1]]; m.quad(V(a[0], a[1], 0).applyMatrix4(g), V(a[0], a[1], -0.42).applyMatrix4(g), V(b[0], b[1], -0.42).applyMatrix4(g), V(b[0], b[1], 0).applyMatrix4(g), TRIM); }
  for (const e of [-1, 1]) blank(m, tr(g, e * w / 2, y - 0.12, -0.02), 0.26, FIELD);
}

/** kráčející lev: tělo, hříva, nohy a ocas */
function lion(m: Mason, f: THREE.Matrix4): void {
  const L: Stone = { color: '#a3987f', soot: 0.24 }, p = (x: number, y: number, z = 0) => V(x, y, z).applyMatrix4(f), seg = (a: THREE.Vector3, b: THREE.Vector3, r: number, q = r) => m.rod(a, b, r, L, 9, q), ball = (v: THREE.Vector3, r: number, sy = 1) => m.ball(v.x, v.y, v.z, r, L, 12, sy);
  seg(p(-0.3, 0.44), p(0.42, 0.4), 0.21, 0.17); ball(p(-0.3, 0.44), 0.22); ball(p(0.42, 0.38), 0.2, 1.1);
  ball(p(-0.52, 0.58, 0.05), 0.27); ball(p(-0.62, 0.56, 0.2), 0.16); ball(p(-0.66, 0.5, 0.32), 0.09, 0.8);
  m.fine(() => {
    for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2, q = p(-0.55 + Math.cos(a) * 0.22, 0.58 + Math.sin(a) * 0.24, 0.12); ball(q, 0.085, 1.3); }
    for (const [x, z, k] of [[-0.42, 0.12, -0.08], [-0.24, -0.1, 0.06], [0.36, 0.12, 0.08], [0.52, -0.1, 0.02]]) { seg(p(x, 0.36, z), p(x + k, 0.06, z), 0.09, 0.055); ball(p(x + k - 0.05, 0.05, z), 0.075, 0.6); }
    seg(p(0.58, 0.42), p(0.72, 0.2), 0.035); seg(p(0.72, 0.2), p(0.56, 0.08, 0.14), 0.035); ball(p(0.54, 0.08, 0.16), 0.06);
  });
}

/** mostní průčelí: pamětní deska z roku 1648 v kamenném rámu, bohatý reliéf bez znaků, drobné štítky */
function west(m: Mason, f: THREE.Matrix4): void {
  for (const e of [-1, 1]) { block(m, f, e * 1.28 - 0.36, e * 1.28 + 0.36, 13.5, 20.85, 0, 0.12, DARK); block(m, f, e * 1.28 - 0.42, e * 1.28 + 0.42, 20.7, 21.05, 0, 0.22, TRIM); block(m, f, e * 1.28 - 0.4, e * 1.28 + 0.4, 13.3, 13.55, 0, 0.18, TRIM); }
  block(m, f, -0.95, 0.95, 13.6, 17.35, 0, 0.16, SLAB);
  const g = tr(f, 0, 0, 0.16), frame = slab(1.52, 13.95, 17.1);
  m.trim(g, frame, [[-0.05, 0], [-0.03, 0.07], [0.05, 0.09], [0.12, 0.05], [0.14, 0]], DARK, true);
  const text = ['SISTE HIC PAVLISPER VIATOR', 'SED LIBENS AC VOLENS', 'VBI MVLTA POPVLATVS TANDEM VEL INVITVS', 'SISTERE DEBVIT', 'GOTHORVM ET VANDALORVM FVROR', 'ET LEGE SCVLPTVM IN MARMORE', 'QVOD AD PERPETVAM BOEMORVM OMNIVM', 'SED IN PRIMIS VETERO PRAGENSIVM', 'MEMORIAM', 'ANNO DOMINI MDCXLVIII'];
  const last = ['HAEC TVRRIS GOTHICI FVIT VLTIMA', 'META FVRORIS', 'SED FIDEI NON EST HAEC VLTIMA', 'META BOEMAE', 'PAX AVREA'];
  m.fine(() => {
    [...text, ...last].forEach((t, i) => { const h = Math.min(0.125, 1.42 / (t.length * 0.86)); lettering(m, tr(g, 0, 16.86 - i * 0.196), t, h, LETTER, 0.13); });
    // zavíjený rám po stranách
    for (const e of [-1, 1]) for (const y of [14.35, 15.5, 16.65]) { volute(m, tr(g, e * 0.95, y, 0), 0.2, 0.1, DARK, 1.5, e); leaf(m, tr(g, e * 0.96, y + 0.24, 0.04), 0.2, 0.5, 0.1, DARK); }
  });
  // reliéf nad deskou: prázdná kartuše, závitnice, listy a peří
  const c = tr(f, 0, 18.55, 0.12); block(m, f, -0.95, 0.95, 17.35, 20.8, 0, 0.1, DARK);
  blank(m, tr(c, 0, -0.05, 0.1), 0.98, SLAB); m.panel(c, slab(1.2, -0.75, 0.75), 0.06, DARK);
  m.fine(() => {
    for (const e of [-1, 1]) {
      volute(m, tr(c, e * 0.36, -0.88, 0.02), 0.24, 0.16, DARK, 1.8, e); volute(m, tr(c, e * 0.74, 0.5, 0.02), 0.22, 0.14, DARK, 1.6, -e);
      for (let i = 0; i < 7; i++) leaf(m, tr(c, e * (0.66 + 0.1 * Math.sin(i * 2.1)), -0.8 + i * 0.2, 0.04).multiply(new THREE.Matrix4().makeRotationZ(-e * (0.9 - i * 0.12))), 0.34, 0.52, 0.2, DARK);
      for (let i = 0; i < 6; i++) { const a = e * (0.12 + i * 0.13); m.rod(V(e * 0.4, 1.02, 0.1).applyMatrix4(c), V(e * 0.4 + Math.sin(a) * 1.0, 1.02 + Math.cos(a) * 1.0, 0.1).applyMatrix4(c), 0.022, DARK, 5); leaf(m, tr(c, e * 0.4 + Math.sin(a) * 0.75, 1.02 + Math.cos(a) * 0.75, 0.08).multiply(new THREE.Matrix4().makeRotationZ(-a)), 0.16, 0.36, 0.06, DARK); }
    }
    for (const x of [-0.42, 0, 0.42]) { const p = V(x, 0.9, 0.12).applyMatrix4(c); m.ball(p.x, p.y, p.z, 0.17, DARK, 12, 1.1); }
    for (let i = -2; i <= 2; i++) leaf(m, tr(c, i * 0.1, 1.05, 0.14).multiply(new THREE.Matrix4().makeRotationZ(-i * 0.35)), 0.26, 0.75, 0.16, DARK);
  });
  blank(m, tr(f, 4.45, 11.5), 0.7, TRIM);
  m.fine(() => m.trim(tr(f, -4.3, 11.0), foil(0, 0, 0.32, 10, 2), [[-0.06, 0], [-0.03, 0.09], [0.04, 0.09], [0.07, 0]], DARK, true));
}

/** nárožní věžička: osmiboký přípor, konzola, volné sloupky, tělo atiky s okénky, břidlicový jehlan a korouhvička */
function turret(m: Mason, sx: number, sz: number): void {
  const x = sx * TX, z = sz * TZ, r = 0.93;
  m.prism(ngon(x + sx * 0.12, z + sz * 0.02, 0.44, 8), Y.mid + 0.2, 26.4, TRIM, false);
  bracket(m, x, z, 25.9, 27.0, 0.86, 8, DARK, 3); m.prism(ngon(x, z, 0.9, 8), 27.0, 27.16, TRIM); m.fine(() => { for (let i = 0; i < 8; i++) bud(m, at(x, 0, z, i * Math.PI / 4).multiply(at(0, 26.35, 0.62)), 0.42, 0.6, 0.2, DARK); });
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8, px = x + Math.sin(a) * 0.76, pz = z + Math.cos(a) * 0.76; if (Math.abs(px) > BX || Math.abs(pz) > BZ) { m.rod(V(px, 27.1, pz), V(px, 29.9, pz), 0.085, TRIM, 7); m.fine(() => m.loft(px, pz, [[0.085, 29.55], [0.15, 29.75], [0.15, 29.9]], 7, TRIM)); } }
  bracket(m, x, z, 29.8, Y.cornice, r + 0.06, 8, TRIM, 2);
  const ap = r * Math.cos(Math.PI / 8), w = 2 * r * Math.sin(Math.PI / 8);
  m.prism(ngon(x, z, r * 0.8, 8), Y.cornice, Y.top, HOLE, false);
  for (let i = 0; i < 8; i++) m.plate(at(x, 0, z, i * Math.PI / 4).multiply(at(0, 0, ap)), slab(w, Y.cornice - 0.02, Y.top), [shift(gothicArch(w * 0.56, 0.62, 0.95, 4), 0, 32.1)], -0.14, 0, WALL);
  for (const y of [Y.cornice, 31.95]) m.course(ngon(x, z, r, 8), [[0, -0.14], [0.1, -0.05], [0.13, 0.05], [0, 0.14]], y, TRIM);
  m.course(ngon(x, z, r, 8), [[0, -0.05], [0.12, 0], [0.12, 0.07], [0, 0.1]], Y.top, PATINA);
  gargoyle(m, at(x + sx * 0.52, Y.cornice + 0.15, z + sz * 0.52, Math.atan2(sx, sz)), 0.8, DARK);
  m.loft(x, z, [[r * 1.1, Y.top + 0.04], [r * 0.82, Y.top + 0.55], [0.12, Y.cone]], 8, ROOF); m.loft(x, z, [[0.17, Y.cone - 0.12], [0.14, Y.cone + 0.1], [0.05, Y.cone + 1.4]], 8, PATINA);
  m.ball(x, Y.cone + 1.62, z, 0.21, GOLD, 14); vane(m, x, z, Y.cone + 1.8, Y.cone + 2.9, 0.62, true);
}

/** atika: plný pás, čtyři prolomené průhledy s nosy na každé straně, měděné oplechování */
function parapet(m: Mason, f: THREE.Matrix4, w: number): void {
  const o = tr(f, 0, 0, 0.26), W = w - 1.3, holes: P2[][] = [], xs = [-3.45, -1.15, 1.15, 3.45].map((x) => x * W / 9.9);
  for (const x of xs) holes.push(shift(slab(1.14, 32.05, 33.05), x, 0));
  m.plate(o, slab(W, Y.cornice, Y.top), holes, -0.34, 0, WALL, true);
  m.fine(() => { for (const x of xs) { m.trim(o, holes[xs.indexOf(x)], [[0, -0.02], [0, 0.05], [0.07, 0.05], [0.09, 0]], TRIM, true); for (const e of [-1, 1]) m.trim(tr(o, x, 0, -0.2), bow(e * 0.28, 33.05, 0.27, Math.PI, Math.PI * 2, 6), [[-0.05, 0], [-0.05, 0.1], [0.03, 0.1], [0.03, 0]], TRIM); } });
  for (const x of [-2.3, 0, 2.3]) block(m, o, x * W / 9.9 - 0.3, x * W / 9.9 + 0.3, 32.0, Y.top - 0.05, 0, 0.05, TRIM);
}

function roof(m: Mason): void {
  const E: P2[] = [[3.84, 2.07], [2.04, 3.95], [-1.8, 3.95], [-3.84, 2.02], [-3.83, -2.11], [-1.82, -4.1], [1.75, -4.08], [3.74, -2.07]], P = E.map(([x, z]) => V(x, 32.0, z)), a = V(-0.24, Y.ridge, 1.86), b = V(-0.24, Y.ridge, -1.93);
  // osmiúhelník obíhá od +x přes +z; dvě široké plochy ke hřebeni, tři trojúhelníky na každém konci
  m.quad(P[7], b, a, P[0], ROOF); m.quad(P[3], a, b, P[4], ROOF);
  for (const [i, j, t] of [[0, 1, a], [1, 2, a], [2, 3, a], [4, 5, b], [5, 6, b], [6, 7, b]] as const) m.tri(P[i], t, P[j], ROOF);
  P.forEach((p, i) => m.rod(p, i < 4 ? a : b, 0.055, PATINA, 6)); m.rod(a, b, 0.09, PATINA, 8);
  for (const [q, e] of [[a, 1], [b, -1]] as const) {
    m.loft(q.x, q.z, [[0.24, Y.ridge - 0.2], [0.15, Y.ridge + 0.25], [0.09, Y.ridge + 1.7], [0.14, Y.ridge + 1.78], [0.06, Y.ridge + 1.95]], 8, PATINA); m.rod(V(q.x, Y.ridge + 1.8, q.z), V(q.x, Y.ridge + 4, q.z), 0.05, GOLD, 8, 0.03); m.ball(q.x, Y.ridge + 2.65, q.z, 0.36, GOLD, 20);
    // zlacená růžice s ohnutými paprsky
    const f = at(q.x, Y.ridge + 4.1, q.z, Math.PI / 2 + e * 0.25);
    for (const r of [0, Math.PI]) { const g = f.clone().multiply(at(0, 0, 0, r)); m.panel(g, foil(0, 0, 0.42, 12, 2), 0.03, GOLD); m.fine(() => m.trim(g, foil(0, 0, 0.2, 8, 3), [[-0.03, 0.03], [0, 0.08], [0.03, 0.03]], GOLD, true)); }
  }
  // měděné větráky
  for (const e of [-1, 1]) { const y = 41, x = e * (3.84 * (1 - (y - 32) / (Y.ridge - 32)) - (e < 0 ? -0.24 : 0.24) * (y - 32) / (Y.ridge - 32)); m.box(x + e * 0.12, 0, 0.7, 0.72, y - 0.25, y + 0.25, PATINA); }
  // hřbítky od věžiček ke střeše
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const x0 = sx * TX, z0 = sz * TZ, x1 = sx * 2.7, z1 = sz * 2.9, l = Math.hypot(x1 - x0, z1 - z0), nx = -(z1 - z0) / l * 0.75, nz = (x1 - x0) / l * 0.75, q = (x: number, y: number, z: number) => V(x, y, z); m.quad(q(x0 + nx, 33.4, z0 + nz), q(x1 + nx, 33.4, z1 + nz), q(x1, 34.5, z1), q(x0, 34.5, z0), ROOF); m.quad(q(x0, 34.5, z0), q(x1, 34.5, z1), q(x1 - nx, 33.4, z1 - nz), q(x0 - nx, 33.4, z0 - nz), ROOF); m.rod(q(x0, 34.5, z0), q(x1, 34.5, z1), 0.05, PATINA, 6); }
}

/** průjezd: kvádrové stěny, malovaná lomená klenba s červenými žebry */
function passage(m: Mason): void {
  const f = at(BX, 0, 0, Math.PI / 2), L = 2 * BX, arc = gate(0, 14), y0 = -m.under + 0.02, walls = arc.filter((p) => p[1] < 6.2), lift = arc.filter((p) => p[1] >= 6.0), z0 = -1, z1 = -L + 1;
  const strip = (p: P2[], s: Stone) => { for (let i = 0; i + 1 < p.length; i++) { const [a, b] = [p[i], p[i + 1]]; m.quad(V(a[0], a[1], z0).applyMatrix4(f), V(b[0], b[1], z0).applyMatrix4(f), V(b[0], b[1], z1).applyMatrix4(f), V(a[0], a[1], z1).applyMatrix4(f), s, null, [0.75, 0.75, 0.75, 0.75]); } };
  const right = walls.filter((p) => p[0] > 0), left = walls.filter((p) => p[0] < 0);
  strip([[GATE.a, y0], ...right, lift[0]], WALL); strip([lift[lift.length - 1], ...left, [-GATE.a, y0]], WALL); strip(lift, PLASTER);
  const n = 2, bay = (z0 - z1) / n, k = arc.length - 1, half = k / 2, q = (i: number, z: number, d = 0.05) => V(arc[i][0] * (1 - d * 0.25), arc[i][1] - d, z).applyMatrix4(f), foot = arc.findIndex((p) => p[1] > 5);
  for (let i = 0; i <= n; i++) for (const e of [0, 1]) for (let j = foot; j < half; j++) m.rod(q(e ? k - j : j, z0 - i * bay), q(e ? k - j - 1 : j + 1, z0 - i * bay), 0.13, RIB, 6);
  // síťová klenba: žebra z každé patky do poloviny obou sousedních polí
  for (let i = 0; i <= n; i++) for (const e of [0, 1]) for (const d of [-1, 1]) if (i + d >= 0 && i + d <= n) for (let j = foot; j < half; j++) { const t = (u: number) => z0 - (i + d * (u - foot) / (half - foot) * 0.5) * bay; m.rod(q(e ? k - j : j, t(j)), q(e ? k - j - 1 : j + 1, t(j + 1)), 0.11, RIB, 6); }
  m.rod(q(half, z0), q(half, z1), 0.1, RIB, 6);
  for (let i = 0; i <= n; i++) for (const e of [0, 1]) { const u = q(e ? k - foot : foot, z0 - i * bay); m.rod(V(e ? -GATE.a + 0.02 : GATE.a - 0.02, 4.1, z0 - i * bay).applyMatrix4(f), u, 0.02, RIB, 6, 0.2); }
  m.fine(() => {
    for (let i = 0; i < n; i++) { const p = q(half, z0 - (i + 0.5) * bay, 0.12); m.ball(p.x, p.y, p.z, 0.3, RIB, 12, 0.6); }
  });
}

function stairs(m: Mason): void {
  const { x, z, w, d } = STAIR, p = rect(x, z, w, d), wing = [{ yaw: -Math.PI / 2, o: w / 2 }, { yaw: 0, o: d / 2 }, { yaw: Math.PI / 2, o: w / 2 }];
  m.prism(p, -m.under, 30.7, WALL, false);
  for (const y of [Y.low, 21.8]) m.course(p, [[0, -0.16], [0.08, -0.08], [0.1, 0.04], [0, 0.16]], y, TRIM);
  m.course(p, [[0, -0.2], [0.1, -0.08], [0.16, 0.02], [0, 0.12]], 30.7, TRIM);
  // horní díl obložený břidlicí a jehlanová střecha
  m.prism(offset(p, -0.08).map(([a, b]) => [a, b] as P2), 30.7, STAIR.top, ROOF, false);
  const e = [rect(x, z, w + 0.5, d + 0.5), rect(x, z, w * 0.72, d * 0.72)].map((r, i) => r.map(([a, b]) => V(a, i ? STAIR.top + 1.6 : STAIR.top - 0.06, b))), t = V(x, STAIR.cone, z);
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; m.quad(e[0][i], e[1][i], e[1][j], e[0][j], ROOF); m.tri(e[1][i], t, e[1][j], ROOF); m.rod(e[0][i], e[1][i], 0.045, PATINA, 6); m.rod(e[1][i], t, 0.045, PATINA, 6); }
  m.course(rect(x, z, w + 0.44, d + 0.44), [[0, -0.1], [0.05, -0.06], [0.05, 0.02], [0, 0.03]], STAIR.top - 0.06, PATINA);
  m.loft(x, z, [[0.14, STAIR.cone - 0.3], [0.05, STAIR.cone + 1.5]], 8, PATINA); m.ball(x, STAIR.cone + 1.7, z, 0.23, GOLD, 14); vane(m, x, z, STAIR.cone + 1.9, STAIR.cone + 3.1, 0.62, false);
  wing.forEach(({ yaw, o }, k) => { const f = at(x, 0, z, yaw).multiply(at(0, 0, o)), u = k === 0 ? 0.55 : k === 2 ? -0.55 : 0; for (let y = k === 1 ? 5.2 : 3.4; y < 28.5; y += 2.75) { const h = shift(slab(0.34, 0, 1.05), u, y); m.panel(f, h, 0.012, HOLE); m.fine(() => { m.trim(f, h, [[0, 0], [0, 0.05], [0.1, 0.05], [0.13, 0]], TRIM, true); for (const q of [-0.09, 0.09]) m.rod(V(u + q, y, 0.03).applyMatrix4(f), V(u + q, y + 1.05, 0.03).applyMatrix4(f), 0.012, IRON, 4); }); } });
}

export function bridgeTower(m: Mason, st: Statues): void {
  const plan = rect(0, 0, 2 * BX, 2 * BZ);
  FRAMES.forEach(({ yaw, d, w }, i) => {
    const f = at(0, 0, 0, yaw).multiply(at(0, 0, d)), a = w / 2, front = i < 2, y0 = -m.under, holes = gallery(m, f, w, front ? [1, 2, 5, 6] : [2, 5]);
    if (i === 0) holes.push(...east(m, st, f)); if (i === 1) west(m, f);
    if (front) portal(m, f, i === 0);
    else if (i === 3) for (const y of [14.6, 18.4]) { const h = shift(slab(0.5, 0, 1.2), 0, y); holes.push(h); m.reveal(f, h, 0, -0.4, TRIM); m.panel(f, h, -0.38, GLASS); m.trim(f, h, [[0, 0], [0, 0.06], [0.12, 0.06], [0.15, 0]], TRIM, true); }
    const arc = gate(0.62).reverse(), low: P2[] = front ? [[-a, y0], [arc[0][0], y0], ...arc, [arc[arc.length - 1][0], y0], [a, y0], [a, Y.mid], [-a, Y.mid]] : slab(w, y0, Y.mid);
    m.wall(f, low, holes.filter((h) => h[0][1] < Y.mid), WALL); m.wall(f, slab(w, Y.mid, Y.cornice), holes.filter((h) => h[0][1] >= Y.mid), UPPER);
    parapet(m, f, w);
  });
  m.course(plan, STRING, Y.low, TRIM); m.course(plan, STRING, Y.mid, TRIM);
  m.course(plan, [[0, -0.55], [0.1, -0.45], [0.14, -0.28], [0.28, -0.1], [0.36, 0], [0.36, 0.1], [0.26, 0.2]], Y.cornice, TRIM);
  m.course(rect(0, 0, 2 * BX + 0.52, 2 * BZ + 0.52), [[-0.4, 0], [-0.4, 0.07], [0.07, 0.07], [0.08, 0], [0, -0.05]].reverse() as Profile, Y.top, PATINA);
  m.prism(plan, Y.walk - 0.1, Y.walk, { color: '#5a6266', kind: KIND.paint, rough: 0.6 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) turret(m, sx, sz);
  passage(m); stairs(m); roof(m);
}
