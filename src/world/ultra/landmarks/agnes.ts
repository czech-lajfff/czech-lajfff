// Anežský klášter v Ultra: opukové zdivo sv. Salvátora a sv. Františka s kružbami oken a stupňovitými opěráky, sanktusník,
// cihlové křídlo klarisek se slepými výklenky, prejzové střechy s vikýřky, žlaby a svody. Rozměry sdílí s běžným modelem
// (agnesPlan.ts). Prosklené schodiště z 20. století je jen obecné, plastiky v zahradě model nenapodobuje.
import * as THREE from 'three';
import { along, BAY, BRICK_BUTTRESS, BRICK_BUTTRESSES, BUTTRESSES, dormerSpots, FLECHE, FLYER, HALLS, OPENINGS, roofOf, type Buttress, type Hall, type HallKey, type Kind, type P3, type Wall } from '../../agnesPlan';
import { GLASS, IRON, quoins, slab, window } from './gothic';
import { KIND, LAYER, at, ellipse, foil, gothicArch, gothicTop, jambs, ngon, roundArch, shift, type Mason, type P2, type Stone } from './mason';
import { V, block, tr } from './palace';
import { pipe, shed, tiled } from './staronova';

const OPUKA: Stone = { color: '#b7a684', kind: KIND.rubble, rough: 0.94, soot: 0.24 }, FOOT: Stone = { color: '#9c8b6d', kind: KIND.rubble, rough: 0.95, soot: 0.4 }, ASHLAR: Stone = { color: '#b09b74', kind: KIND.ashlar, rough: 0.92, soot: 0.42 };
const BRICK: Stone = { color: '#96513a', kind: KIND.rubble, rough: 0.92, soot: 0.24 }, PATCH: Stone = { color: '#c3b698', kind: KIND.rubble, rough: 0.94, soot: 0.18 };
const PLASTER: Stone = { color: '#d2c4a6', layer: LAYER.stucco, rough: 0.94, soot: 0.18 }, PINK: Stone = { color: '#d9bfa6', layer: LAYER.stucco, rough: 0.94, soot: 0.12 }, BLIND: Stone = { color: '#cdb893', layer: LAYER.stucco, rough: 0.95, soot: 0.2 };
const JAMB: Stone = { color: '#c0ab82', rough: 0.92, soot: 0.3 }, NEWTILE: Stone = { color: '#c05f3c', layer: LAYER.tile, rough: 0.84 }, OLDTILE: Stone = { color: '#a04f38', layer: LAYER.tile, rough: 0.86 }, RIDGE: Stone = { color: '#a5543c', rough: 0.86, soot: 0.14 };
const COPPER: Stone = { color: '#73a18b', layer: LAYER.copper, rough: 0.6 }, EDGE: Stone = { color: '#3d3a35', rough: 0.85, soot: 0.5 }, GUTTER: Stone = { color: '#3b3634', kind: KIND.paint, metal: 0.4, rough: 0.5 }, WOOD: Stone = { color: '#4b3a30', layer: LAYER.wood, rough: 0.8 };
const VERGE: Stone = { color: '#7ba392', layer: LAYER.copper, rough: 0.6 }, BRONZE: Stone = { color: '#5d5240', kind: KIND.bronze, metal: 0.7, rough: 0.5 }, CONCRETE: Stone = { color: '#9b968b', rough: 0.9, soot: 0.2 };
const WALLS: Record<Wall, Stone> = { opuka: OPUKA, brick: BRICK, plaster: PLASTER, modern: PINK, house: PLASTER };
type M4 = THREE.Matrix4;

/** rámec strany obvodu: počátek v jejím začátku, x podél ní, z ven */
function edgeFrame(h: Hall, i: number): { f: M4; l: number } {
  const a = h.plan[i], b = h.plan[(i + 1) % h.plan.length];
  return { f: at(a[0], 0, a[1], Math.atan2(-(b[1] - a[1]), b[0] - a[0])), l: Math.hypot(b[0] - a[0], b[1] - a[1]) };
}

/** kružba dvoudílného okna: dva štíhlé oblouky a v hlavě hvězda, šestilist nebo prostý kruh */
function head(m: Mason, f: M4, w: number, hs: number, kind: Kind): void {
  const t = 0.1, cw = (w - 3 * t) / 2, low = hs - (kind === 'star' ? 0.55 : 0.1) * w, y0 = low + gothicTop(cw, 0.95), top = hs + gothicTop(w, 0.95), holes: P2[][] = [-1, 1].map((s) => shift(gothicArch(cw, low, 0.95, 6), s * (cw + t) / 2, 0));
  if (kind === 'star') {
    const r = w * 0.3, y = Math.min(top - r * 1.55, y0 + r * 1.15);
    holes.push(Array.from({ length: 10 }, (_, i): P2 => { const a = Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * 0.42 : r; return [q * Math.cos(a), y + q * Math.sin(a)]; }));
    for (const s of [-1, 1]) holes.push(foil(s * w * 0.31, y0 + w * 0.05, w * 0.095, 3, 4));
  } else if (kind === 'foil') { const r = Math.min(w * 0.29, (top - y0) * 0.4); holes.push(foil(0, y0 + r * 0.98, r, 6, 4)); } else {
    const r = Math.min(w * 0.23, (top - y0) * 0.36); holes.push(ellipse(0, y0 + r * 1.05, r, r, 18));
  }
  m.fine(() => m.plate(f, gothicArch(w, hs, 0.95, 8), holes, -0.07, 0.06, JAMB));
}

/** otvor podle druhu; vrátí jeho obrys v rovině stěny */
function opening(m: Mason, f: M4, x: number, y: number, w: number, top: number, kind: Kind, wall: Stone): P2[] {
  const g = tr(f, x, y), h = top - y;
  if (kind === 'star' || kind === 'foil' || kind === 'twin' || kind === 'arcade') {
    const tall = kind !== 'arcade', sp = tall ? Math.min(0.36, w * 0.17) : 0.14, wi = w - 2 * sp, hs = h - sp * 1.25 - gothicTop(wi, 0.95), depth = tall ? 0.75 : 0.45;
    const o = window(m, f, x, y + sp * 0.35, wi, hs, JAMB, { depth, splay: sp, k: 0.95, bars: Math.max(1, Math.round(hs / 1.1)) });
    head(m, tr(f, x, y + sp * 0.35, -depth * 0.72), wi, hs, kind);
    // hladké ostění lícuje s hrubou stěnou
    m.trim(f, jambs(o), [[0, 0], [0, 0.03], [0.2, 0.03], [0.2, 0]], JAMB);
    if (tall) m.fine(() => { for (const s of [-0.5, 0.5]) for (const e of [-0.3, 0, 0.3]) m.rod(V(s * (wi / 2 + 0.05) + e * wi * 0.35, 0.05, -depth + 0.06).applyMatrix4(tr(f, x, y + sp * 0.35)), V(s * (wi / 2 + 0.05) + e * wi * 0.35, hs * 0.92, -depth + 0.06).applyMatrix4(tr(f, x, y + sp * 0.35)), 0.009, IRON, 4); });
    return o;
  }
  const o = kind === 'rect' ? slab(w, 0, h) : kind === 'round' ? roundArch(w, h - w / 2, 10) : kind === 'niche' || kind === 'door' ? roundArch(w, h - w * 0.16, 8, 0.32) : gothicArch(w, h - gothicTop(w, 0.9), 0.9, 8);
  const depth = kind === 'blind' ? 0.42 : kind === 'niche' ? 0.2 : 0.4, stone = kind === 'rect' || kind === 'blind' || kind === 'framed' || kind === 'door' ? JAMB : wall;
  m.reveal(g, o, 0, -depth, stone, kind === 'niche' ? 0 : 0.05);
  m.panel(g, o, -depth + 0.02, kind === 'blind' || kind === 'niche' ? BLIND : kind === 'door' ? WOOD : GLASS);
  if (kind === 'blind' || kind === 'framed') { m.trim(g, jambs(o), [[0, 0], [0, 0.035], [0.19, 0.035], [0.19, 0]], JAMB); block(m, g, -w / 2 - 0.2, w / 2 + 0.2, -0.17, 0, 0, 0.05, JAMB); }
  if (kind === 'rect' || kind === 'door') { m.fine(() => { for (const s of [-1, 1]) block(m, g, s > 0 ? w / 2 : -w / 2 - 0.13, s > 0 ? w / 2 + 0.13 : -w / 2, 0, h, 0, 0.025, JAMB); block(m, g, -w / 2 - 0.13, w / 2 + 0.13, h, h + 0.15, 0, 0.03, JAMB); if (kind === 'rect') block(m, g, -w / 2 - 0.17, w / 2 + 0.17, -0.11, 0, 0, 0.07, JAMB); }); }
  if (kind === 'round') m.fine(() => { const n = 9, r = w / 2; for (let i = 0; i < n; i++) { const a = Math.PI * (i + 0.5) / n; block(m, tr(g, 0, h - r).multiply(new THREE.Matrix4().makeRotationZ(a - Math.PI / 2)), -0.1, 0.1, r, r + 0.24, 0, 0.012, wall); } });
  if (kind === 'framed' || kind === 'round' || (kind === 'rect' && w > 0.7)) m.fine(() => {
    const p = (a: number, b: number) => V(a, b, -depth + 0.07).applyMatrix4(g), k = Math.max(2, Math.round(w / 0.3));
    for (let i = 1; i < k; i++) m.rod(p(-w / 2 + w * i / k, 0), p(-w / 2 + w * i / k, h * 0.88), 0.013, IRON, 4);
    for (let b = 0.45; b < h * 0.85; b += 0.5) m.rod(p(-w / 2, b), p(w / 2, b), 0.013, IRON, 4);
  });
  return shift(o, x, y);
}

/** stěny křídla s otvory a štíty; patu mají tři stavby z jiného kamene */
function walls(m: Mason, key: HallKey, h: Hall): void {
  const n = h.plan.length, gables = roofOf(h).gables, stone = WALLS[h.wall];
  for (let i = 0; i < n; i++) {
    const { f, l } = edgeFrame(h, i), gable = gables.find((g) => g.edge === i), inv = f.clone().invert(), holes = OPENINGS.filter((o) => o[0] === key && o[1] === i).map((o): [P2[], number] => [opening(m, f, along(h, i, o[2]), o[3], o[4], o[5], o[6], stone), o[3]]);
    const tops: P2[] = gable ? gable.top.map((p): P2 => { const q = V(...p).applyMatrix4(inv); return [q.x, q.y]; }) : [];
    const foot = key === 'salvator' ? 3.6 : key === 'clares' ? [0, 1.9, 3.3, 3.9][i] : 0, low = key === 'salvator' ? FOOT : PATCH;
    if (foot) m.wall(f, [[0, -m.under], [l, -m.under], [l, foot], [0, foot]], holes.filter((o) => o[1] < foot).map((o) => o[0]), low);
    m.wall(f, [[0, foot || -m.under], [l, foot || -m.under], [l, h.eave], ...tops, [0, h.eave]], holes.filter((o) => !foot || o[1] >= foot).map((o) => o[0]), stone);
    if (key === 'salvator') m.fine(() => { const P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(f); m.quad(P(0, foot, 0.12), P(l, foot, 0.12), P(l, foot + 0.16, 0), P(0, foot + 0.16, 0), JAMB); m.quad(P(0, foot - 0.14, 0.02), P(l, foot - 0.14, 0.02), P(l, foot, 0.12), P(0, foot, 0.12), JAMB); });
    if (gable && (key === 'clares' || key === 'west' || key === 'kitchen')) { const up = tops[0]; m.trim(f, [[l, h.eave - 0.1], up, [0, h.eave - 0.1]], [[-0.02, -0.4], [0.09, -0.4], [0.09, 0.08], [-0.1, 0.08], [-0.1, 0]], key === 'clares' ? BRICK : RIDGE); }
    // vyložené cihly pod okapem
    if (!gable && (h.wall === 'brick' || h.wall === 'opuka')) { block(m, f, 0, l, h.eave - 0.5, h.eave - 0.38, 0, 0.08, h.wall === 'brick' ? BRICK : JAMB); block(m, f, 0, l, h.eave - 0.38, h.eave - 0.24, 0, 0.14, h.wall === 'brick' ? BRICK : JAMB); }
  }
}

/** prejzová střecha s hřebenáči, nárožími a žlaby */
function roof(m: Mason, h: Hall): void {
  const tile = h.tile === 'new' ? NEWTILE : OLDTILE, { slopes } = roofOf(h), seen = new Set<string>();
  const ridge = (a: P3, b: P3): void => { const k = [a, b].map((p) => p.map((v) => v.toFixed(1)).join()).sort().join('|'); if (seen.has(k) || k.split('|')[0] === k.split('|')[1]) return; seen.add(k); m.rod(V(...a), V(...b), 0.13, RIDGE, 7); };
  for (const s of slopes) {
    tiled(m, [s.a, s.b, ...s.top], tile, [0, 1]);
    const [a, b] = [V(...s.a), V(...s.b)], u = b.clone().sub(a).normalize(), o = V(-u.z, 0, u.x).multiplyScalar(0.07); if (a.distanceTo(b) > 1.5) m.rod(a.clone().add(o).setY(a.y - 0.13), b.clone().add(o).setY(b.y - 0.13), 0.085, GUTTER, 7);
    if (s.top.length > 1) ridge(s.top[0], s.top[1]); if (Math.abs(s.a[1] - s.top[0][1]) > 2 && slopes.length > 2) { ridge(s.a, s.top[s.top.length - 1]); ridge(s.b, s.top[0]); }
  }
}

/** stupňovitý opěrák: spodní hlubší díl, šikmý odstupek a štítek nebo pult s kamennou krytinou */
function buttress(m: Mason, b: Buttress): void {
  const f = at(b.x, 0, b.z, b.yaw), a = b.w / 2, step = b.top - 8.4, P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(f), d = b.d - 0.35, low = b.cap === 'gable' ? b.top - 0.95 : b.top - 1.3, U = -m.under;
  const box = (y0: number, y1: number, w: number, z: number, s: Stone) => { m.quad(P(-w, y0, z), P(w, y0, z), P(w, y1, z), P(-w, y1, z), s); m.quad(P(w, y0, z), P(w, y0, -0.3), P(w, y1, -0.3), P(w, y1, z), s); m.quad(P(-w, y0, -0.3), P(-w, y0, z), P(-w, y1, z), P(-w, y1, -0.3), s); };
  box(U, step, a, b.d, ASHLAR); m.quad(P(-a - 0.06, step, b.d + 0.07), P(a + 0.06, step, b.d + 0.07), P(a + 0.06, step + 0.55, d), P(-a - 0.06, step + 0.55, d), EDGE); block(m, f, -a - 0.06, a + 0.06, step - 0.1, step, d, b.d + 0.07, JAMB);
  for (const s of [-1, 1]) { const t = [P(s * a, step, b.d), P(s * a, step, d), P(s * a, step + 0.5, d)]; if (s > 0) m.tri(t[0], t[1], t[2], ASHLAR); else m.tri(t[0], t[2], t[1], ASHLAR); }
  box(step, low, a, d, ASHLAR); block(m, f, -a - 0.05, a + 0.05, 3.5, 3.66, 0, b.d + 0.06, JAMB);
  if (b.cap === 'gable') {
    m.tri(P(-a, low, d), P(a, low, d), P(0, b.top, d), ASHLAR); const e = a + 0.13, y = low - 0.16, z = d + 0.12, q = [P(e, y, z), P(e, y, -0.2), P(0, b.top + 0.12, -0.2), P(0, b.top + 0.12, z)], r = [P(-e, y, -0.2), P(-e, y, z), P(0, b.top + 0.12, z), P(0, b.top + 0.12, -0.2)];
    m.quad(q[0], q[1], q[2], q[3], EDGE); m.quad(r[0], r[1], r[2], r[3], EDGE); const v = V(0, -0.13, 0), dn = (p: THREE.Vector3) => p.clone().add(v);
    m.quad(dn(q[0]), q[0], q[3], dn(q[3]), EDGE); m.quad(r[1], dn(r[1]), dn(r[2]), r[2], EDGE); m.quad(q[1], q[0], dn(q[0]), dn(q[1]), EDGE); m.quad(r[1], r[0], dn(r[0]), dn(r[1]), EDGE); m.quad(dn(q[3]), dn(q[2]), dn(q[1]), dn(q[0]), EDGE); m.quad(dn(r[1]), dn(r[0]), dn(r[3]), dn(r[2]), EDGE);
  } else { const e = a + 0.08; m.quad(P(-e, low, d + 0.1), P(e, low, d + 0.1), P(e, b.top, -0.05), P(-e, b.top, -0.05), EDGE); m.quad(P(-e, low - 0.12, d + 0.1), P(e, low - 0.12, d + 0.1), P(e, low, d + 0.1), P(-e, low, d + 0.1), EDGE); for (const s of [-1, 1]) { const t = [P(s * a, low, d), P(s * a, low, -0.05), P(s * a, b.top, -0.05)]; if (s > 0) m.tri(t[0], t[1], t[2], ASHLAR); else m.tri(t[0], t[2], t[1], ASHLAR); } }
  // nárožní kvádry v různých odstínech
  m.fine(() => { for (let y = 0.6, i = 0; y < low - 0.5; y += 0.46, i++) { const z = y > step - 0.4 ? d : b.d, c = '#' + new THREE.Color(ASHLAR.color).multiplyScalar([0.72, 1.12, 0.9, 1.2, 0.64][(i * 3 + Math.round(b.x)) % 5]).getHexString(), w = i % 2 ? 0.52 : 0.34; for (const s of [-1, 1]) if (y < step - 0.5 || y > step + 0.55) block(m, f, s > 0 ? a - w : -a - 0.012, s > 0 ? a + 0.012 : -a + w, y, y + 0.44, z - 0.4, z + 0.014, { color: c, rough: 0.92, soot: 0.38 }); } });
}

function clares(m: Mason): void {
  const x = HALLS.clares.plan[1][0], { w, d0, d1, y0, y1 } = BRICK_BUTTRESS, U = -m.under;
  for (const z of BRICK_BUTTRESSES) {
    const f = at(x, 0, z, Math.PI / 2), a = w / 2, P = (u: number, y: number, o: number) => V(u, y, o).applyMatrix4(f), low = y0 - 1.15;
    const stage = (b0: number, b1: number, d: number, h: number, s: Stone) => { m.quad(P(-a, b0, d), P(a, b0, d), P(a, b1, d), P(-a, b1, d), s); m.quad(P(a, b0, d), P(a, b0, 0), P(a, h, 0), P(a, b1, d), s); m.quad(P(-a, b0, 0), P(-a, b0, d), P(-a, b1, d), P(-a, h, 0), s); };
    stage(U, 1.6, d0 + 0.1, 1.6, PATCH); stage(1.6, low, d0, y0 + 0.3, BRICK); stage(low, y1 - 0.95, d1, y1 + 0.05, BRICK);
    const q = (u: number, y: number, o: number): P3 => { const p = P(u, y, o); return [p.x, p.y, p.z]; };
    tiled(m, [q(-a - 0.08, low, d0 + 0.14), q(a + 0.08, low, d0 + 0.14), q(a + 0.08, y0 - 0.1, d1 - 0.02), q(-a - 0.08, y0 - 0.1, d1 - 0.02)], OLDTILE, [0, 1]);
    m.quad(P(-a - 0.05, y1 - 0.98, d1 + 0.08), P(a + 0.05, y1 - 0.98, d1 + 0.08), P(a + 0.05, y1 + 0.1, 0), P(-a - 0.05, y1 + 0.1, 0), EDGE); block(m, f, -a - 0.05, a + 0.05, y1 - 1.08, y1 - 0.98, d1 - 0.1, d1 + 0.08, EDGE);
  }
  for (const z of [-46.8, -30.7, -13, 2.6]) pipe(m, x + 0.16, z, 0.3, 9.1); for (const z of [-46.6, -30, -20.4]) pipe(m, -1.17, z, 0.3, 9.1);
}

/** novodobá střecha lodi: měděné lemy štítů a tmavý pás pod okapem */
function nave(m: Mason): void {
  const h: Hall = HALLS.nave;
  for (const g of roofOf(h).gables) {
    const { f, l } = edgeFrame(h, g.edge), q = V(...g.top[0]).applyMatrix4(f.clone().invert()), path: P2[] = [[l + 0.5, h.eave - 0.75], [q.x, q.y], [-0.5, h.eave - 0.75]];
    m.trim(f, path, [[-0.02, -0.75], [0.3, -0.75], [0.3, -0.5], [0.42, -0.45]], EDGE); m.trim(f, path, [[0.42, -0.45], [0.5, 0.06], [0.42, 0.14], [-0.4, 0.14], [-0.4, 0]], VERGE);
  }
  for (const i of [0, 2]) { const { f, l } = edgeFrame(h, i); block(m, f, -0.3, l + 0.3, h.eave - 1.05, h.eave - 0.62, 0, 0.42, EDGE); block(m, f, -0.3, l + 0.3, h.eave - 0.62, h.eave - 0.5, 0, 0.62, VERGE); }
}

function fleche(m: Mason): void {
  const { x, z, r, foot, sill, head: hd, eave, ball, top } = FLECHE;
  m.loft(x, z, [[r * 1.02, foot], [r * 0.95, sill - 0.3], [r * 1.06, sill - 0.22], [r * 1.06, sill - 0.08], [r * 0.92, sill]], 8, COPPER);
  m.box(x, z, 0.5, 0.5, sill - 0.05, sill + 0.05, COPPER);
  const ap = r * 0.9 * Math.cos(Math.PI / 8), w = 2 * r * 0.9 * Math.sin(Math.PI / 8), h = hd - sill;
  for (let i = 0; i < 8; i++) {
    const f = at(x, 0, z, i * Math.PI / 4).multiply(at(0, 0, ap)), o = gothicArch(w * 0.6, h * 0.55, 0.95, 5);
    m.plate(f, slab(w, sill, hd), [shift(o, 0, sill + 0.32)], -0.09, 0, COPPER, true); m.trim(tr(f, 0, sill + 0.32), jambs(o), [[0, 0], [0, 0.04], [0.06, 0.04], [0.06, 0]], COPPER);
    const g = at(x, 0, z, (i + 0.5) * Math.PI / 4); m.fine(() => { m.rod(V(0, sill, r * 0.93).applyMatrix4(g), V(0, hd, r * 0.93).applyMatrix4(g), 0.05, COPPER, 6); m.ball(...V(0, hd * 0.4 + sill * 0.6, r * 0.93).applyMatrix4(g).toArray(), 0.075, COPPER, 6); });
  }
  m.loft(x, z, [[r * 0.92, hd - 0.12], [r * 1.12, hd], [r * 1.2, eave - 0.08], [r * 1.2, eave], [r * 0.82, eave + 0.62], [r * 0.52, eave + 1.35], [r * 0.38, eave + 2.3], [0.1, ball - 0.35]], 8, COPPER);
  m.course(ngon(x, z, r * 0.92, 8), [[0, 0], [0.09, 0.04], [0.09, 0.12], [0, 0.18]], sill + 0.02, COPPER);
  m.loft(x, z, [[0.1, ball - 0.4], [0.24, ball - 0.3], [0.26, ball - 0.22], [0.1, ball - 0.1], [0.14, ball + 0.05], [0.31, ball + 0.28], [0.3, ball + 0.42], [0.12, ball + 0.6], [0.05, ball + 0.75]], 12, COPPER, 0, true);
  m.rod(V(x, ball + 0.6, z), V(x, top - 0.4, z), 0.032, IRON, 6);
  m.loft(x, z, [[0.02, sill + 1.75], [0.12, sill + 1.7], [0.2, sill + 1.3], [0.34, sill + 0.95], [0.36, sill + 0.9]], 14, BRONZE, 0, true);
  m.fine(() => {
    m.rod(V(x - 0.36, top - 1.35, z), V(x + 0.36, top - 1.35, z), 0.028, IRON, 5); for (const s of [-1, 1]) m.ball(x + s * 0.36, top - 1.35, z, 0.05, COPPER, 6);
    // korouhev v podobě kohouta
    const cock: P2[] = [[-0.36, 0.1], [-0.12, 0], [0.12, 0], [0.24, 0.18], [0.36, 0.3], [0.25, 0.36], [0.2, 0.46], [0.1, 0.36], [0, 0.2], [-0.14, 0.22], [-0.26, 0.48], [-0.42, 0.42]]; m.plate(at(x, top - 0.45, z), cock, [], -0.02, 0.02, COPPER, true);
  });
  for (const p of HALLS.salvator.ridge) { m.loft(p[0], p[2], [[0.14, p[1] - 0.05], [0.09, p[1] + 0.35], [0.06, p[1] + 0.5], [0.2, p[1] + 0.68], [0.21, p[1] + 0.82], [0.06, p[1] + 1], [0.02, p[1] + 1.4]], 9, COPPER, 0, true); }
  const q = HALLS.presbytery.ridge[1]; m.fine(() => { m.rod(V(q[0], q[1], q[2]), V(q[0], q[1] + 1.7, q[2]), 0.03, IRON, 5); m.rod(V(q[0], q[1] + 1.25, q[2] - 0.32), V(q[0], q[1] + 1.25, q[2] + 0.32), 0.026, IRON, 5); });
}

export function agnes(m: Mason): void {
  for (const [key, h] of Object.entries(HALLS) as [HallKey, Hall][]) { walls(m, key, h); roof(m, h); }
  for (const b of BUTTRESSES) buttress(m, b);
  clares(m); nave(m); fleche(m);
  for (const d of dormerSpots()) shed(m, at(...d.p, d.yaw), 1, 0.52, d.rise, d.tile === 'new' ? NEWTILE : OLDTILE, true);
  quoins(m, 21.4, -3.7, -1, -1, 0.5, 9.2, { ...ASHLAR, kind: KIND.plain }); quoins(m, 31, -3.7, 1, -1, 0.5, 9.2, { ...ASHLAR, kind: KIND.plain });
  // svody chrámů u opěráků
  for (const x of [38.9, 47.7]) { pipe(m, x, 1.45, 0.6, 16.2); pipe(m, x, 14.05, 0.6, 16.2); } for (const x of [21.1, 13.1]) pipe(m, x, 3.35, 0.4, 9.1); pipe(m, 12.2, 11.85, 12.4, 14.4);
  // dlouhá opěrná zeď závěru
  { const { x, w, z0, z1, high, low } = FLYER, f = at(x, 0, z0), a = w / 2, l = z1 - z0, P = (u: number, y: number, z: number) => V(u, y, z).applyMatrix4(f), U = -m.under, e = a + 0.09, s = (high - low) / l;
    m.quad(P(-a, U, l), P(a, U, l), P(a, low, l), P(-a, low, l), ASHLAR); m.quad(P(a, U, l), P(a, U, 0), P(a, high, 0), P(a, low, l), ASHLAR); m.quad(P(-a, U, 0), P(-a, U, l), P(-a, low, l), P(-a, high, 0), ASHLAR);
    const y = low - 0.12 * s + 0.14, z = l + 0.12; m.quad(P(-e, y, z), P(e, y, z), P(e, high + 0.14, 0), P(-e, high + 0.14, 0), EDGE); m.quad(P(-e, y - 0.2, z), P(e, y - 0.2, z), P(e, y, z), P(-e, y, z), EDGE); m.quad(P(e, y - 0.2, z), P(e, high - 0.06, 0), P(e, high + 0.14, 0), P(e, y, z), EDGE); m.quad(P(-e, high - 0.06, 0), P(-e, y - 0.2, z), P(-e, y, z), P(-e, high + 0.14, 0), EDGE); m.quad(P(-e, high - 0.06, 0), P(e, high - 0.06, 0), P(e, y - 0.2, z), P(-e, y - 0.2, z), EDGE);
    m.box(x, z0 + l / 2, w + 0.24, l + 0.2, U, 1.9, FOOT); }
  // prosklené schodiště: obecné sklo mezi ocelovými pruty a betonová stříška
  { const { x, z, r, top } = BAY, ap = r * Math.cos(Math.PI / 8), w = 2 * r * Math.sin(Math.PI / 8);
    for (let i = 0; i < 8; i++) { const f = at(x, 0, z, i * Math.PI / 4).multiply(at(0, 0, ap)); m.panel(f, slab(w, 0.6, top - 0.6), 0, { ...GLASS, color: '#4a5560' }); block(m, f, -w / 2, w / 2, -m.under, 0.6, -0.1, 0.06, CONCRETE); m.fine(() => { for (let k = 0; k <= 4; k++) block(m, f, -w / 2 + w * k / 4 - 0.03, -w / 2 + w * k / 4 + 0.03, 0.6, top - 0.6, 0, k % 4 ? 0.05 : 0.09, GUTTER); for (const y of [3.4, 6.6]) block(m, f, -w / 2, w / 2, y - 0.05, y + 0.05, 0, 0.07, GUTTER); }); }
    m.prism(ngon(x, z, r + 0.45, 8), top - 0.6, top, CONCRETE, true, true); }
}
