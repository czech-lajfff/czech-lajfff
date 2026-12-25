// Staronová synagoga v Ultra: hrubá omítka, úzká okna v hlubokém kamenném rozevření, tmavé cihelné štíty s lizénami a slepými
// oblouky, prejzové střechy, žlaby, vikýře a přístavky. Rozměry sdílí s běžným modelem (staronovaPlan.ts). Texty pamětních
// desek model nenapodobuje.
import * as THREE from 'three';
import { ANNEX, ANNEX_GABLES, ANNEX_ROOFS, BUTTRESSES, BUTTRESS_W, DORMERS, EAST, EYES, LOW, NAVE, SIDE_WINDOWS, TEETH, WEST_WINDOWS, westGable, type P3 } from '../../staronovaPlan';
import { GLASS, IRON, slab } from './gothic';
import { KIND, LAYER, at, ellipse, foil, gothicArch, gothicTop, roundArch, shift, type Mason, type P2, type Stone } from './mason';
import { star } from './ornament';
import { V, block, tr } from './palace';

const PLASTER: Stone = { color: '#c3ab8b', layer: LAYER.stucco, rough: 0.94, soot: 0.14 }, LIME: Stone = { color: '#c8ae80', layer: LAYER.stucco, rough: 0.94, soot: 0.16 }, DAMP: Stone = { color: '#b99f72', layer: LAYER.stucco, rough: 0.95, soot: 0.27 };
const BRICK: Stone = { color: '#5b4438', kind: KIND.rubble, rough: 0.92, soot: 0.5 }, FIELD: Stone = { color: '#66493b', kind: KIND.rubble, rough: 0.92, soot: 0.42 }, SOOT: Stone = { color: '#433834', kind: KIND.rubble, rough: 0.9, soot: 0.6 };
const TILES: Stone = { color: '#9c5640', layer: LAYER.tile, rough: 0.86 }, NEW: Stone = { color: '#b9603f', layer: LAYER.tile, rough: 0.84 }, RIDGE: Stone = { color: '#8f4f3c', rough: 0.86, soot: 0.16 }, CAP: Stone = { color: '#8d5746', kind: KIND.rubble, rough: 0.9, soot: 0.26 };
const JAMB: Stone = { color: '#b49b74', kind: KIND.ashlar, rough: 0.92, soot: 0.3 }, STONE: Stone = { color: '#a59475', rough: 0.92, soot: 0.36 }, GUTTER: Stone = { color: '#3b3634', kind: KIND.paint, metal: 0.4, rough: 0.5 };
const DARK: Stone = { color: '#171513', kind: KIND.paint }, WOOD: Stone = { color: '#4b3a30', layer: LAYER.wood, rough: 0.8 }, DOOR: Stone = { color: '#35322f', kind: KIND.paint, metal: 0.45, rough: 0.55 }, PLAQUE: Stone = { color: '#3c3f3c', kind: KIND.bronze, metal: 0.5, rough: 0.5 };
type M4 = THREE.Matrix4;
/** rámce stěn hlavní lodi; u boků běží místní x podél −z (jih) a +z (sever) */
const W = at(0, 0, NAVE.z1), E = at(0, 0, NAVE.z0, Math.PI), S = at(NAVE.x, 0, 0, Math.PI / 2), N = at(-NAVE.x, 0, 0, -Math.PI / 2);
const FRAMES = { W, E, S, N };
const along = (wall: keyof typeof FRAMES, t: number): number => (wall === 'E' || wall === 'S' ? -t : t);

/** okno v hlubokém kamenném rozevření: nepravidelná šambrána v líci, šikmé ostění i parapet, olovo a pruty */
function lancet(m: Mason, f: M4, u: number, [, sill, w, apex]: readonly number[]): P2[] {
  const hs = apex - sill - gothicTop(w, 0.85), g = tr(f, u, sill), o = gothicArch(w, hs, 0.85, 8), deep = -0.95, sp = 0.27;
  m.reveal(g, o, 0, deep, JAMB, sp);
  const inner = o.map(([a, b]): P2 => [a * (w - 2 * sp) / w, Math.min(apex - sill - sp, Math.max(sp, b))]);
  m.panel(g, inner, deep + 0.01, GLASS);
  // kameny ostění lícují s omítkou, každý má jinou délku
  const n = 6;
  for (const e of [-1, 1]) for (let i = 0; i < n; i++) { const a = hs * i / n, b = hs * (i + 1) / n, t = 0.13 + 0.1 * Math.abs(Math.sin(i * 2.7 + e + u)); m.panel(g, e > 0 ? [[w / 2, a], [w / 2 + t, a], [w / 2 + t, b - 0.012], [w / 2, b - 0.012]] : [[-w / 2 - t, a], [-w / 2, a], [-w / 2, b - 0.012], [-w / 2 - t, b - 0.012]], 0.008, JAMB); }
  m.trim(g, o.slice(2), [[0, 0.009], [0.17, 0.009], [0.17, 0]], JAMB);
  m.fine(() => {
    const p = (x: number, y: number) => V(x, y, deep + 0.05).applyMatrix4(g), h = apex - sill - sp;
    m.rod(p(0, sp), p(0, h), 0.014, IRON, 5); for (let y = sp + 0.32; y < h - 0.2; y += 0.34) m.rod(p(-w / 2 + sp, y), p(w / 2 - sp, y), 0.012, IRON, 5);
  });
  return shift(o, u, sill);
}

/** kruhové okno s kružbou a šesticípou hvězdou ve skle */
function eye(m: Mason, f: M4, u: number, y: number): P2[] {
  const r = 0.92, o = ellipse(0, 0, r, r, 28), g = tr(f, u, y);
  m.reveal(g, o, 0, -0.95, JAMB, 0.3); m.panel(g, ellipse(0, 0, r - 0.3, r - 0.3, 28), -0.93, GLASS);
  m.trim(g, o, [[0, 0.009], [0.2, 0.009], [0.2, 0]], JAMB, true);
  m.fine(() => {
    const t = tr(g, 0, 0, -0.9); m.plate(t, ellipse(0, 0, 0.61, 0.61, 28), [ellipse(0, 0, 0.17, 0.17, 12), ...Array.from({ length: 6 }, (_, i) => { const a = Math.PI * (i / 3 + 1 / 6); return foil(0.39 * Math.cos(a), 0.39 * Math.sin(a), 0.165, 3, 4, a); })], -0.02, 0.03, IRON);
    star(m, tr(t, 0, 0, 0.0), 0.15, { ...GLASS, color: '#a98a45' }, 6, 0.58);
  });
  return shift(o, u, y);
}

/** opěrák: tělo, šikmá koruna z cihel s přesahem */
function buttress(m: Mason, [wall, t, y1, y0, d]: (typeof BUTTRESSES)[number]): void {
  const f = tr(FRAMES[wall], along(wall, t), 0), a = BUTTRESS_W / 2, foot = wall === 'E' ? -m.under : LOW - 0.1, P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(f), s = (y1 - y0) / d;
  const h0 = y0 - 0.09, h1 = y1 - 0.09;
  m.quad(P(-a, foot, d), P(a, foot, d), P(a, h0, d), P(-a, h0, d), PLASTER);
  m.quad(P(a, foot, d), P(a, foot, 0), P(a, h1, 0), P(a, h0, d), PLASTER); m.quad(P(-a, foot, 0), P(-a, foot, d), P(-a, h0, d), P(-a, h1, 0), PLASTER);
  const e = a + 0.07, q = d + 0.13, yq = y1 - s * q, k = 0.1;
  m.quad(P(-e, yq, q), P(e, yq, q), P(e, y1, 0), P(-e, y1, 0), CAP); m.quad(P(-e, yq - k, q), P(e, yq - k, q), P(e, yq, q), P(-e, yq, q), CAP);
  m.quad(P(e, yq - k, q), P(e, y1 - k, 0), P(e, y1, 0), P(e, yq, q), CAP); m.quad(P(-e, y1 - k, 0), P(-e, yq - k, q), P(-e, yq, q), P(-e, y1, 0), CAP); m.quad(P(-e, yq - k, q), P(-e, y1 - k, 0), P(e, y1 - k, 0), P(e, yq - k, q), CAP);
  m.fine(() => { for (let i = 1; i < 7; i++) { const z = q * i / 7, y = y1 - s * z; m.rod(P(-e, y, z), P(e, y, z), 0.014, CAP, 4); } if (wall === 'E') block(m, f, -a - 0.12, a + 0.12, h0 - 0.22, h0 - 0.05, 0, d + 0.12, STONE); });
  if (wall === 'W') m.fine(() => { block(m, tr(f, 0, 0, d), -0.24, 0.24, 4.95, 5.4, 0, 0.04, STONE); });
}

/** kovaná kotva ve tvaru kříže */
const anchor = (m: Mason, f: M4, x: number, y: number, h = 0.8): void => { const p = (a: number, b: number) => V(x + a, y + b, 0.05).applyMatrix4(f); m.rod(p(0, -h / 2), p(0, h / 2), 0.028, IRON, 5); m.rod(p(-0.16, -h * 0.1), p(0.16, h * 0.1), 0.024, IRON, 5); m.rod(p(0.16, -h * 0.1), p(-0.16, h * 0.1), 0.024, IRON, 5); };
/** cihelná krycí hrana podél lomené čáry s vyčnívajícími vazáky */
function coping(m: Mason, f: M4, path: P2[], t: number): void {
  m.trim(f, path, [[-0.09, 0], [-0.09, 0.07], [0.07, 0.07], [0.07, -t - 0.05], [-0.02, -t - 0.05]], SOOT);
  m.fine(() => { for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i - 1], [bx, by] = path[i], l = Math.hypot(bx - ax, by - ay), n = Math.round(l / 0.17); if (Math.abs(by - ay) < 0.05 || Math.abs(bx - ax) < 0.05) continue;
    for (let k = 0; k < n; k++) { const c = (k + 0.5) / n, x = ax + (bx - ax) * c, y = ay + (by - ay) * c; block(m, f, x - 0.1, x + 0.1, y - 0.04, y + 0.035, 0, 0.11, SOOT); }
  } });
}

/** západní štít: tlustá cihelná deska, lizény, ustoupená pole s římsičkami a špičaté zuby */
function west(m: Mason): void {
  const f = tr(W, 0, 0, 0.05), out = westGable(), t = 0.56, { half, pitch, peaks, drop, w } = TEETH, e0 = NAVE.eaves;
  m.mesh(new THREE.ExtrudeGeometry(new THREE.Shape(out.map(([x, y]) => new THREE.Vector2(x, y))), { depth: t, bevelEnabled: false }), tr(f, 0, 0, -t), FIELD);
  for (const s of [-1, 1]) for (let i = 0; i < peaks.length; i++) {
    const xo = half - i * pitch, y = peaks[i], xs = (a: number, b: number): [number, number] => (s > 0 ? [a, b] : [-b, -a]);
    // líc zubu a lizéna pod ním
    const face: P2[] = [[xo - w, y - drop - 0.32], [xo, y - drop - 0.32], [xo, y - TEETH.shoulder], [xo - w, y]];
    m.plate(f, s > 0 ? face : face.map(([a, b]): P2 => [-a, b]).reverse(), [], 0, 0.11, BRICK); m.reveal(f, s > 0 ? [...face].reverse() : face, 0.11, 0, BRICK);
    const [a, b] = xs(xo - 0.24, xo); block(m, f, a, b, e0, y - drop - 0.32, 0, 0.11, BRICK);
    // římsička nad polem
    const [c, d] = xs(xo - pitch, xo - 0.24), yl = y - drop - 0.3; block(m, f, c, d, yl, yl + 0.1, 0, 0.14, SOOT); block(m, f, c, d, yl - 0.09, yl, 0, 0.07, SOOT);
    coping(m, f, s > 0 ? [[xo, y - TEETH.shoulder], [xo - w, y]] : [[-xo + w, y], [-xo, y - TEETH.shoulder]], t);
    coping(m, f, s > 0 ? [[xo - w, y - drop], [xo - pitch, y - drop]] : [[-xo + pitch, y - drop], [-xo + w, y - drop]], t);
    m.fine(() => { for (let k = 0; k < 3 + i; k++) { const [g, h] = xs(xo - 0.68, xo - 0.55), v = e0 + 0.75 + k * 1.65 + (i % 2) * 0.55; if (v < yl - 0.5) block(m, f, g, h, v, v + 0.13, -0.02, 0.006, DARK); } });
  }
  block(m, f, -TEETH.mid, TEETH.mid, 17.1, TEETH.midShoulder, 0, 0.12, BRICK); m.plate(f, [[-TEETH.mid, TEETH.midShoulder], [TEETH.mid, TEETH.midShoulder], [0, TEETH.top]], [], 0, 0.12, BRICK);
  for (const x of [-0.42, 0.18]) block(m, f, x, x + 0.24, e0, 17.1, 0, 0.11, BRICK);
  coping(m, f, [[TEETH.mid, TEETH.midShoulder], [0, TEETH.top - 0.03], [-TEETH.mid, TEETH.midShoulder]], t);
  // šikmá cihelná římsa v patě
  block(m, f, -half - 0.08, half + 0.08, e0 - 0.3, e0 - 0.06, -0.1, 0.06, SOOT);
  { const P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(f), h = half + 0.1; m.quad(P(-h, e0 + 0.02, 0.24), P(h, e0 + 0.02, 0.24), P(h, e0 + 0.24, 0.1), P(-h, e0 + 0.24, 0.1), SOOT); block(m, f, -h, h, e0 - 0.08, e0 + 0.02, 0, 0.24, SOOT); }
  m.fine(() => { for (let x = -half; x < half; x += 0.16) block(m, f, x, x + 0.12, e0 - 0.16, e0 - 0.08, 0, 0.17, SOOT); for (const s of [-1, 1]) for (const [x, y] of [[5.2, 10.7], [4.2, 12.4], [3.2, 14.1], [2.2, 15.7]]) anchor(m, f, s * x, y, 0.7); });
}

/** východní štít: pět lomených slepých polí mezi lizénami, okénka a dvířka na půdu */
function east(m: Mason): void {
  const f = tr(E, 0, 0, 0.05), { half, top } = EAST, e0 = NAVE.eaves, t = 0.5, holes: P2[][] = [], arches = [[0, 1.62, 16.8], [-1.95, 1.42, 14.15], [1.95, 1.42, 14.15], [-3.78, 1.36, 11.75], [3.78, 1.36, 11.75]] as const;
  for (const [u, w, apex] of arches) {
    const hs = apex - e0 - 0.3 - gothicTop(w, 0.8), o = gothicArch(w, hs, 0.8, 8), g = tr(f, u, e0 + 0.3); holes.push(shift(o, u, e0 + 0.3));
    m.reveal(g, o, 0, -0.2, BRICK); m.trim(g, o.slice(1), [[0, 0], [0, 0.05], [0.13, 0.05], [0.13, 0]], SOOT);
  }
  m.wall(f, [[-half, e0], [half, e0], [0, top]], holes, BRICK);
  // dno polí s otvory
  const openings: [number, number, number, number][] = [[-3.72, 9.75, 0.56, 1.3], [3.72, 9.75, 0.56, 1.3], [0, 13, 0.52, 1.35]], inner = openings.map(([u, y, w, h]) => { const o = gothicArch(w, h - gothicTop(w, 0.8), 0.8, 6), g = tr(f, u, y, -0.2); m.reveal(g, o, 0, -0.35, SOOT); m.panel(g, o, -0.34, DARK); m.fine(() => { for (let v = 0.12; v < h - 0.3; v += 0.14) block(m, g, -w / 2, w / 2, v, v + 0.03, -0.3, -0.16, WOOD); }); return shift(o, u, y); });
  m.wall(f, [[-half + 0.2, e0], [half - 0.2, e0], [0, top - 0.32]], inner, FIELD, -0.2);
  for (const u of [-0.96, 0.96, -2.8, 2.8]) for (const e of [-0.08, 0.08]) block(m, f, u + e - 0.05, u + e + 0.05, e0 + 0.2, (Math.abs(u) < 1 ? 15.4 : 12.4), 0, 0.09, SOOT);
  // dvířka na půdu nad žebříkem
  { const u = -1.25, g = tr(f, u, e0 - 0.05), o = gothicArch(0.86, 1.55, 0.8, 6); m.reveal(g, o, 0.07, -0.12, SOOT); m.panel(g, o, 0.02, WOOD); m.trim(g, o.slice(1), [[0, 0], [0, 0.09], [0.14, 0.09], [0.14, 0]], SOOT); }
  coping(m, f, [[half, e0], [0, top], [-half, e0]], t);
  const P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(f), back = [P(half, e0, -t), P(-half, e0, -t), P(0, top, -t)]; m.tri(back[0], back[1], back[2], BRICK);
  for (const s of [-1, 1]) { const q = [P(s * half, e0, 0), P(s * half, e0, -t), P(0, top, -t), P(0, top, 0)]; if (s > 0) m.quad(q[0], q[1], q[2], q[3], SOOT); else m.quad(q[3], q[2], q[1], q[0], SOOT); }
  for (const [a, b] of [[-half - 0.08, -1.8], [-0.7, half + 0.08]]) { m.quad(P(a, e0 + 0.02, 0.26), P(b, e0 + 0.02, 0.26), P(b, e0 + 0.28, 0), P(a, e0 + 0.28, 0), SOOT); block(m, f, a, b, e0 - 0.08, e0 + 0.02, 0, 0.26, SOOT); block(m, f, a, b, e0 - 0.22, e0 - 0.08, 0, 0.12, SOOT); }
  m.fine(() => {
    for (const s of [-1, 1]) for (const [x, y] of [[4.8, 10.7], [2.95, 13.6], [1.1, 16.5]]) anchor(m, f, s * x, y);
    // stupačky k půdním dvířkům
    for (let y = 3.7; y < 11.2; y += 0.36) { const q = (a: number, z: number) => V(-0.62 + a, y, z).applyMatrix4(E); m.rod(q(-0.17, 0), q(-0.17, 0.2), 0.012, IRON, 4); m.rod(q(0.17, 0), q(0.17, 0.2), 0.012, IRON, 4); m.rod(q(-0.17, 0.2), q(0.17, 0.2), 0.012, IRON, 4); }
  });
}

/** okapový svod s objímkami */
export function pipe(m: Mason, x: number, z: number, y0: number, y1: number, r = 0.075): void { m.rod(V(x, y0, z), V(x, y1, z), r, GUTTER, 8); m.loft(x, z, [[r, y1 - 0.02], [r * 2, y1 + 0.2], [r * 2, y1 + 0.32]], 8, GUTTER); m.fine(() => { for (let y = y0 + 0.4; y < y1; y += 1.9) m.rod(V(x, y, z), V(x, y + 0.06, z), r + 0.018, GUTTER, 8); }); }

/** prejzová plocha: líc, tloušťka u okapu a konce prejzů */
export function tiled(m: Mason, q: P3[], s: Stone, eave: [number, number], tails = true): void {
  const v = q.map(([a, b, c]) => V(a, b, c)); for (let i = 2; i < v.length; i++) m.tri(v[0], v[i - 1], v[i], s);
  const a = v[eave[0]], b = v[eave[1]], d = V(0, -0.09, 0); m.quad(b, a, a.clone().add(d), b.clone().add(d), RIDGE); m.quad(a, b, b.clone().add(d), a.clone().add(d), RIDGE);
  if (!tails) return;
  const up = v[(eave[1] + 1) % v.length].clone().sub(b), l = a.distanceTo(b), n = Math.round(l / 0.23); up.addScaledVector(b.clone().sub(a).normalize(), -up.dot(b.clone().sub(a).normalize())).normalize();
  m.fine(() => { for (let i = 0; i < n; i++) { const p = a.clone().lerp(b, (i + 0.5) / n); m.rod(p.clone().addScaledVector(up, -0.05), p.clone().addScaledVector(up, 0.4), 0.075, s, 6); } });
}

/** pultový vikýř vytažený ze střešní plochy; `f` stojí patou na střeše, z ven, `rise` stoupání střechy na metr */
export function shed(m: Mason, f: M4, w: number, h: number, rise: number, roof: Stone, glazed = false): void {
  const a = w / 2, back = h / rise, P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(f), lip = 0.16, far = back * (glazed ? 1.4 : 2.1), yFar = far * rise;
  m.wall(f, slab(w, -0.1, h), [slab(w - 0.24, 0.1, h - 0.1)], WOOD); m.panel(f, slab(w - 0.24, 0.1, h - 0.1), -0.08, glazed ? GLASS : DARK); m.reveal(f, slab(w - 0.24, 0.1, h - 0.1), 0, -0.08, WOOD);
  for (const e of [-1, 1]) { const t = [P(e * a, -0.1, 0), P(e * a, h, 0), P(e * a, yFar, -far)]; if (e < 0) m.tri(t[0], t[1], t[2], WOOD); else m.tri(t[0], t[2], t[1], WOOD); }
  const o = a + 0.14, k = (yFar - h) / far, q: P3[] = [[-o, h - k * lip + 0.05, lip], [o, h - k * lip + 0.05, lip], [o * 0.92, yFar + 0.05, -far], [-o * 0.92, yFar + 0.05, -far]].map(([x, y, z]): P3 => { const p = P(x, y, z); return [p.x, p.y, p.z]; });
  tiled(m, q, roof, [0, 1]);
  for (const e of [-1, 1]) m.rod(P(e * o, h - k * lip + 0.03, lip), P(e * o * 0.92, yFar + 0.03, -far), 0.05, WOOD, 5);
  m.fine(() => { if (glazed) for (let i = 1; i < 4; i++) block(m, f, -a + w * i / 4 - 0.02, -a + w * i / 4 + 0.02, 0.1, h - 0.1, -0.08, 0, WOOD); else for (let y = 0.16; y < h - 0.12; y += 0.09) block(m, f, -a + 0.12, a - 0.12, y, y + 0.025, -0.07, -0.02, WOOD); });
}

function roof(m: Mason): void {
  const { x, z0, z1, eaves, ridge } = NAVE, a = z0 + 0.42, b = z1 - 0.5, o = x + 0.24, rise = (ridge - eaves + 0.22) / o, y0 = eaves - 0.22;
  tiled(m, [[o, y0, b], [o, y0, a], [0, ridge, a], [0, ridge, b]], TILES, [0, 1]); tiled(m, [[-o, y0, a], [-o, y0, b], [0, ridge, b], [0, ridge, a]], TILES, [0, 1]);
  m.rod(V(0, ridge - 0.02, a), V(0, ridge - 0.02, b), 0.13, RIDGE, 8);
  for (const s of [-1, 1]) {
    m.rod(V(s * (o + 0.07), y0 - 0.1, z0 + 0.1), V(s * (o + 0.07), y0 - 0.14, z1 - 0.1), 0.085, GUTTER, 8);
    m.box(s * (x + 0.1), (z0 + z1) / 2, 0.24, z1 - z0 - 0.1, y0 - 0.12, y0 - 0.02, WOOD);
    for (const z of [z0 + 0.3, z1 - 0.32]) { m.rod(V(s * (o + 0.05), y0 - 0.15, z), V(s * (x + 0.12), y0 - 0.55, z), 0.07, GUTTER, 7); pipe(m, s * (x + 0.12), z, 4.15, y0 - 0.55); }
    m.fine(() => {
      // sněhové zachytávače, háky žlabu a hromosvody
      const r = (h: number) => s * (o - (h - y0) / rise);
      for (const d of [0.12, 0.28]) m.rod(V(r(y0 + 1) + s * 0.1, y0 + 1 + d, a + 0.2), V(r(y0 + 1) + s * 0.1, y0 + 1 + d, b - 0.2), 0.014, IRON, 4);
      for (let z = a + 0.5; z < b; z += 0.9) { m.rod(V(r(y0 + 1), y0 + 1, z), V(r(y0 + 1) + s * 0.1, y0 + 1.32, z), 0.014, IRON, 4); m.rod(V(s * x, y0 - 0.5, z), V(s * (o + 0.05), y0 - 0.2, z), 0.012, IRON, 4); }
    });
  }
  m.fine(() => { for (const z of [-7.2, -3, 2.2, 5.6]) m.rod(V(0, ridge, z), V(0, ridge + 1.15, z), 0.012, IRON, 4); for (let z = a + 0.4; z < b; z += 0.38) m.rod(V(0, ridge - 0.02, z), V(0, ridge - 0.02, z + 0.05), 0.145, RIDGE, 8); });
  for (const [s, z, y] of DORMERS) shed(m, at(s * (o - (y - y0) / rise), y, z, s * Math.PI / 2), 0.92, 0.62, rise, TILES);
}

/** otvor přístavku: rozevřené ostění, výplň a případná mříž */
function opening(m: Mason, f: M4, u: number, o: P2[], y: number, depth: number, fill: Stone, grille = false, stone: Stone = LIME): P2[] {
  const g = tr(f, u, y), xs = o.map((p) => p[0]), ys = o.map((p) => p[1]), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys);
  m.reveal(g, o, 0, -depth, stone); m.panel(g, o, -depth + 0.01, fill);
  if (grille) m.fine(() => { const p = (a: number, b: number) => V(a, b, -depth * 0.45).applyMatrix4(g), n = Math.round(w / 0.16); for (let i = 1; i < n; i++) { const x = -w / 2 + w * i / n; m.rod(p(x, 0), p(x, h * (1 - 0.35 * Math.abs(2 * x / w) ** 2)), 0.013, IRON, 4); } for (let v = 0.22; v < h * 0.8; v += 0.3) m.rod(p(-w / 2, v), p(w / 2, v), 0.012, IRON, 4); });
  return shift(o, u, y);
}
/** okované dveře s pásy a nýty */
function door(m: Mason, f: M4, u: number, y: number, o: P2[], w: number, h: number): P2[] {
  const g = tr(f, u, y, -0.28), r = opening(m, f, u, o, y, 0.3, DOOR, false, JAMB);
  m.trim(tr(f, u, y), o.slice(1), [[0, 0], [0, 0.03], [0.14, 0.03], [0.14, 0]], JAMB);
  m.fine(() => { const l = V(0, 0, 0); for (let k = -4; k <= 9; k++) for (const e of [-1, 1]) { const y0 = k * 0.26; for (const [a, b] of [[-w / 2, w / 2]]) { const p = l.clone().set(a, e > 0 ? y0 : y0 + w, 0.015), q = V(b, e > 0 ? y0 + w : y0, 0.015); if (p.y < 0.05 || q.y < 0.05 || Math.max(p.y, q.y) > h * 0.82) continue; m.rod(p.applyMatrix4(g), q.applyMatrix4(g), 0.013, IRON, 4); } } m.ball(...V(w * 0.32, 1.02, 0.05).applyMatrix4(g).toArray(), 0.045, IRON, 8); });
  return r;
}

function annex(m: Mason): void {
  // obvod obíhá proti směru hodin při pohledu shora od severu; ven je vlevo od směru chůze
  const n = ANNEX.length, U = -m.under;
  for (let i = 0; i < n; i++) {
    const [ax, az] = ANNEX[i], [bx, bz] = ANNEX[(i + 1) % n], len = Math.hypot(bx - ax, bz - az), nx = (bz - az) / len, nz = -(bx - ax) / len, f = at((ax + bx) / 2, 0, (az + bz) / 2, Math.atan2(nx, nz)), holes: P2[][] = [];
    // místní poloha bodu (x, z) podél stěny
    const u = (x: number, z: number): number => (x - (ax + bx) / 2) * nz - (z - (az + bz) / 2) * nx;
    const rectw = (w: number, y0: number, y1: number): P2[] => slab(w, 0, y1 - y0);
    if (i === 7) { // Maiselova ulice: tři obdélná okna
      for (const x of [-5.6, -2.7, 0.7]) { const z = 9.46 + (x + 7.99) * 0.1183; holes.push(opening(m, f, u(x, z), rectw(0.72, 1.05, 2.2), 1.05, 0.3, DARK, true, JAMB)); m.fine(() => block(m, f, u(x, z) - 0.48, u(x, z) + 0.48, 0.9, 1.05, 0, 0.05, STONE)); }
      m.fine(() => { block(m, f, u(2.1, 10.65) - 0.2, u(2.1, 10.65) + 0.2, 1.2, 1.75, 0, 0.05, PLAQUE); block(m, f, u(2.6, 10.71) - 0.24, u(2.6, 10.71) + 0.24, 0.85, 1.7, 0, 0.03, STONE); });
    } else if (i === 8) holes.push(opening(m, f, u(-8.57, 9.16), roundArch(0.86, 0.85, 10), 0.75, 0.32, DARK, true, JAMB));
    else if (i === 6) { // jihozápadní štít: lomené okno a prázdné pamětní desky
      holes.push(opening(m, f, u(7.35, 11.34), gothicArch(0.78, 1.0, 0.95, 7), 0.95, 0.5, GLASS, true, LIME));
      m.fine(() => { const g = tr(f, u(9.0, 11.68), 0); block(m, g, -0.36, 0.36, 1.75, 2.75, 0, 0.05, PLAQUE); block(m, g, 0.5, 0.82, 2.25, 2.7, 0, 0.05, PLAQUE); block(m, g, 0.02, 0.3, 1, 1.55, 0, 0.05, PLAQUE); });
    } else if (i === 5) { // Červená ulice: dveře pro návštěvníky a malá okénka
      holes.push(door(m, f, u(10.23, 9.35), -0.12, roundArch(1.02, 1.78, 12, 0.9), 1.02, 2.2));
      for (const z of [-7, -2.2, 1.5, 5]) holes.push(opening(m, f, u(10.22, z), rectw(0.42, 1.1, 1.7), 1.1, 0.4, DARK, true));
    } else if (i === 4) { // schodiště od Pařížské: okované dveře pod kamenným obloukem
      holes.push(door(m, f, u(8.1, -9.78), -0.1, roundArch(1.1, 1.55, 14), 1.1, 2.1)); holes.push(opening(m, f, u(7.1, -9.63), rectw(0.5, 2.25, 2.72), 2.25, 0.4, DARK, true));
      const g = tr(f, u(8.1, -9.78), -0.1); m.trim(g, roundArch(1.38, 1.55, 14).slice(2), [[0, 0], [0, 0.13], [0.09, 0.15], [0.09, 0]], STONE);
    } else if (i === 0 || i === 10) holes.push(opening(m, f, 0, rectw(0.6, 1.2, 1.9), 1.2, 0.35, DARK, true));
    // vlhký pruh u země; stěny s dveřmi ho nemají, otvory by přetínaly jeho hranu
    const foot = i === 4 || i === 5 ? U : 0.22;
    m.wall(f, [[-len / 2, foot], [len / 2, foot], [len / 2, LOW + 0.03], [-len / 2, LOW + 0.03]], holes, LIME);
    if (foot > U) m.wall(f, [[-len / 2, U], [len / 2, U], [len / 2, foot], [-len / 2, foot]], [], DAMP);
  }
  for (const g of ANNEX_GABLES) for (let i = 2; i < g.length; i++) { const v = [g[0], g[i - 1], g[i]].map(([a, b, c]) => V(a, b, c)); m.tri(v[0], v[1], v[2], LIME); m.tri(v[0], v[2], v[1], LIME); }
  ANNEX_ROOFS.forEach((q) => {
    // okap = strana s nejnižším průměrem
    let best = 0, low = 99; q.forEach((p, i) => { const r = q[(i + 1) % q.length], h = p[1] + r[1]; if (h < low - 1e-6) { low = h; best = i; } });
    tiled(m, q, NEW, [best, (best + 1) % q.length]);
    const a = q[best], b = q[(best + 1) % q.length]; m.rod(V(a[0], a[1] - 0.13, a[2]), V(b[0], b[1] - 0.13, b[2]), 0.07, GUTTER, 7);
  });
  // nároží, hřeben štítu a svody
  m.rod(V(5.95, 4.36, 7), V(6.1, 4.46, 11.45), 0.11, NEW, 7); m.rod(V(5.95, 4.38, 7), V(3.4, LOW + 0.02, 11.05), 0.09, NEW, 7);
  coping(m, at(5.6, 0, -9.4, Math.PI + 0.1508), [[0, 4.5], [-4.7, LOW + 0.06]], 0.3);
  pipe(m, 3.25, 11.0, -0.1, 2.62, 0.065); pipe(m, 10.42, 11.6, -0.1, 2.66, 0.065); pipe(m, 10.42, -9.95, -0.1, 2.66, 0.065); pipe(m, -0.3, -12.2, -0.1, 2.6, 0.06);
  // nárazník na rohu Červené
  m.loft(10.15, 11.95, [[0.42, -0.4], [0.34, 0.5], [0.24, 0.72], [0.02, 0.8]], 9, STONE);
  // vikýře jižní střechy přístavku: nízký větrací a prosklený
  const slope = (4.4 - LOW) / 4.55, top = (x: number): number => LOW + (10.48 - x) * slope;
  shed(m, at(8.6, top(8.6), 7.6, Math.PI / 2), 1.5, 0.34, slope, NEW); shed(m, at(8.7, top(8.7), -6.2, Math.PI / 2), 1.0, 0.34, slope, NEW); shed(m, at(8.5, top(8.5), -3, Math.PI / 2), 1.7, 0.85, slope, NEW, true);
}

export function staronova(m: Mason): void {
  const { x, z0, z1, eaves } = NAVE, mid = (z0 + z1) / 2, half = (z1 - z0) / 2;
  const wall = (f: M4, a: number, b: number, y0: number, holes: P2[][]): void => m.wall(f, [[a, y0], [b, y0], [b, eaves], [a, eaves]], holes, PLASTER);
  wall(W, -x, x, 2.7, WEST_WINDOWS.map((w) => lancet(m, W, w[0], w)));
  wall(E, -x, x, -m.under, EYES.map(([u, y]) => eye(m, E, -u, y)));
  wall(S, -z1, -z0, 2.7, SIDE_WINDOWS.map((w) => lancet(m, S, -w[0], w))); wall(N, z0, z1, 2.7, SIDE_WINDOWS.map((w) => lancet(m, N, w[0], w)));
  m.box(0, mid, 2 * x - 2.4, 2 * half - 2.4, 0, eaves, DARK);
  for (const b of BUTTRESSES) buttress(m, b);
  west(m); east(m); roof(m); annex(m);
}
