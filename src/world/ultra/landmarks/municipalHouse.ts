// Obecní dům podrobně (Antonín Balšánek a Osvald Polívka 1905–1911, mozaika Karel Špillar, sochy Ladislav Šaloun). Půdorys, střechy,
// výšky a osy sdílí s běžným modelem přes world/municipalPlan.ts. Bosované přízemí s výkladci, balkon na párových konzolách
// se zlaceným zábradlím, obloukové sály s maskarony, zelené tašky mezi zlacenými pásy, prohnutý portál s mozaikou a měděná
// kopule. Sochy jsou obecné postavy ze sady `muzeum`, znaky obecné štíty.
import * as THREE from 'three';
import { BAY, CELETNA, PAIRED_FOOT, STREET_ROWS, streetPlan, DOME, GATE, PLAIN_ROWS, PLAN, PORTAL, SIDES, Y, inset, roofs, type Side, type Skin } from '../../municipalPlan';
import { flatFace } from '../../municipalHouse';
import type { XZ } from '../../nationalTheatrePlan';
import { CLEAR as GLASS, GOLD, shield, slab } from './gothic';
import { KIND, LAYER, at, ellipse, jambs, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf, lettering, volute } from './ornament';
import { FRAME, V, block, bud, palace, scaled, tr, wallFrame } from './palace';
import { place, type Statues } from './statues';

const STONE: Stone = { color: '#e2ca8f', layer: LAYER.stucco, soot: 0.08 }, RUSTIC: Stone = { color: '#dbc287', layer: LAYER.stucco, soot: 0.12 }, TRIM: Stone = { color: '#e6d6ac', layer: LAYER.stucco, soot: 0.1 }, STUCCO: Stone = { color: '#c4b087', soot: 0.3 };
const GREEN: Stone = { color: '#4b8474', layer: LAYER.copper, rough: 0.55, metal: 0.15 }, COPPER: Stone = { color: '#78a88f', layer: LAYER.copper, rough: 0.55 }, RIB: Stone = { color: '#97b493', layer: LAYER.copper, rough: 0.5 }, TILE: Stone = { color: '#7fae9a', layer: LAYER.tile, rough: 0.4 }, LEAD: Stone = { color: '#7a8184', layer: LAYER.slate, rough: 0.5 };
const WOOD: Stone = { color: '#5c2a26', layer: LAYER.wood, rough: 0.5 }, METAL: Stone = { color: '#4c463c', kind: KIND.bronze, metal: 0.5, rough: 0.5 }, FIGURE: Stone = { color: '#4a4640', kind: KIND.bronze, metal: 0.45, rough: 0.55, soot: 0.3 }, GRANITE: Stone = { color: '#98968f', kind: KIND.granite }, CURTAIN: Stone = { color: '#b9bcb6', kind: KIND.paint, rough: 0.32 }, PANE: Stone = { color: '#4a545a', kind: KIND.glass, rough: 0.12 }, LAMP: Stone = { color: '#e9e4d2', kind: KIND.glass, rough: 0.15, soot: 1 }, BLUE: Stone = { color: '#3d5a86', kind: KIND.paint, rough: 0.35 };
const SCREEN: Stone = { color: '#8fa79d', kind: KIND.glass, rough: 0.3 }, VIOLET: Stone = { color: '#6b5a8c', kind: KIND.paint, rough: 0.3 }, FRIEZE: Stone = { color: '#28463f', layer: LAYER.copper, rough: 0.6, ao: 0.75 }, SKY = '#b3a286';
const ENTRANCE_GLASS: Stone = { ...GLASS, soot: 0.86 };
const SHOP_PANE: Stone = { ...PANE, soot: ENTRANCE_GLASS.soot };
// Široké podhledy rozptylují světlo, zatímco jednotlivé žárovky zůstávají jasné.
const BALCONY_LINER: Stone = { ...LAMP, shade: 0.83 };
const ARCH_LINER: Stone = { ...LAMP, shade: 0.58 };
const FLOWER: Stone = { color: '#b3322c', kind: KIND.paint, rough: 0.9 }, LEAVES: Stone = { color: '#4c6b38', kind: KIND.paint, rough: 0.9 };
const SKIN: Record<Skin, Stone> = { lead: LEAD, glass: PANE, tile: TILE, wall: STONE, trim: TRIM, dark: METAL };
const { rustication } = palace({ rustic: RUSTIC, trim: TRIM });
const turn = (a: number) => new THREE.Matrix4().makeRotationZ(a);
const paint = (color: string): Stone => ({ color, kind: KIND.paint, rough: 0.55 });

/** socha s hrubší podobou do dálky */
function figure(m: Mason, st: Statues, id: string, f: THREE.Matrix4, s: Stone): void { m.fine(() => place(m, st, id, f, s)); m.far(() => place(m, st, `${id}~`, f, s)); }
/** maskaron: tvář ve věnci listů a volut, `f` ve středu tváře na líci */
function mask(m: Mason, f: THREE.Matrix4, k: number, wide = 1): void {
  const s = STUCCO, ball = (x: number, y: number, z: number, r: number, sx = 1, sy = 1, sz = 1) => m.mesh(new THREE.SphereGeometry(r, 10, 7), tr(f, x * k, y * k, z * k).multiply(new THREE.Matrix4().makeScale(k * sx, k * sy, k * sz)), s, true);
  m.fine(() => {
    ball(0, 0, 0.1, 0.3, 0.85, 1.15, 0.8); ball(0, -0.03, 0.34, 0.06, 0.8, 1.6, 1); ball(0, 0.24, 0.16, 0.26, 1.1, 0.7, 0.8); for (const e of [-1, 1]) ball(e * 0.12, -0.12, 0.27, 0.08);
    for (const e of [-1, 1]) {
      volute(m, tr(f, e * 0.36 * k, -0.26 * k), 0.2 * k, 0.16 * k, s, 1.2, e);
      for (const [x, y, a, h] of [[0.5, 0.1, 1.2, 0.62], [0.62 * wide, -0.12, 1.75, 0.6], [0.2, 0.3, 0.45, 0.42]] as const) leaf(m, tr(f, e * x * k, y * k, 0.02).multiply(turn(-e * a)), 0.3 * k, h * k, 0.2 * k, s);
    }
  });
  m.far(() => { bud(m, tr(f, 0, -0.42 * k), 0.8 * k, 0.95 * k, 0.32 * k, s); for (const e of [-1, 1]) bud(m, tr(f, e * 0.42 * k, 0.12 * k).multiply(turn(-e * 1.4)), 0.4 * k, 0.8 * k * wide, 0.16 * k, s); });
}
/** kruhový medailon s postavou a listy po stranách */
function medallion(m: Mason, f: THREE.Matrix4, r: number): void {
  const ring = ellipse(0, 0, r, r, 16);
  m.trim(f, ring, [[-0.04, 0], [-0.02, 0.09], [0.07, 0.11], [0.12, 0]], TRIM, true);
  m.panel(f, ring, 0.03, STUCCO);
  m.fine(() => {
    const b = (x: number, y: number, q: number, sy: number) => m.mesh(new THREE.SphereGeometry(q, 8, 6), tr(f, x * r, y * r, 0.04).multiply(new THREE.Matrix4().makeScale(1, sy, 0.6)), STUCCO, true);
    b(0.12, 0.3, r * 0.26, 1.15); b(0, -0.35, r * 0.42, 0.9); b(-0.42, -0.1, r * 0.2, 1.6);
    for (const e of [-1, 1]) for (const [y, a] of [[0.55, 0.9], [0.1, 1.7], [-0.4, 2.3]]) leaf(m, tr(f, e * r * 1.05, y * r, 0.01).multiply(turn(-e * a)), r * 0.42, r * 0.8, 0.12, STUCCO);
  });
}
/** závěs hlavní římsy: páry modilionů po jednom poli */
const CORNICE: Profile = [[0, -0.95], [0.06, -0.93], [0.08, -0.72], [0.02, -0.7], [0.02, 0], [0.1, 0.03], [0.14, 0.18], [0.24, 0.24], [0.26, 0.42], [0.66, 0.45], [0.66, 0.6], [0.72, 0.62], [0.78, 0.78], [0.76, 0.82], [-0.4, 0.88]];
function modillions(m: Mason, w: THREE.Matrix4, len: number, y: number, step = 1.65): void {
  const n = Math.max(1, Math.round(len / step));
  m.fine(() => { for (let i = 0; i < n; i++) for (const e of [-0.17, 0.17]) { const x = -(i + 0.5) / n * len + e; block(m, w, x - 0.1, x + 0.1, y, y + 0.2, 0.24, 0.62, TRIM); } });
}

/** obloukové okno sálu: mahagonové rámy, vyřezávaný příčník, závěsy */
function hall(m: Mason, w: THREE.Matrix4, s: number, width: number): P2[] {
  const h = Y.arch - Y.window, o = roundArch(width, h - width / 2, 18), f = tr(w, -s, Y.window), d = -0.45, W = width / 2;
  m.reveal(f, o, 0, d, TRIM); m.panel(f, o, d + 0.02, CURTAIN);
  m.trim(f, jambs(o).slice(0, -1), [[0, 0], [0, 0.05], [0.14, 0.08], [0.18, 0.04], [0.34, 0.05], [0.4, 0.12], [0.46, 0.1], [0.48, 0]], TRIM);
  const bar = (x0: number, x1: number, y0: number, y1: number, t = 0.1) => block(m, f, x0, x1, y0, y1, d, d + t, WOOD);
  m.trim(f, jambs(o).slice(0, -1), [[-0.11, d + 0.02], [-0.11, d + 0.12], [0, d + 0.12]], WOOD);
  bar(-W, W, 2.42, 2.86, 0.18);
  for (const e of [-1, 1]) { const top = h - W + Math.sqrt(W * W - 0.4) - 0.02; bar(e * 0.62 - 0.06, e * 0.62 + 0.06, 0, top, 0.12); }
  m.fine(() => {
    m.panel(f, shift(ellipse(0, 0, 0.62, 0.34, 14), 0, 2.86), d + 0.22, WOOD); for (const e of [-1, 1]) volute(m, tr(f, e * 0.58, 2.9, d + 0.12), 0.18, 0.1, WOOD, 1, e);
    m.panel(f, slab(0.16, 2.9, h - 0.1), d + 0.03, PANE); for (const e of [-1, 1]) { m.panel(f, shift(slab(0.05, 2.9, h - 0.9), e * 1.05, 0), d + 0.03, PANE); bar(e * 0.62 - 0.5, e * 0.62 + 0.5, 0, 0.55, 0.1); } bar(-0.04, 0.04, 0, 2.42, 0.1);
  });
  mask(m, tr(w, -s, 17.08, 0.1), 0.72, 1.15);
  return o.map(([x, y]) => [x - s, y + Y.window]);
}
/** výkladec: bronzové příčle a prosvětlené sklo */
function shop(m: Mason, w: THREE.Matrix4, s: number): P2[] {
  const y0 = 0.45, o = slab(BAY.shop, y0, Y.shop), f = tr(w, -s, 0), d = -0.5, W = BAY.shop / 2;
  m.reveal(f, o, 0, d, RUSTIC); m.panel(f, o, d + 0.02, ENTRANCE_GLASS); block(m, f, -W - 0.1, W + 0.1, 0.25, y0, 0, 0.16, TRIM);
  for (const y of [y0, 5.35, 6.5]) block(m, f, -W, W, y, y + 0.12, d, d + 0.14, METAL);
  m.fine(() => { for (let i = 0; i <= 6; i++) { const x = -W + i / 6 * BAY.shop, thick = i % 2 ? 0.03 : 0.055; block(m, f, x - thick, x + thick, y0, Y.shop, d, d + 0.1, METAL); } });
  return o.map(([x, y]) => [x - s, y]);
}
/** kovaný balkon na párových volutových konzolách, lampy pod ním a truhlíky s muškáty */
function balcony(m: Mason, w: THREE.Matrix4, c: number, width: number, posts: number[], foot = PAIRED_FOOT): void {
  const D = BAY.balcony, half = width / 2, y = Y.balcony, path: P2[] = [[-c - half, 0]], q = 0.9;
  for (let i = 0; i <= 6; i++) { const a = i / 6 * Math.PI / 2; path.push([-c - half + q - q * Math.cos(a), D - q + q * Math.sin(a)]); }
  const whole: P2[] = [...path, ...path.map(([x, z]): P2 => [-2 * c - x, z]).reverse()], n = whole.length, P = ([x, z]: P2, h: number) => V(x, h, z).applyMatrix4(w);
  for (let i = 0; i + 1 < n; i++) {
    const a = whole[i], b = whole[i + 1];
    for (const [y0, y1, s] of [[y - 0.28, y, GREEN], [Y.rail - 0.05, Y.rail + 0.03, GREEN]] as const) { m.quad(P(a, y0), P(b, y0), P(b, y1), P(a, y1), s); m.quad(P(b, y0), P(a, y0), P(a, y1), P(b, y1), s); }
    m.tri(P([-c, 0], y), P(a, y), P(b, y), GREEN); m.tri(P([-c, 0], y - 0.28), P(b, y - 0.28), P(a, y - 0.28), STONE);
  }
  const rods = Math.round((width - 2 * q) / 0.3);
  m.far(() => { for (let i = 0; i + 1 < n; i++) m.quad(P(whole[i], y + 0.4), P(whole[i + 1], y + 0.4), P(whole[i + 1], y + 0.72), P(whole[i], y + 0.72), GOLD); });
  m.fine(() => {
    for (const p of whole.slice(1, -1)) m.rod(P(p, y - 0.3), P(p, Y.rail), 0.02, GREEN, 4);
    for (let i = 0; i <= rods; i++) { const x = -c - half + q + i / rods * (width - 2 * q); m.rod(P([x, D], y - 0.28), P([x, D], Y.rail), i % 5 ? 0.014 : 0.03, GREEN, 4); }
    m.trim(w, [[-c + half - q, y + 0.28], [-c - half + q, y + 0.28]], [[0, D - 0.02], [0, D + 0.02], [0.03, D + 0.02]], GREEN);
    const k = Math.round((width - 2 * q) / 0.62); for (let i = 0; i < k; i++) { const x = -c - half + q + (i + 0.5) / k * (width - 2 * q), e = i % 2 ? 1 : -1; volute(m, tr(w, x, y + 0.62, D), 0.17, 0.04, GOLD, 0.8, e); bud(m, tr(w, x + e * 0.2, y + 0.3, D + 0.01), 0.14, 0.34, 0.05, GOLD); }
  });
  for (const s of posts) {
    // konzoly, visící lampa, truhlík
    for (const offset of foot.offsets) {
      const x = -s + offset, side: P2[] = [[0, 7.55], [0.24, 7.6], [0.3, 8.1], [0.5, 8.55], [1.05, 8.8], [1.25, 9.05], [1.25, 9.27], [0, 9.27]];
      const L = side.map(([z, h]) => V(x - 0.17, h, z).applyMatrix4(w)), R = side.map(([z, h]) => V(x + 0.17, h, z).applyMatrix4(w));
      for (let i = 0; i < 6; i++) m.quad(L[i], R[i], R[i + 1], L[i + 1], TRIM);
      for (let i = 1; i + 1 < side.length; i++) { m.tri(L[0], L[i], L[i + 1], TRIM); m.tri(R[0], R[i + 1], R[i], TRIM); }
      block(m, w, x - foot.halfWidth, x + foot.halfWidth, 7.35, 7.6, 0, 0.3, TRIM); m.fine(() => volute(m, tr(w, x + 0.17, 8.95, 1.0).multiply(at(0, 0, 0, Math.PI / 2)), 0.2, 0.03, TRIM, 1.2, -1));
    }
    m.fine(() => {
      const L = (h: number): THREE.Vector3 => V(-s, h, 0.8).applyMatrix4(w), g = L(0); m.rod(L(8.75), L(9.27), 0.03, GREEN, 5); m.loft(g.x, g.z, [[0.05, 8.8], [0.2, 8.62], [0.22, 8.55]], 8, GREEN, 0, true); m.ball(g.x, 8.42, g.z, 0.2, LAMP, 10);
      block(m, w, -s - 0.42, -s + 0.42, y + 0.5, y + 0.95, D + 0.03, D + 0.36, GREEN);
      for (let i = 0; i < 9; i++) { const b = V(-s - 0.4 + i * 0.1, y + 1.02 + 0.08 * Math.sin(i * 2.3), D + 0.2 + 0.1 * Math.cos(i * 1.7)).applyMatrix4(w); m.ball(b.x, b.y, b.z, 0.12, i % 3 ? FLOWER : LEAVES, 5); }
    });
  }
}
/** pás zelené střechy: světlé pásky se zlatými lištami a volutami nad pilíři, kartuše na atice */
function band(m: Mason, w: THREE.Matrix4, s: number, step: number): void {
  const D: P2[] = [[-0.36, 18.9], [-0.4, Y.parapet], [-0.72, 21.55], [-0.88, 22.3], [-1.38, 23.05], [-2.15, 23.55]], P = (x: number, i: number, o = 0) => V(-s + x, D[i][1] + o * 0.8, D[i][0] + o).applyMatrix4(w);
  for (let i = 2; i + 1 < D.length; i++) { for (const [x0, x1, o, st] of [[-0.42, 0.42, 0.12, TRIM], [-0.5, -0.36, 0.17, GOLD], [0.36, 0.5, 0.17, GOLD]] as const) m.quad(P(x0, i, o), P(x1, i, o), P(x1, i + 1, o), P(x0, i + 1, o), st); for (const e of [-1, 1]) { const a = P(e * 0.5, i, 0.17), b = P(e * 0.5, i + 1, 0.17), c = P(e * 0.5, i + 1), d = P(e * 0.5, i); if (e > 0) m.quad(a, d, c, b, TRIM); else m.quad(d, a, b, c, TRIM); } }
  block(m, w, -s - 0.62, -s + 0.62, 18.6, Y.parapet + 0.12, -0.6, -0.12, TRIM);
  m.fine(() => {
    block(m, w, -s - 0.3, -s + 0.3, 20.2, Y.parapet - 0.25, -0.14, -0.04, STUCCO); for (const e of [-1, 1]) volute(m, tr(w, -s + e * 0.6, Y.parapet + 0.18, -0.22), 0.24, 0.12, GOLD, 1.3, e);
    bud(m, tr(w, -s, Y.parapet + 0.1, -0.3), 0.6, 0.8, 0.22, GOLD);
    for (const e of [-1, 1]) for (const [x, a] of [[0.2, 1.5], [0.75, 1.65]]) if (step > 3) leaf(m, tr(w, -s + e * (step * 0.24 + x - 0.4), 20.45, -0.34).multiply(turn(-e * a)), 0.3, 0.55, 0.1, STUCCO);
  });
}

/** křídlo do ulice nebo strana nárožního pavilonu */
function gala(m: Mason, st: Statues, s: Side): void {
  const { f, m: w } = wallFrame(s.a, s.b), n = s.bays.length, pavilion = s.kind === 'pavilion', wide = pavilion && s.len > 10 ? 4.2 : BAY.w, step = n > 1 ? s.bays[1] - s.bays[0] : s.len, top = pavilion ? Y.pavilion : Y.cornice, holes: P2[][] = [];
  for (const t of s.bays) holes.push(shop(m, w, t), hall(m, w, t, wide));
  if (pavilion) { // horní okno mezi sloupky
    const o = slab(wide * 0.72, 19.5, 22.7), g = tr(w, -f.len / 2, 0); holes.push(o.map(([x, y]) => [x - f.len / 2, y])); m.reveal(g, o, 0, -0.5, TRIM); m.panel(g, o, -0.48, GLASS);
    for (let i = 0; i <= 4; i++) { const x = (i - 2) * wide * 0.18, p = V(x, 0, 0.12).applyMatrix4(g); m.loft(p.x, p.z, [[0.2, 19.5], [0.15, 19.7], [0.13, 22.2], [0.2, 22.4], [0.24, 22.7]], 10, TRIM, 0, true); }
    block(m, g, -wide * 0.52, wide * 0.52, 19.1, 19.5, 0, 0.4, TRIM); block(m, g, -wide * 0.52, wide * 0.52, 22.7, 23.05, 0, 0.4, TRIM);
    for (const e of [-1, 1]) figure(m, st, e > 0 ? 'sedici-zena' : 'sedici-muz', scaled(tr(w, -f.len / 2 + e * (wide / 2 + (s.len > 10 ? 1.4 : 0.9)), Y.cornice + 0.1, 0.15), 1.5), TRIM);
    // obloukový vikýř nad římsou
    const a = roundArch(wide + 1, 0.6, 14), r = tr(g, 0, Y.pavilion, 0.1), hole = roundArch(wide * 0.62, 0.5, 12);
    m.plate(r, a, [hole], -0.8, 0, TRIM, true); m.panel(r, hole, -0.4, GLASS); m.trim(r, jambs(a).slice(0, -1), [[-0.25, 0], [-0.22, 0.12], [0, 0.16], [0.14, 0.3], [0.2, 0.3], [0.22, -0.8]], TRIM); m.trim(r, jambs(hole).slice(0, -1), FRAME, TRIM);
    const crown = V(0, 0, -0.3).applyMatrix4(r); m.box(crown.x, crown.z, 1.5, 0.9, Y.pavilion + 0.7 + (wide + 1) / 2, Y.pavilion + 1.6 + (wide + 1) / 2, TRIM, f.yaw); mask(m, tr(r, 0, 1.05 + (wide + 1) / 2, 0.15), 0.8);
  }
  m.wall(w, [[-f.len, -3], [0, -3], [0, top], [-f.len, top]], holes, STONE);
  // bosáž přízemí a nadpražní římsa
  const wins = s.bays.map((t): [number, { w: number; y: number; h: number }] => [t, { w: BAY.shop, y: 0.3, h: Y.shop - 0.3 }]);
  rustication(m, w, f.len, wins, 0.7, 9.1); block(m, w, -f.len, 0, -3, 0.35, 0, 0.18, GRANITE);
  m.trim(w, [[0, 9.12], [-f.len, 9.12]], [[0, 0], [0, 0.16], [0.14, 0.22], [0.2, 0]], TRIM);
  modillions(m, w, f.len, Y.frieze - 0.06);
  // svislé pásky a medailony mezi okny
  const between = n > 1 ? Array.from({ length: n + 1 }, (_, i) => s.bays[0] + (i - 0.5) * step) : [];
  for (const t of between) {
    if (t < 0.8 || t > f.len - 0.8) continue;
    const g = tr(w, -t, 0); medallion(m, tr(g, 0, 16.72, 0.05), 0.55);
    m.fine(() => { for (const x of [-0.42, 0.42]) block(m, g, x - 0.13, x + 0.13, 11, 16, 0, 0.05, TRIM); for (const x of [-0.24, -0.08, 0.08, 0.24]) block(m, g, x - 0.04, x + 0.04, 14.9, 15.95, 0.0, 0.08, STUCCO); });
  }
  if (n > 1) { balcony(m, w, f.len / 2, step * n - 0.4, between.slice(1, -1)); for (const t of between) band(m, w, Math.min(f.len - 0.7, Math.max(0.7, t)), step); }
  else balcony(m, w, f.len / 2, wide + 1.6, [f.len / 2 - wide / 2 - 0.2, f.len / 2 + wide / 2 + 0.2]);
}

/** Vlys mezi patry U Prašné brány. Pod okny jsou rozety s listy,
 * na osách pilířů kruhové medailony. Kratší pole pavilonu mají užší ornament. */
function streetFrieze(m: Mason, w: THREE.Matrix4, s: Side): void {
  const scale = s === CELETNA ? 0.66 : 1;
  for (const y of [17.12, 17.94]) {
    m.course([s.a, s.b], [[0, 0], [0.13, 0.025], [0.15, 0.1], [0, 0.13]], y, TRIM, false);
  }
  for (const [i, t] of s.bays.entries()) {
    const g = scaled(tr(w, -t, 17.58, 0.025), scale);
    m.panel(g, ellipse(0, 0, 0.31, 0.31, 16), 0.02, STUCCO);
    for (let j = 0; j < 8; j++) bud(m, g.clone().multiply(turn(j * Math.PI / 4)), 0.16, 0.29, 0.13, TRIM);
    for (const e of [-1, 1]) {
      const stem = tr(g, e * 0.32, 0);
      m.fine(() => {
        for (const a of [1.05, 1.57, 2.09]) leaf(m, stem.clone().multiply(turn(-e * a)), 0.18, 0.68, 0.11, STUCCO, 4, 5);
        volute(m, tr(g, e * 0.99, 0), 0.18, 0.09, STUCCO, 1.25, e);
      });
      m.far(() => bud(m, stem.multiply(turn(-e * Math.PI / 2)), 0.4, 0.8, 0.12, STUCCO));
    }
    if (i) medallion(m, tr(w, -(t + s.bays[i - 1]) / 2, 17.58, 0.14), 0.28);
  }
}

/** Sedící postavy na ramenech štítu, v ose nad trojdílným oknem kartuš. */
function celetnaGable(m: Mason, st: Statues, w: THREE.Matrix4): void {
  const g = tr(w, -CELETNA.len / 2, Y.court);
  m.trim(g, jambs(roundArch(4.84, 4.15, 16)), [[0, 0.18], [0, 0.34], [0.12, 0.39], [0.18, 0.34], [0.18, 0]], TRIM);
  m.trim(g, jambs(roundArch(2.96, 2.15, 16)).map(([x,y]) => [x, y + 0.85]), [[0, 0.24], [0, 0.35], [0.13, 0.39], [0.2, 0.21]], TRIM);
  block(m, g, -1.68, 1.68, 0.64, 0.85, 0.18, 0.49, TRIM);
  for (const e of [-1, 1]) {
    const x = e * 3.16;
    block(m, g, x - 0.48, x + 0.48, 3.55, 4.12, -1.05, 0.28, STONE);
    block(m, g, x - 0.63, x + 0.63, 4.02, 4.24, -0.8, 0.68, TRIM);
    figure(m, st, e < 0 ? 'sedici-zena' : 'sedici-muz', scaled(g.clone().multiply(at(x, 4.24, 0.14, e * 0.32)), 1.05), STUCCO);
    m.fine(() => {
      for (let i = 0; i < 3; i++) leaf(m, tr(g, e * 0.5, 5.2, 0.23).multiply(turn(-e * (1.55 + i * 0.4))), 0.33, 1.05, 0.2, STUCCO);
    });
  }
  medallion(m, tr(g, 0, 5.28, 0.23), 0.48);
}

function street(m: Mason, st: Statues, s: Side): void {
  const { m: w } = wallFrame(s.a, s.b), holes: P2[][] = [], plan = streetPlan(s);
  for (const [i, t] of s.bays.entries()) {
    for (const [row, [y, h]] of STREET_ROWS.entries()) {
      const width = row ? plan.width : plan.shop, opening = slab(width, 0, h), g = tr(w, -t, y);
      holes.push(opening.map(([x, q]) => [x - t, q + y]));
      m.reveal(g, opening, 0, -0.25, row ? TRIM : WOOD);
      m.panel(g, opening, -0.24, row ? PANE : SHOP_PANE);
      m.trim(g, jambs(opening), [[0, 0], [0, 0.09], [0.13, 0.09], [0.16, 0]], row ? TRIM : WOOD);
      block(m, g, -0.045, 0.045, 0, h, -0.24, -0.13, WOOD);
      block(m, g, -width / 2, width / 2, h * 0.77, h * 0.77 + 0.1, -0.24, -0.12, WOOD);
    }
    if (i) {
      const x = -(t + s.bays[i - 1]) / 2;
      block(m, w, x - 0.17, x + 0.17, 8.6, 20.95, 0, 0.12, TRIM);
      block(m, w, x - 0.32, x + 0.32, 20.65, 20.94, 0, 0.23, TRIM);
      m.fine(() => {
        for (const e of [-1, 1]) volute(m, tr(w, x + e * 0.18, 16.72, 0.13), 0.16, 0.12, STUCCO, 1.4, e);
      });
    }
  }
  m.wall(w, [[-s.len, -3], [0, -3], [0, Y.court], [-s.len, Y.court]], holes, STONE);
  m.course([s.a, s.b], [[0, 0], [0.16, 0.1], [0.2, 0.22], [0, 0.25]], 8.4, TRIM, false);
  streetFrieze(m, w, s);
  modillions(m, w, s.len, 21.03, 2.9);
  if (s === CELETNA) celetnaGable(m, st, w);
  for (const t of plan.gables) {
    const g = tr(w, -t, Y.court), outline = roundArch(4.4, 2);
    // Paty štítu i jeho lemu zapustit do římsy, oblouk a okno zůstanou v původní výšce.
    outline[0][1] = outline[1][1] = 21.07 - Y.court;
    m.panel(g, outline, 0.08, STONE);
    m.trim(g, jambs(outline), [[0, 0.08], [0, 0.22], [0.14, 0.22], [0.14, 0]], TRIM);
    m.panel(g, slab(1.8, 0.3, 2.4), 0.14, PANE);
    block(m, g, -0.06, 0.06, 0.3, 2.4, 0.14, 0.22, WOOD);
    m.panel(g, ellipse(0, 3.2, 0.52, 0.44), 0.17, STUCCO);
  }
  if (plan.balconyWidth) balcony(m, w, s.len / 2, plan.balconyWidth, plan.supports, plan.foot);
}

/** hladké dvorní strany: pět řad oken se šambránami */
function plain(m: Mason, s: Side): void {
  const { f, m: w } = wallFrame(s.a, s.b), holes: P2[][] = [];
  for (const t of s.bays) for (const [y, h] of PLAIN_ROWS) {
    const o = slab(1.45, 0, h), g = tr(w, -t, y); holes.push(o.map(([x, q]) => [x - t, q + y])); m.reveal(g, o, 0, -0.25, TRIM); m.panel(g, o, -0.24, GLASS); m.trim(g, [...o.slice(1), o[0]], [[0, 0], [0, 0.05], [0.2, 0.05], [0.2, 0]], TRIM);
    m.fine(() => { block(m, g, -0.04, 0.04, 0, h, -0.24, -0.17, CURTAIN); block(m, g, -0.72, 0.72, h * 0.66, h * 0.66 + 0.07, -0.24, -0.17, CURTAIN); });
  }
  m.wall(w, [[-f.len, -3], [0, -3], [0, Y.plain], [-f.len, Y.plain]], holes, STONE);
  m.course([s.a, s.b], [[0, 0], [0.1, 0.05], [0.14, 0.2], [0.42, 0.28], [0.5, 0.45], [0.48, 0.5], [0, 0.55], [0, 1.2]], Y.plain - 0.5, TRIM, false);
}

/** mozaika v oblouku: obrysy v metrech od středu paty, od pozadí dopředu */
const MOSAIC: [P2[], string][] = [
  [[[-4.3, -0.5], [4.3, -0.5], [4.2, 0.8], [3, 0.7], [1.9, 0.9], [0.3, 1.0], [-1.2, 0.75], [-2.4, 0.95], [-4.2, 1.1]], '#6e7a50'], [[[-1.9, 0.9], [0.2, 0.9], [0.1, 1.35], [-0.35, 1.3], [-0.5, 1.5], [-0.9, 1.35], [-1.25, 1.4], [-1.35, 2.0], [-1.42, 1.45], [-1.8, 1.3]], '#7f7f92'],
  [[[1.15, 2.5], [1.5, 2.15], [2.2, 2.3], [2.7, 1.95], [3.4, 2.0], [3.75, 1.6], [3.7, 2.2], [3.1, 3.05], [2.3, 3.62], [1.5, 3.8], [1.15, 3.3], [1.35, 2.95]], '#42603a'], [[[1.6, 2.9], [2.0, 2.7], [2.6, 2.9], [2.4, 3.3], [1.9, 3.4]], '#5a7a44'], [[[2.6, 1.0], [2.8, 1.0], [2.85, 1.7], [3.4, 2.1], [3.3, 2.2], [2.75, 1.95], [2.2, 2.25], [2.15, 2.15], [2.6, 1.75]], '#4d3f35'],
  [[[-4.0, 0.3], [-3.7, 0.2], [-3.6, 0.7], [-3.1, 0.6], [-2.9, 0.1], [-2.6, 0.1], [-2.5, 0.8], [-2.1, 1.3], [-1.75, 1.15], [-1.65, 1.35], [-1.95, 1.8], [-2.4, 1.75], [-2.8, 1.4], [-3.6, 1.45], [-4.0, 1.1]], '#9aa4ad'], [[[-3.05, 0.75], [-2.8, 0.75], [-2.72, 1.5], [-2.6, 2.0], [-2.85, 2.3], [-3.15, 2.1], [-3.2, 1.4]], '#3c4159'], [[[-2.98, 2.3], [-2.76, 2.3], [-2.74, 2.56], [-2.88, 2.64], [-3.0, 2.54]], '#4a332b'], [[[-3.7, 1.5], [-3.2, 1.5], [-3.3, 2.3], [-3.6, 2.1]], '#7a3b3a'],
  [[[-2.4, -0.4], [-0.7, -0.4], [-0.6, 0.0], [-1.0, 0.35], [-1.6, 0.4], [-2.0, 0.2]], '#3b3a4c'], [[[-2.9, -0.1], [-2.2, -0.05], [-1.7, 0.35], [-1.25, 0.5], [-1.2, 0.95], [-1.5, 1.05], [-1.85, 0.75], [-2.2, 0.3], [-2.85, 0.1]], '#c79a78'], [[[-1.55, 1.02], [-1.32, 1.02], [-1.3, 1.25], [-1.5, 1.28]], '#5d3b2a'],
  [[[-0.3, -0.45], [2.3, -0.45], [1.9, 0.4], [1.5, 1.2], [1.0, 1.95], [0.1, 1.95], [-0.1, 1.2], [-0.3, 0.4]], '#4b4360'], [[[0.05, 0.1], [1.05, 0.1], [1.15, 0.9], [0.9, 1.4], [0.85, 1.95], [0.3, 1.95], [0.25, 1.4], [-0.02, 0.9]], '#9c3529'], [[[0.4, 0.75], [0.8, 0.7], [0.95, 1.1], [0.6, 1.3], [0.35, 1.1]], '#d0a03c'], [[[0.44, 1.95], [0.7, 1.95], [0.74, 2.3], [0.57, 2.42], [0.4, 2.3]], '#c89b7a'], [[[0.36, 2.28], [0.78, 2.28], [0.7, 2.5], [0.57, 2.56], [0.44, 2.5]], '#53301f'], [[[0.0, -0.4], [0.75, -0.4], [0.75, 0.1], [0.0, 0.1]], '#a7a49a'],
  [[[1.35, 1.9], [1.9, 1.5], [2.3, 1.9], [2.2, 2.45], [1.75, 2.6], [1.45, 2.4]], '#8fb0bd'], [[[1.5, 0.05], [1.75, 0.05], [1.85, 0.9], [2.0, 1.2], [1.95, 1.75], [1.8, 2.05], [1.5, 1.95], [1.45, 1.4], [1.5, 0.9]], '#dcb493'], [[[1.55, 2.02], [1.8, 2.02], [1.84, 2.3], [1.66, 2.42], [1.5, 2.28]], '#a7673a'],
  [[[2.2, -0.45], [3.9, -0.45], [3.8, 0.2], [3.2, 0.5], [2.5, 0.3]], '#4c4a63'], [[[2.5, 0.35], [3.0, 0.3], [3.3, 1.0], [3.0, 1.35], [2.7, 1.25], [2.6, 0.85]], '#c9a98a'], [[[2.72, 1.32], [2.98, 1.36], [2.98, 1.62], [2.78, 1.64]], '#4f3022'], [[[3.3, 0.2], [3.9, 0.2], [3.75, 1.1], [3.45, 1.2]], '#8f5a41'], [[[-0.6, -0.4], [0.0, -0.4], [0.05, 0.1], [-0.2, 0.3], [-0.5, 0.1]], '#7e3f36'], [[[0.9, -0.4], [1.4, -0.4], [1.3, 0.3], [1.1, 0.5], [0.95, 0.2]], '#59733f'],
];

/** zástěna markýzy mezi žulovými sloupy: matné sklo v zelené mříži, oblouk vchodu, dva vitrážové pásy a řada skleněných
 * oválů. `at3` vrací bod zástěny pro u od −1 (vlevo) do 1 a výšku, `o` je posun ven. */
function entranceScreen(m: Mason, at3: (u: number, h: number, o?: number) => THREE.Vector3): void {
  const N = 40, arch = 0.47, base = 4.35, U = (i: number): number => -1 + 2 * i / N;
  const low = (u: number): number => (Math.abs(u) < arch ? base + 1.75 * Math.sqrt(1 - (u / arch) ** 2) : base), high = (u: number): number => { const q = Math.max(0, (Math.abs(u) - 0.62) / 0.38); return 7.5 - 1.0 * Math.sin(q * Math.PI / 2); };
  const both = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, s: Stone): void => { m.quad(a, b, c, d, s); m.quad(b, a, d, c, s); };
  for (let i = 0; i < N; i++) {
    const a = U(i), b = U(i + 1);
    both(at3(a, low(a)), at3(b, low(b)), at3(b, high(b)), at3(a, high(a)), SCREEN);
    // světlý podhled oblouku a zelené lemy
    for (const [f, d] of [[low, -0.16], [high, 0.12]] as const) both(at3(a, f(a), 0.05), at3(b, f(b), 0.05), at3(b, f(b) + d, 0.05), at3(a, f(a) + d, 0.05), GREEN);
    if (Math.abs(a + b) / 2 < arch) both(at3(a, low(a) - 0.16, -0.5), at3(b, low(b) - 0.16, -0.5), at3(b, low(b) - 0.16, 0.05), at3(a, low(a) - 0.16, 0.05), ARCH_LINER);
    for (const h of [6.08, 6.36]) both(at3(a, h, 0.04), at3(b, h, 0.04), at3(b, h + 0.05, 0.04), at3(a, h + 0.05, 0.04), GREEN);
    m.fine(() => {
      m.rod(at3(a, low(a), 0.03), at3(a, high(a), 0.03), i % 4 ? 0.014 : 0.028, GREEN, 4);
      for (const h of [4.75, 5.2, 5.65, 6.7, 7.1]) if (h > Math.max(low(a), low(b)) && h < Math.min(high(a), high(b))) m.rod(at3(a, h, 0.03), at3(b, h, 0.03), 0.011, GREEN, 3);
      const p = at3((a + b) / 2, 6.245, 0.06); m.ball(p.x, p.y, p.z, 0.095, LAMP, 6, 1.25);
      const q = at3((a + b) / 2, (high(a) + high(b)) / 2 + 0.14, 0.05); m.ball(q.x, q.y, q.z, 0.05, GOLD, 5, 1.5);
    });
  }
  for (const e of [-1, 1]) {
    const L = 0.5 * e, R = 0.62 * e, [a, b] = L < R ? [L, R] : [R, L], band = (y0: number, y1: number, k: number, o: number, s: Stone): void => { const c = (a + b) / 2, h = (b - a) / 2 * k; both(at3(c - h, y0, o), at3(c + h, y0, o), at3(c + h, y1, o), at3(c - h, y1, o), s); };
    band(4.4, 8.05, 1, 0.1, GREEN);
    for (const [y0, y1, s] of [[4.6, 5.5, BLUE], [5.6, 6.0, SCREEN], [6.5, 6.95, VIOLET], [7.05, 7.85, BLUE]] as const) band(y0, y1, 0.72, 0.13, s);
    m.fine(() => { for (const [h, s] of [[4.85, GOLD], [5.25, VIOLET], [5.8, GOLD], [6.72, GOLD], [7.3, VIOLET], [7.6, GOLD]] as const) { const p = at3((a + b) / 2, h, 0.14); m.ball(p.x, p.y, p.z, 0.09, s, 6); } });
    for (const u of [a, b]) { const p = at3(u, 8.12, 0.1); m.ball(p.x, p.y, p.z, 0.15, GOLD, 7, 1.5); }
    m.rod(at3((a + b) / 2, 0), at3((a + b) / 2, 4.4), 0.07, GREEN, 8);
    // oblouková vzpěra od sloupu k nosníku
    for (let i = 0; i < 6; i++) { const P = (j: number): THREE.Vector3 => { const w = j / 6 * Math.PI / 2; return at3(e * (1 - 0.3 * (1 - Math.cos(w))), 6.6 + 1.75 * Math.sin(w), 0.15); }; m.rod(P(i), P(i + 1), 0.05, GREEN, 5); }
  }
  // znak nad vrcholem oblouku
  { const p = at3(0, 6.25, 0.16); m.ball(p.x, p.y, p.z, 0.26, METAL, 8, 1.3); const q = at3(0, 5.8, 0.16); m.ball(q.x, q.y, q.z, 0.1, METAL, 6, 2); }
}
/** kaménky mozaiky: drobné odchylky barvy podle plochy, do které padnou */
function tesserae(m: Mason, f: THREE.Matrix4, z: number, clip: (p: P2) => P2): void {
  const inside = (p: P2, o: P2[]): boolean => { let r = false; for (let i = 0, j = o.length - 1; i < o.length; j = i++) if (o[i][1] > p[1] !== o[j][1] > p[1] && p[0] < (o[j][0] - o[i][0]) * (p[1] - o[i][1]) / (o[j][1] - o[i][1]) + o[i][0]) r = !r; return r; };
  const shapes = MOSAIC.map(([p, c]) => [p.map(clip), new THREE.Color(c)] as const), sky = new THREE.Color(SKY), tint = new THREE.Color();
  for (let i = 0; i < 1500; i++) {
    const a = i * 2.39996, r = 4.25 * Math.sqrt((i + 0.5) / 1500), p: P2 = [r * Math.cos(a), r * Math.sin(a) - 0.85];
    if (p[1] < -0.2) continue;
    let c = sky; for (const [o, s] of shapes) if (inside(p, o)) c = s;
    const k = 0.045 + 0.02 * Math.sin(i * 7.1), w = Math.sin(i * 12.9) * 0.5; tint.copy(c).offsetHSL(Math.sin(i * 3.7) * 0.02, 0, (c === sky ? 0.06 : 0.09) * w);
    m.panel(tr(f, p[0], p[1]), [[-k, -k], [k, -k], [k, k], [-k, k]], z, { color: `#${tint.getHexString()}`, kind: KIND.paint, rough: 0.55 });
  }
}

/** vstup: pylony, prohnutá stěna, oblouk s nápisem a mozaikou, balkon s atlanty na žulových sloupech */
function portal(m: Mason, st: Statues): void {
  const g = at(GATE.x, 0, GATE.z, GATE.yaw), { pylon, pylonW, recess, outer, inner, balconyW, balconyD, column } = PORTAL, low = -3, P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(g);
  const world = (p: P2): P2 => { const v = P(p[0], 0, p[1]); return [v.x, v.z]; };
  // prohnutá stěna ze tří polí
  const bend: P2[] = [[4.65, -recess], [2.05, -1.95], [-2.05, -1.95], [-4.65, -recess]];
  bend.slice(1).forEach((b, i) => {
    const a = bend[i], { f, m: w } = wallFrame(world(a), world(b)), mid = -f.len / 2, holes: P2[][] = [];
    const hole = (o: P2[], y: number, d: number, st0: Stone): void => { const r = tr(w, mid, y); holes.push(o.map(([x, q]) => [x + mid, q + y])); m.reveal(r, o, 0, d, TRIM); m.panel(r, o, d + 0.02, st0); };
    if (i === 1) {
      const o = roundArch(2.7, 3.85, 16), r = tr(w, mid, Y.window); hole(o, Y.window, -0.4, PANE); m.trim(r, jambs(o).slice(0, -1), [[0, 0], [0, 0.08], [0.2, 0.1], [0.24, 0.05], [0.42, 0.06], [0.48, 0]], TRIM);
      for (const x of [-0.6, 0.6]) block(m, r, x - 0.06, x + 0.06, 0, 5, -0.4, -0.28, WOOD); block(m, r, -1.35, 1.35, 2.7, 3.1, -0.4, -0.2, WOOD); m.trim(r, jambs(o).slice(0, -1), [[-0.12, -0.38], [-0.12, -0.28], [0, -0.28]], WOOD);
      m.fine(() => { for (let j = 0; j < 7; j++) for (let q = 0; q < 6; q++) m.panel(r, shift(ellipse(0, 0, 0.13, 0.13, 6), -1.02 + j * 0.34, 3.35 + q * 0.29), -0.37, (j + q) % 2 ? BLUE : CURTAIN); });
      mask(m, tr(w, mid, 15.55, 0.16), 1.15, 1.1); for (const e of [-1, 1]) medallion(m, tr(w, mid + e * 1.62, 15.5, 0.04), 0.46);
    } else { hole(slab(1.5, 0, 3.1), Y.window, -0.35, PANE); const r = tr(w, mid, Y.window); block(m, r, -0.05, 0.05, 0, 3.1, -0.35, -0.22, WOOD); block(m, r, -0.75, 0.75, 2.1, 2.3, -0.35, -0.2, WOOD); block(m, r, -0.95, 0.95, 3.15, 3.4, 0, 0.18, TRIM);
      m.trim(tr(w, mid, 13.5), jambs(roundArch(1.3, 0.6, 12)).slice(0, -1), FRAME, TRIM); mask(m, tr(w, mid, 13.95, 0.06), 0.62); }
    hole(slab(2.35, 0, 6.2), 0.1, -0.5, ENTRANCE_GLASS); { const r = tr(w, mid, 0.1); for (const x of [-1.15, 0, 1.15]) block(m, r, x - 0.07, x + 0.07, 0, 6.2, -0.5, -0.32, WOOD); for (const y of [0, 2.6, 4.9]) block(m, r, -1.17, 1.17, y, y + (y ? 0.16 : 0.7), -0.5, -0.34, WOOD); }
    m.wall(w, [[-f.len, low], [0, low], [0, Y.portal], [-f.len, Y.portal]], holes, STONE);
    // erbovní štíty (obecné)
    for (const [j, x] of (i === 1 ? [-0.95, 0.95] : [-0.75, 0.55]).entries()) shield(m, tr(w, mid + x, 16.75, 0.04), 0.52, ['#2f4f86', '#b8963c', '#d8d4c4'][(i + j) % 3], ['#e4d9b0', '#7a2a26', '#a63a30'][(i + j) % 3], i + j);
  });
  m.course(bend.map(world), [[0, -1.05], [0.1, -1], [0.12, -0.8], [0.03, -0.78], [0.03, -0.2], [0.14, -0.14], [0.2, 0.04], [0.42, 0.1], [0.46, 0.26], [0.44, 0.3], [-0.6, 0.32]], 18.4, TRIM, false);
  m.prism([[-4.7, -recess], [4.7, -recess], [4.7, -3], [-4.7, -3]].map((p) => world(p as P2)), 18.5, Y.lunette, TRIM, true, true);
  // štítová deska pod mozaikou s ornamentálními konzolami
  { const o: P2[] = [[-2.45, 17.2], [2.45, 17.2], [2.45, 19.95]]; for (let i = 0; i <= 8; i++) { const x = 1.75 - i * 3.5 / 8; o.push([x, 20 + 0.42 * (1 - (x / 1.75) ** 2)]); } o.push([-2.45, 19.95]); m.plate(g, o, [], -1.9, -recess + 0.32, TRIM, false); m.reveal(g, o, -recess + 0.32, -1.9, TRIM); block(m, g, -1.5, 1.5, 17.4, 17.62, -0.6, -0.42, TRIM); block(m, g, -0.5, 0.5, 19.85, 20.05, -0.6, -0.48, STUCCO); }
  m.fine(() => { for (const e of [-1, 1]) { for (let i = 0; i < 4; i++) leaf(m, tr(g, e * 2.12, 18.2 + i * 0.36, -0.56), 0.5, 0.5, 0.2, STUCCO); volute(m, tr(g, e * 2.12, 19.72, -0.57), 0.22, 0.14, STUCCO, 1.3, e); for (let i = 0; i < 3; i++) block(m, g, e * 2.1 - 0.3 + i * 0.22, e * 2.1 - 0.14 + i * 0.22, 17.0, 17.25, -0.8, -0.42, TRIM); } });
  // pylony
  for (const e of [-1, 1]) {
    const x0 = e * pylon - pylonW / 2, x1 = e * pylon + pylonW / 2, foot: P2[] = [[x0, 0.35], [x1, 0.35], [x1, -3], [x0, -3]].map((p) => world(p as P2)), f = tr(g, e * pylon, 0, 0.35);
    m.prism(foot, low, Y.portal, STONE); block(m, f, -pylonW / 2 - 0.12, pylonW / 2 + 0.12, low, 0.5, -1.4, 0.16, GRANITE); m.course(foot, [[0, 0], [0.1, 0.05], [0.14, 0.2], [0, 0.26]], 9.1, TRIM);
    m.fine(() => { for (let i = 0; i < 15; i++) block(m, f, -pylonW / 2 - 0.07, pylonW / 2 + 0.07, 0.6 + i * 0.56, 1.08 + i * 0.56, -1.2, 0.07, RUSTIC); for (const x of [-0.55, 0.55]) block(m, f, x - 0.12, x + 0.12, 10, 15.6, 0, 0.06, TRIM); });
    medallion(m, tr(f, 0, 16.6, 0.05), 0.6); mask(m, tr(f, 0, 17.35, 0.04), 0.55);
    m.course(foot, CORNICE.map(([o, y]) => [o * 1.1, y * 1.25] as P2), 18.25, TRIM); m.fine(() => { for (const x of [-0.55, 0.55]) block(m, f, x - 0.12, x + 0.12, 18.2, 18.55, 0.2, 0.72, TRIM); });
    // tvář u paty oblouku
    mask(m, tr(g, e * (inner + 0.85), Y.portal + 0.75, 0.42), 1.05, 0.7);
    // žerď s lucernou před pylonem
    m.fine(() => { const a = P(e * pylon, 12.4, 1.1), b = P(e * pylon, 20.8, 1.6); m.rod(a, b, 0.045, GREEN, 6); m.ball(b.x, b.y, b.z, 0.2, GREEN, 8); m.ball(b.x, b.y + 0.32, b.z, 0.09, GOLD, 6); m.loft(a.x, a.z, [[0.02, 11.7], [0.2, 12.1], [0.22, 12.4], [0.08, 12.6]], 8, GREEN, 0, true); m.rod(P(e * pylon, 15.5, 0.4), P(e * pylon, 15.5, 1.3), 0.04, GREEN, 5); });
  }
  // oblouk se zlaceným nápisem
  const half = roundArch(inner * 2, 0, 36), a0 = tr(g, 0, Y.portal), rim = half.slice(1);
  m.trim(a0, rim, [[0, -recess - 0.4], [0, 0.22], [0.08, 0.36], [0.22, 0.38], [0.28, 0.3], [1.1, 0.3], [1.16, 0.4], [1.3, 0.42], [1.38, 0.56], [1.52, 0.6], [1.68, 0.62], [outer - inner, 0.55], [outer - inner, -1.6], [outer - inner - 0.5, -1.62], [outer - inner - 0.5, -7.5]], TRIM);
  m.fine(() => { for (let i = 1; i < 44; i++) { const f = a0.clone().multiply(turn(i / 44 * Math.PI - Math.PI / 2)); block(m, f, -0.09, 0.09, inner + 1.32, inner + 1.5, 0.4, 0.56, TRIM); } });
  const r = inner + 0.52, letters = (text: string, from: number, to: number): void => { const n = text.length; [...text].forEach((c, i) => { if (c === ' ') return; const f = a0.clone().multiply(turn(from + (i + 0.5) / n * (to - from))).multiply(at(0, r, 0.31)); if (c === '!' || c === ',') { m.panel(f, slab(0.045, c === '!' ? 0.08 : -0.06, c === '!' ? 0.29 : 0.05), 0.01, GOLD); if (c === '!') m.panel(f, slab(0.05, 0, 0.05), 0.01, GOLD); } else lettering(m, f.multiply(new THREE.Matrix4().makeScale(0.74, 1, 1)), c, 0.28, GOLD, 0.16, 0.02); }); };
  m.fine(() => { letters('ZDAR TOBĚ PRAHO! VZDORUJ ČASU, ZLOBĚ,', 1.32, 0.19); letters('JAK ODOLALAS VĚKY BOUŘÍM VŠEM!', -0.19, -1.3); });
  m.far(() => m.trim(a0, rim.slice(4, -4), [[0.52, 0.32], [0.82, 0.32]], { ...GOLD, metal: 0.4 }));
  // mozaika
  m.panel(a0, half, -recess - 0.12, { color: SKY, kind: KIND.setts, rough: 0.6 }); m.trim(a0, rim, [[-0.1, -recess - 0.1], [0.02, -recess - 0.1]], GOLD);
  const clip = ([x, y]: P2): P2 => { const q = Math.min(1, 4.3 / Math.hypot(x, y + 0.85)); return [x * q, (y + 0.85) * q - 0.85]; }, sheet = tr(g, 0, Y.lunette + 0.25);
  MOSAIC.forEach(([p, c], i) => m.panel(sheet, p.map(clip), -recess - 0.1 + i * 0.004, { color: c, kind: KIND.paint, rough: 0.6 }));
  m.fine(() => tesserae(m, sheet, -recess + 0.03, clip));
  // kartuše se znakem na vrcholu
  { const f = tr(g, 0, 25.1, 0.6); block(m, tr(g, 0, 0), -1.25, 1.25, 24.7, 26.1, -0.9, 0.62, TRIM); block(m, g, -0.95, 0.95, 26.1, 26.7, -0.8, 0.5, TRIM); m.panel(tr(g, 0, 26.7, 0.4), roundArch(1.7, -0.45 + 0.3, 8, 0.6), 0.02, TRIM); m.ball(P(0, 0, 0).x, 26.75, P(0, 0, 0).z, 0.45, TRIM, 10, 0.8);
    shield(m, tr(f, 0, -0.1, 0.06), 1.35, '#8c2f2b', '#d8b04a', 1); m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(f, e * 1.15, 0.75, -0.05), 0.42, 0.3, TRIM, 1.5, e); for (const [x, y, a] of [[0.8, -0.2, 1.7], [0.8, 0.35, 1.2], [0.6, -0.75, 2.3]]) leaf(m, tr(f, e * x, y, 0.05).multiply(turn(-e * a)), 0.55, 0.95, 0.3, STUCCO); } }); }
  // sousoší po stranách oblouku na soklech
  for (const e of [-1, 1]) {
    block(m, tr(g, e * 6.55, 0), -0.9, 0.9, Y.portal, Y.portal + 0.7, -1.6, 0.5, TRIM);
    const s = (id: string, x: number, y: number, z: number, yaw: number, k: number): void => figure(m, st, id, scaled(tr(g, e * x, Y.portal + y, z).multiply(at(0, 0, 0, e * yaw)), k), FIGURE);
    s(e > 0 ? 'ucenec' : 'cechie', 6.6, 1.5, -0.6, 0.2, 1.65); s('sedici-zena', 6.4, 0.65, 0.25, -0.2, 1.7); s('sedici-muz', 7.1, 0.3, -0.2, 0.9, 1.6);
    block(m, tr(g, e * 6.6, 0), -0.6, 0.6, Y.portal + 0.6, Y.portal + 1.55, -1.3, -0.2, FIGURE);
    // křídla: orel vpravo, plášť génia vlevo
    m.fine(() => { for (const q of [-1, 1]) for (let i = 0; i < 4; i++) leaf(m, tr(g, e * 6.6 + q * 0.2, Y.portal + 4.3 - i * 0.1, -0.5).multiply(turn(-q * (0.35 + i * 0.42))), 0.55, 1.9 - i * 0.25, 0.3, e > 0 ? COPPER : FIGURE); });
    m.far(() => { for (const q of [-1, 1]) bud(m, tr(g, e * 6.6, Y.portal + 4.2, -0.5).multiply(turn(-q * 0.8)), 1.1, 1.9, 0.3, e > 0 ? COPPER : FIGURE); });
  }
  // eliptický balkon: mříž nosníku, deska a zábradlí
  const N = 40, oval = (o: number, i: number): P2 => [(balconyW + o) * Math.cos(i / N * Math.PI), (balconyD + o) * Math.sin(i / N * Math.PI) - 0.2], O = (i: number, y: number, o = 0) => { const [x, z] = oval(o, i); return P(x, y, z); }, y = Y.balcony;
  const strip = (y0: number, y1: number, s: Stone, o = 0): void => { for (let i = 0; i < N; i++) { m.quad(O(i, y1, o), O(i + 1, y1, o), O(i + 1, y0, o), O(i, y0, o), s); m.quad(O(i, y0, o - 0.01), O(i + 1, y0, o - 0.01), O(i + 1, y1, o - 0.01), O(i, y1, o - 0.01), s); } };
  for (let i = 0; i < N; i++) { m.tri(P(0, y, -recess), O(i + 1, y), O(i, y), GREEN); m.tri(P(0, y - 0.2, -recess), O(i, y - 0.2), O(i + 1, y - 0.2), BALCONY_LINER); }
  strip(y - 0.2, y + 0.02, GREEN, 0.06); strip(y - 1.15, y - 0.95, GREEN); strip(Y.rail + 0.1, Y.rail + 0.2, GREEN); strip(y - 0.62, y - 0.56, GREEN);
  m.far(() => { strip(y - 0.95, y - 0.2, { ...GREEN, ao: 0.6 }, -0.05); strip(y + 0.35, y + 0.65, GOLD); });
  m.fine(() => {
    for (let i = 0; i < N; i++) { m.rod(O(i, y - 0.95), O(i + 1, y - 0.2), 0.035, GREEN, 4); m.rod(O(i + 1, y - 0.95), O(i, y - 0.2), 0.035, GREEN, 4); const b = O(i, y - 1.28); m.ball(b.x, b.y, b.z, 0.1, LAMP, 6, 1.5); const q = O(i + 0.5, y - 0.58, 0.05); m.ball(q.x, q.y, q.z, 0.05, GOLD, 5); }
    for (let i = 0; i <= N * 2; i++) m.rod(O(i / 2, y), O(i / 2, Y.rail + 0.1), i % 8 ? 0.014 : 0.035, GREEN, 4);
    for (let i = 2; i < N - 1; i++) { const p = O(i, y + 0.62, 0.03), yaw = GATE.yaw + Math.PI / 2 - i / N * Math.PI; volute(m, at(p.x, p.y, p.z, yaw), 0.17, 0.04, GOLD, 0.8, i % 2 ? 1 : -1); }
  });
  { const f = tr(g, 0, y + 0.85, balconyD - 0.15); shield(m, f, 0.75, '#8c2f2b', '#d8b04a', 1); m.fine(() => { for (const e of [-1, 1]) for (const [q, a] of [[0.35, 0.8], [0.05, 1.5], [-0.3, 2.2]]) leaf(m, tr(f, e * 0.36, q, 0.02).multiply(turn(-e * a)), 0.32, 0.6, 0.15, GOLD); }); }
  // plný pás za mříží nosníku
  strip(y - 0.95, y - 0.2, FRIEZE, -0.07);
  entranceScreen(m, (u, h, o = 0) => O(20 - 9.5 * u, h, -0.75 + o));
  // žulové sloupy s atlanty a broušenou koulí
  for (const e of [-1, 1]) {
    const c = P(e * column[0], 0, column[1]), top = P(e * column[0], 0, column[1] + 0.2);
    m.loft(c.x, c.z, [[0.62, low], [0.62, 0.3], [0.54, 0.45], [0.5, 0.5], [0.45, y - 0.6]], 24, GRANITE, 0, true); m.loft(c.x, c.z, [[0.5, 5.9], [0.52, 5.95], [0.52, 6.35], [0.49, 6.4]], 24, GOLD, 0, true);
    m.loft(top.x, top.z, [[0.46, y - 0.8], [0.62, y - 0.5], [0.66, y + 0.2], [0.5, y + 0.6], [0.36, y + 1.1], [0.3, 12]], 12, FIGURE, 0, true);
    for (const [i, a] of [0.5, 2.6, 4.7].entries()) figure(m, st, ['knize', 'genius', 'ucenec'][i], scaled(at(top.x, y + 0.45, top.z, GATE.yaw + a).multiply(at(0, 0, 0.42)), 1.15), FIGURE);
    m.fine(() => { for (let i = 0; i < 8; i++) leaf(m, at(top.x, y - 0.75, top.z, i * Math.PI / 4).multiply(at(0, 0, 0.46)), 0.42, 0.8, 0.4, FIGURE); });
    m.loft(top.x, top.z, [[0.3, 12.1], [0.5, 12.3], [0.5, 12.42]], 10, METAL, 0, true); const ball = new THREE.IcosahedronGeometry(0.72, 1); m.mesh(ball, at(top.x, 13.1, top.z), { color: '#c7d2cd', kind: KIND.paint, rough: 0.12 });
    m.fine(() => { const p = ball.getAttribute('position'), seen = new Set<string>(); for (let i = 0; i < p.count; i += 3) for (let k = 0; k < 3; k++) { const a = V(p.getX(i + k), p.getY(i + k), p.getZ(i + k)), b = V(p.getX(i + (k + 1) % 3), p.getY(i + (k + 1) % 3), p.getZ(i + (k + 1) % 3)), id = [a, b].map((v) => v.toArray().map((q) => q.toFixed(2)).join()).sort().join('|'); if (seen.has(id)) continue; seen.add(id); const o = V(top.x, 13.1, top.z); m.rod(a.multiplyScalar(1.02).add(o), b.multiplyScalar(1.02).add(o), 0.025, METAL, 4); } });
  }
  m.prism([[-6.6, -3], [6.6, -3], [6.6, -7.4], [-6.6, -7.4]].map((p) => world(p as P2)), Y.cornice, Y.portal + 0.3, STONE);
}

/** kopule: buben se dvěma řadami oken, zdvojená žebra se zlatými lištami, zasklená pole a stupňovitá lucerna */
function dome(m: Mason): void {
  const { x, z, ribs, drum, rings, cap } = DOME, n = ribs * 6, P = (a: number, r: number, y: number) => V(x + r * Math.sin(a), y, z + r * Math.cos(a)), da = Math.PI / ribs;
  m.loft(x, z, [[drum, Y.drum], [drum, Y.dome - 0.5], [drum + 0.45, Y.dome - 0.3], [drum + 0.5, Y.dome - 0.05], [rings[0][0], Y.dome]], n, COPPER, GATE.yaw, true); m.loft(x, z, rings, n, COPPER, GATE.yaw, true);
  for (const [r, y] of [[drum + 0.52, Y.dome - 0.2], [drum + 0.06, 25.95], [drum + 0.06, 24.0]]) m.loft(x, z, [[r, y - 0.06], [r + 0.05, y], [r, y + 0.06]], n, GOLD, GATE.yaw, true);
  for (let i = 0; i < ribs; i++) {
    const a = GATE.yaw + i / ribs * Math.PI * 2, mid = a + da;
    // žebro: světlý pás a dvě zlaté lišty
    for (let j = 1; j < rings.length; j++) { const [r0, y0] = rings[j - 1], [r1, y1] = rings[j]; for (const [t0, t1, o, s] of [[-0.62, 0.62, 0.14, RIB], [-0.36, -0.22, 0.22, GOLD], [0.22, 0.36, 0.22, GOLD]] as const) { const q = (r: number, t: number, c = 0): number => a + t / Math.max(1, r + c); m.quad(P(q(r0, t0), r0 + o, y0), P(q(r0, t1), r0 + o, y0), P(q(r1, t1), r1 + o, y1), P(q(r1, t0), r1 + o, y1), s); if (o < 0.2) for (const [t, e] of [[t0, -1], [t1, 1]]) { const A = P(q(r0, t), r0 + o, y0), B = P(q(r1, t), r1 + o, y1), C = P(q(r1, t), r1 - 0.1, y1), D = P(q(r0, t), r0 - 0.1, y0); if (e > 0) m.quad(A, D, C, B, s); else m.quad(D, A, B, C, s); } } }
    // zasklené pole s příčlemi
    const list = rings.slice(1, 5), w = (r: number, k: number): number => k * (da - 0.85 / r);
    for (let j = 1; j < list.length; j++) { const [r0, y0] = list[j - 1], [r1, y1] = list[j]; m.quad(P(mid - w(r0, 1), r0 + 0.07, y0), P(mid + w(r0, 1), r0 + 0.07, y0), P(mid + w(r1, 1), r1 + 0.07, y1), P(mid - w(r1, 1), r1 + 0.07, y1), PANE); m.fine(() => { for (const k of [-1, -0.5, 0, 0.5, 1]) m.rod(P(mid + w(r0, k), r0 + 0.1, y0), P(mid + w(r1, k), r1 + 0.1, y1), k % 1 ? 0.03 : 0.05, METAL, 4); m.rod(P(mid - w(r0, 1), r0 + 0.1, y0), P(mid + w(r0, 1), r0 + 0.1, y0), 0.04, METAL, 4); }); }
    // okna bubnu, sloupky, zlaté puklice a vázy na žebrech
    for (const [y0, y1] of [[22.4, 23.7], [24.3, 25.7], [26.3, 27.7]]) for (const e of [-0.42, 0, 0.42]) { const b = mid + e * da; m.quad(P(b - 0.17 * da, drum + 0.05, y0), P(b + 0.17 * da, drum + 0.05, y0), P(b + 0.17 * da, drum + 0.05, y1), P(b - 0.17 * da, drum + 0.05, y1), PANE); }
    const f = at(x, 0, z, a); block(m, f, -0.3, 0.3, 22, Y.dome - 0.4, drum - 0.1, drum + 0.25, COPPER);
    m.fine(() => { block(m, f, -0.06, 0.06, 22, Y.dome - 0.5, drum + 0.2, drum + 0.3, GOLD); for (const e of [-1, 1]) { const p = P(a + e * 0.15, rings[1][0] + 0.2, 29.2); m.ball(p.x, p.y, p.z, 0.15, GOLD, 8); } volute(m, tr(f, -0.02, 33.55, 3.75).multiply(at(0, 0, 0, Math.PI / 2)), 0.34, 0.1, COPPER, 1.2, -1); });
    const v = P(a, 3.4, 0); m.loft(v.x, v.z, [[0.3, 33.4], [0.34, 33.9], [0.2, 34.1], [0.3, 34.35], [0.12, 34.55]], 8, COPPER, 0, true);
  }
  m.loft(x, z, cap, 20, COPPER, 0, true); for (const [r, y] of [[2.08, 35.1], [0.78, 36.45], [0.52, 37.85]]) m.loft(x, z, [[r, y - 0.05], [r + 0.06, y], [r, y + 0.05]], 20, GOLD, 0, true);
  m.fine(() => { for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, p = P(a, 2.06, 0); m.box(p.x, p.z, 0.42, 0.1, 34.4, 34.95, PANE, a); const q = P(a, 1.35, 0); m.ball(q.x, 35.95, q.z, 0.16, COPPER, 6, 1.4); } });
}

export function municipalHouse(m: Mason, st: Statues): void {
  for (const s of SIDES) if (s.kind === 'gala' || s.kind === 'pavilion') gala(m, st, s); else if (s.kind === 'street') street(m, st, s); else if (s.kind === 'plain') plain(m, s); else if (s.kind === 'return') { const { f, m: w } = wallFrame(s.a, s.b); m.panel(w, [[-f.len, -3], [0, -3], [0, Y.cornice], [-f.len, Y.cornice]], 0, STONE); if (f.len > 1.6) for (const [i, x] of [0.35, 0.68].entries()) shield(m, tr(w, -f.len * x, 16.7, 0.04), 0.5, i ? '#2f4f86' : '#b8963c', i ? '#e4d9b0' : '#7a2a26', i + 1); }
  for (const p of [PLAN.slice(1, 6), PLAN.slice(6, 9)]) m.course(p, CORNICE, Y.frieze, TRIM, false);
  m.course(PLAN.slice(1, 4), [[0, 0], [0.14, 0.05], [0.2, 0.25], [0.5, 0.32], [0.6, 0.5], [0.58, 0.58], [-0.4, 0.62]], Y.pavilion - 0.6, TRIM, false);
  for (const path of [[PLAN[3], PLAN[4]], [PLAN[7], PLAN[8], PLAN[9]]] as XZ[][]) { m.course(inset(path, 0.4), [[0, -0.32], [0.1, -0.28], [0.14, -0.06], [0.12, 0.02], [-0.4, 0.04]], Y.parapet, TRIM, false); m.course(inset(path, 2.2), [[0, -0.12], [0.1, -0.08], [0.16, 0.06], [0.14, 0.34], [-0.2, 0.36]], 23.5, TRIM, false); m.course(inset(path, 2.2), [[0.17, 0], [0.19, 0.05], [0.17, 0.1]], 23.58, GOLD, false); }
  // Průběžná korunní římsa přes nároží včetně podhledu nad páry konzol.
  m.course(PLAN.slice(8, 11), [[0, 0], [0.2, 0.06], [0.26, 0.16], [0.26, 0.32], [0.64, 0.32], [0.72, 0.4], [0.72, 0.48], [0.8, 0.52], [0.8, 0.58], [0, 0.58]], 20.91, TRIM, false);
  // střechy ze společného předpisu
  const at3 = (p: readonly number[]) => V(p[0], p[1], p[2]);
  for (const { skin, p } of roofs(1)) for (const [i, j, l] of THREE.ShapeUtils.triangulateShape(flatFace(p), [])) m.tri(at3(p[i]), at3(p[j]), at3(p[l]), SKIN[skin]);
  // zlacený hřeben nárožního pavilonu
  for (const [a, b] of [[[33.4, -34.7], [38.3, -34.6]]] as [XZ, XZ][]) {
    for (const [x, z] of [a, b]) { m.loft(x, z, [[0.3, 28.1], [0.12, 28.6], [0.2, 28.9], [0.06, 29.4], [0.02, 31.4]], 8, COPPER, 0, true); m.ball(x, 29.9, z, 0.16, GOLD, 8); }
    const k = 14, y = 28.2, L = (t: number, h: number) => V(a[0] + (b[0] - a[0]) * t, y + h, a[1] + (b[1] - a[1]) * t); m.rod(L(0, 0.15), L(1, 0.15), 0.05, GOLD, 5); m.rod(L(0, 0.75), L(1, 0.75), 0.04, GOLD, 5);
    m.fine(() => { for (let i = 0; i < k; i++) { const p = L((i + 0.5) / k, 0.45); volute(m, at(p.x, p.y, p.z), 0.2, 0.04, GOLD, 1, i % 2 ? 1 : -1); m.rod(L(i / k, 0.1), L(i / k, 1.0), 0.025, GOLD, 4); } });
  }
  portal(m, st); dome(m);
  // stěna za kulatým nárožím
  m.panel(wallFrame(PLAN[11], PLAN[0]).m, [[-9.84, -3], [0, -3], [0, Y.court], [-9.84, Y.court]], 0, STONE);
  // sousoší na zaobleném nároží u Prašné brány
  { const [x, z] = PLAN[8]; m.box(x, z - 1.5, 4, 1.7, Y.cornice, 21.4, TRIM, 0.35); m.box(x, z - 1.8, 1.3, 1.1, 21.4, 22.3, FIGURE, 0.35); for (const [id, dx, dz, yaw, k] of [['knize', 0, -1.8, 0.3, 1.5], ['sedici-muz', 1.2, -1.7, 0.8, 1.5]] as const) figure(m, st, id, scaled(at(x + dx, id === 'knize' ? 22.3 : 21.4, z + dz, yaw), k), FIGURE); }
}
