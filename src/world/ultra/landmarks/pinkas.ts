// Pinkasova synagoga v Ultra (1535, přestavby kolem roku 1625): štít s gotickým výklenkem, renesanční sdružená okna v kamenných rámech,
// dřevěné vikýře, štít k Široké se stupňovitým opěrákem a lomená okna ke hřbitovu. Půdorys, střechy a výšky sdílí s běžným modelem
// (josefovPlan.ts), členění je z fotografií. Vnitřek ani jména obětí na stěnách model neukazuje; strana ke hřbitovu je odhad.
import * as THREE from 'three';
import { edges, roofAt, PINKAS, type Edge, type Mass } from '../../josefovPlan';
import { COPPER, GLASS, IRON, window } from './gothic';
import { KIND, LAYER, at, gothicTop, roundArch, shift, type Mason, type P2, type Stone } from './mason';
import { METAL, edgeFrame, extrude, roofOf, wallOf } from './josefov';
import { V, block, tr } from './palace';
import { pipe } from './staronova';

const WALL: Stone = { color: '#dcc6b0', layer: LAYER.stucco, rough: 0.94, soot: 0.12 }, STONE: Stone = { color: '#837a6b', rough: 0.9, soot: 0.36 }, SLAB: Stone = { color: '#9c917b', rough: 0.92, soot: 0.3 }, LIGHT: Stone = { color: '#cfc3ae', rough: 0.9, soot: 0.2 };
const TILES: Stone = { color: '#b05d3b', layer: LAYER.tile, rough: 0.85 }, WOOD: Stone = { color: '#6b3f2b', layer: LAYER.wood, rough: 0.72 }, DARK: Stone = { color: '#201d1b', kind: KIND.paint };
const FOOT = -1.2, LOW = 3.4;
type M4 = THREE.Matrix4;

/** renesanční sdružené okno: kamenný rám s krajními pilastry, dvěma oblouky na sloupku a římsou; vrátí otvor pro stěnu */
function pair(m: Mason, f: M4, u: number, y: number, w: number, h: number, n = 2): P2[] {
  const g = tr(f, u, y), a = w / 2, side = 0.26, mid = 0.2, pw = (w - 2 * side - (n - 1) * mid) / n, top = h - 0.42, hs = top - pw / 2, arches = Array.from({ length: n }, (_, i) => shift(roundArch(pw, hs, 12), (i - (n - 1) / 2) * (pw + mid), 0));
  m.plate(g, [[-a, -0.16], [a, -0.16], [a, h - 0.1], [-a, h - 0.1]], arches, -0.32, 0.07, STONE); m.reveal(g, [[a, -0.16], [-a, -0.16], [-a, h - 0.1], [a, h - 0.1]], 0.07, 0, STONE); extrude(m, g, [[-a, -0.16], [a, -0.16], [a, h - 0.1], [-a, h - 0.1]], arches, 0, 0.069, STONE);
  arches.forEach((o, i) => { const c = (i - (n - 1) / 2) * (pw + mid), q = tr(g, c, 0), P = (x: number, v: number) => V(x, v, -0.2).applyMatrix4(q);
    m.panel(g, o, -0.3, GLASS); m.trim(g, o.slice(2, -1), [[0.02, 0.07], [0.02, 0.11], [0.1, 0.11], [0.13, 0.07]], STONE); for (const e of [-1, 1]) block(m, q, e > 0 ? pw / 2 - 0.02 : -pw / 2 - mid / 2, e > 0 ? pw / 2 + mid / 2 : -pw / 2 + 0.02, hs - 0.1, hs + 0.02, 0.07, 0.13, STONE);
    m.fine(() => { const k = Math.round(pw / 0.16); for (let j = 1; j < k; j++) { const x = -pw / 2 + pw * j / k; m.rod(P(x, 0), P(x, hs), 0.012, IRON, 4); } for (let v = 0.16; v <= hs; v += 0.17) m.rod(P(-pw / 2, v), P(pw / 2, v), 0.012, IRON, 4);
      for (let j = 1; j < 6; j++) { const c1 = Math.PI * j / 6; m.rod(P(0, hs), P(Math.cos(c1) * pw / 2, hs + Math.sin(c1) * pw / 2), 0.01, IRON, 4); } }); });
  for (const e of [-1, 1]) { const x0 = e > 0 ? a - 0.17 : -a + 0.02, x1 = e > 0 ? a - 0.02 : -a + 0.17; block(m, g, x0, x1, 0, top, 0.07, 0.12, STONE); block(m, g, x0 - 0.02, x1 + 0.02, top - 0.12, top, 0.07, 0.16, STONE); }
  // terče v cviklech, římsa a parapet
  m.fine(() => { for (let i = 0; i <= n; i++) { const p = V((i - n / 2) * (pw + mid) * (i === 0 || i === n ? 0.985 : 1), top - 0.13, 0.08).applyMatrix4(g); if (i && i < n) m.ball(p.x, p.y, p.z, 0.07, STONE, 8); } });
  m.trim(g, [[a + 0.02, h - 0.3], [-a - 0.02, h - 0.3]], [[0, 0], [0, 0.09], [0.1, 0.1], [0.18, 0.18], [0.26, 0.24], [0.3, 0.24], [0.32, 0]], STONE); m.trim(g, [[a + 0.04, -0.2], [-a - 0.04, -0.2]], [[0, 0], [0.02, 0.1], [0.1, 0.13], [0.14, 0.07], [0.14, 0]], STONE);
  return [[u - a, y - 0.16], [u + a, y - 0.16], [u + a, y + h - 0.1], [u - a, y + h - 0.1]];
}
/** přízemní okno s mříží */
function cellar(m: Mason, f: M4, u: number, y: number, w: number, h: number): P2[] {
  const g = tr(f, u, y), o: P2[] = [[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]]; m.reveal(g, o, 0, -0.3, STONE); m.panel(g, o, -0.28, DARK); m.trim(g, o, [[0, 0], [0, 0.05], [0.13, 0.05], [0.14, 0]], STONE, true); block(m, g, -0.06, 0.06, 0, h, -0.28, 0.03, STONE);
  m.fine(() => { const P = (a: number, v: number) => V(a, v, -0.1).applyMatrix4(g); for (let v = 0.15; v < h; v += 0.17) m.rod(P(-w / 2, v), P(w / 2, v), 0.012, IRON, 4); for (let a = -w / 2 + 0.14; a < w / 2; a += 0.15) m.rod(P(a, 0), P(a, h), 0.012, IRON, 4); }); return shift(o, u, y);
}
/** vikýř s valbovou stříškou; čelo 0,45 m za lícem stěny */
function dormer(m: Mason, f: M4, u: number, w: number, s: Stone, y = 12.75): void {
  const h = 1.7, back = 2.4, d = 0.4, a = w / 2, g = tr(f, u, y, -d), n = w > 2 ? 2 : 1, pw = n > 1 ? 0.75 : w - 0.62, holes = Array.from({ length: n }, (_, i): P2[] => { const c = (i - (n - 1) / 2) * 1.5; return [[c - pw / 2, 0.42], [c + pw / 2, 0.42], [c + pw / 2, 1.5], [c - pw / 2, 1.5]]; });
  const P = (x: number, v: number, z: number) => V(x, v, z).applyMatrix4(g); m.wall(g, [[-a, -0.4], [a, -0.4], [a, h], [-a, h]], holes, s); m.quad(P(a, -0.4, 0), P(a, -0.4, -back), P(a, h, -back), P(a, h, 0), s); m.quad(P(-a, -0.4, -back), P(-a, -0.4, 0), P(-a, h, 0), P(-a, h, -back), s);
  for (const o of holes) { const c = (o[0][0] + o[1][0]) / 2; m.reveal(g, o, 0, -0.12, WOOD); m.panel(g, o, -0.1, GLASS); m.trim(g, o, [[0, 0], [0, 0.04], [0.09, 0.04], [0.09, 0]], WOOD, true); block(m, g, c - 0.03, c + 0.03, 0.42, 1.5, -0.1, -0.03, WOOD); m.fine(() => { for (const v of [0.78, 1.14]) block(m, g, c - pw / 2, c + pw / 2, v - 0.02, v + 0.02, -0.1, -0.04, WOOD); }); }
  if (s === WOOD) m.fine(() => { for (let x = -a + 0.15; x < a; x += 0.15) if (!holes.some((o) => x > o[0][0] - 0.1 && x < o[1][0] + 0.1)) block(m, g, x - 0.008, x + 0.008, -0.2, h, 0, 0.012, DARK); });
  const q = (x: number, z: number): number[] => { const v = P(x, 0, z); return [v.x, v.z]; }, [A, B, C, D] = [q(-a, 0), q(a, 0), q(a, -back), q(-a, -back)], y1 = y + h + 0.1;
  const mass: Mass = { p: [...A, ...B, ...C, ...D], roof: [[A[0], A[1], B[0], B[1], y1, 0.55], [B[0], B[1], C[0], C[1], y1, 0.62], [D[0], D[1], A[0], A[1], y1, 0.62]] }; roofOf(m, mass, TILES, -Infinity, 0.34, Infinity, false);
}
/** háky pod okapem */
const hooks = (m: Mason, f: M4, xs: number[], y: number): void => m.fine(() => { for (const x of xs) { const p = (z: number, v: number) => V(x, v, z).applyMatrix4(f); m.rod(p(0, y - 0.42), p(0.42, y - 0.3), 0.016, IRON, 4); m.rod(p(0.42, y - 0.3), p(0.36, y - 0.12), 0.016, IRON, 4); m.rod(p(0, y - 0.12), p(0.42, y - 0.3), 0.012, IRON, 4); } });

/** západní průčelí: křídlo s okny a štít lodi s výklenkem; místní x = z */
function west(m: Mason): void {
  const X = -10.98, f = at(X, 0, 0, -Math.PI / 2), Z = (u: number) => 11.2 - u, holes: P2[][] = [], peak: P2 = [-5.35, 0]; peak[1] = roofAt(PINKAS.nave, -10.95, peak[0]);
  for (let z = -8; z < -3; z += 0.05) { const y = roofAt(PINKAS.nave, -10.95, z); if (y > peak[1]) { peak[0] = z; peak[1] = y; } }
  holes.push(pair(m, f, Z(7.2), 8.3, 2.9, 2.8), pair(m, f, Z(10.7), 8.4, 2.5, 2.6), cellar(m, f, Z(7.2), 5.7, 1.7, 1), cellar(m, f, Z(10.7), 5.7, 1.7, 1));
  // gotický výklenek s trojdílným oknem
  { const c = Z(17.1), w = 2.3, y = 6.15, hs = 4.3, o = roundArch(w, hs, 14, 0.95), g = tr(f, c, y); holes.push(shift(o, c, y)); m.reveal(g, o, 0, -0.55, WALL, 0.12);
    const ww = 1.25, wh = 4.55 - gothicTop(ww, 0.95), hole = window(m, tr(g, 0, 0, -0.55), 0, 0.35, ww, wh, LIGHT, { depth: 0.35, splay: 0.12, lights: 3, bars: 9 }); m.wall(g, o, [hole], WALL, -0.55); m.quad(...([[-w / 2, 0, 0], [w / 2, 0, 0], [w / 2, 0.16, -0.55], [-w / 2, 0.16, -0.55]] as const).map(([a, b, d]) => V(a, b, d).applyMatrix4(g)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3], SLAB); }
  { const c = Z(17.1), o = roundArch(0.5, 1.15, 8), g = tr(f, c, 13.6); holes.push(shift(o, c, 13.6)); m.reveal(g, o, 0, -0.3, WALL, 0.05); m.panel(g, o, -0.28, GLASS); block(m, g, -0.36, 0.36, -0.1, 0, -0.05, 0.1, TILES); }
  m.wall(f, [[-10.85, FOOT], [11.2, FOOT], [11.2, 12.4], [3.4, 12.4], peak, [-10.85, roofAt(PINKAS.nave, -10.95, -10.85)]], holes, WALL);
  // krytí štítu z mědi
  { const S: Stone = { ...COPPER, color: '#93a596' }, pr: P2[] = [[-0.16, 0.02], [-0.14, 0.07], [0.08, 0.1], [0.1, -0.42], [-0.05, -0.42]]; m.trim(f, [[3.4, 12.42], [peak[0], peak[1] + 0.03]], pr, S); m.trim(f, [[peak[0], peak[1] + 0.03], [-10.95, roofAt(PINKAS.nave, -10.95, -10.85)]], pr, WALL); }
  // předstupující nároží nad dvěma oblouky s hvězdou
  { const t = 0.36, z0 = Z(5), z1 = 11.2, g = tr(f, 0, 0, t), big = pair(m, g, Z(2.75), 8.1, 3.4, 3.1), arcs = [[1.75, 1.9], [4.05, 1.45]].map(([u, w]) => shift(roundArch(w, 2.0, 12, 0.62), Z(u), 4.2)), top = 12.18; extrude(m, f, [[z0, FOOT], [z1, FOOT], [z1, top], [z0, top]], [big, ...arcs], 0.002, t, WALL);
    for (const [i, o] of arcs.entries()) { const back = o.map(([a, b]): P2 => [a, b]); m.panel(f, back, i ? 0.02 : 0.03, i ? WALL : DARK); }
    { const c = Z(2.8), P = (r: number, i: number) => { const a = Math.PI / 2 + r + i * Math.PI * 2 / 3; return [c + 0.42 * Math.cos(a), 7.32 + 0.42 * Math.sin(a)] as P2; }; for (const r of [0, Math.PI]) m.trim(g, [0, 1, 2].map((i) => P(r, i)), [[-0.05, 0], [-0.05, 0.05], [0.03, 0.05], [0.03, 0]], LIGHT, true); }
    // krátký okap předstupující části
    const Q = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(f), z2 = t + 0.34, y2 = 12.42 - z2 * 0.5; m.quad(Q(z0 - 0.1, y2, z2), Q(z1 + 0.05, y2, z2), Q(z1 + 0.05, 12.62, -0.18), Q(z0 - 0.1, 12.62, -0.18), TILES); m.quad(Q(z1 + 0.05, y2 - 0.1, z2), Q(z0 - 0.1, y2 - 0.1, z2), Q(z0 - 0.1, 12.3, 0), Q(z1 + 0.05, 12.3, 0), WOOD); m.quad(Q(z0 - 0.1, y2 - 0.1, z2), Q(z1 + 0.05, y2 - 0.1, z2), Q(z1 + 0.05, y2, z2), Q(z0 - 0.1, y2, z2), WOOD);
    m.fine(() => { const n = Math.round((z1 - z0 + 0.15) / 0.23); for (let i = 0; i < n; i++) { const x = z0 - 0.1 + (i + 0.5) * (z1 - z0 + 0.15) / n; m.rod(Q(x, y2 + 0.02, z2 + 0.04), Q(x, 12.62, -0.18), 0.075, TILES, 6); } }); m.rod(Q(z0 - 0.15, y2 - 0.08, z2 + 0.08), Q(z1 + 0.1, y2 - 0.08, z2 + 0.08), 0.085, METAL, 7); hooks(m, g, [z0 + 0.6, z0 + 1.8, z0 + 3, z0 + 4.2], 11.95); }
  hooks(m, f, Array.from({ length: 8 }, (_, i) => Z(5.9 + i * 1.15)), 12.3);
  // tašková stříška v patě štítu
  { const Q = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(f), a = -10.95, b = -5.45; m.quad(Q(a, 12.0, 0.34), Q(b, 12.0, 0.34), Q(b, 12.3, -0.02), Q(a, 12.3, -0.02), TILES); m.quad(Q(b, 11.92, 0.34), Q(a, 11.92, 0.34), Q(a, 12.02, 0), Q(b, 12.02, 0), WALL); m.quad(Q(a, 11.92, 0.34), Q(b, 11.92, 0.34), Q(b, 12.0, 0.34), Q(a, 12.0, 0.34), TILES);
    m.fine(() => { const n = Math.round((b - a) / 0.23); for (let i = 0; i < n; i++) { const x = a + (i + 0.5) * (b - a) / n; m.rod(Q(x, 12.02, 0.38), Q(x, 12.32, 0), 0.075, TILES, 6); } }); }
  { const p = V(Z(14.6), 0, 0.12).applyMatrix4(f); pipe(m, p.x, p.z, LOW, 11.9, 0.065); }
}

/** štít k Široké: šikmý opěrák krytý kamennými deskami */
function street(m: Mason, e: Edge): void {
  const { f, top, at: u } = edgeFrame(e), a = e.len / 2; wallOf(m, e, WALL, FOOT); const c = u(6.5), g = tr(f, c, 0).multiply(at(0, 0, 0, -Math.PI / 2)), n = 7, P = (i: number): P2 => [0.5 + 2.1 * i / n, 11.9 - 6.4 * i / n];
  extrude(m, g, [[-0.05, FOOT], [2.6, FOOT], [2.6, 5.5], [0.42, 11.8], [-0.05, 11.8]], [], -0.33, 0.33, WALL);
  for (let i = 0; i < n; i++) { const p = P(i), q = P(i + 1); extrude(m, g, [[p[0] - 0.42, q[1] + 0.012], [q[0] + 0.05, q[1] + 0.012], [p[0] + 0.05, p[1]], [p[0] - 0.42, p[1]]], [], -0.44, 0.44, { ...SLAB, color: '#' + new THREE.Color(SLAB.color).multiplyScalar([1, 0.93, 1.05][i % 3]).getHexString() }); }
  extrude(m, g, [[2.2, FOOT], [2.95, FOOT], [2.95, 5.35], [2.2, 5.5]], [], -0.44, 0.44, SLAB);
  // silnější nároží a lemování štítu
  { const s = Math.sign(u(e.len)) || 1; extrude(m, f, s > 0 ? [[a - 0.9, FOOT], [a + 0.12, FOOT], [a + 0.12, 12.2], [a, 12.3], [a - 0.9, 13.1]] : [[-a - 0.12, FOOT], [-a + 0.9, FOOT], [-a + 0.9, 13.1], [-a, 12.3], [-a - 0.12, 12.2]], [], 0, 0.14, WALL); }
  const line = [...top].sort((p, q) => p[0] - q[0]), k = line.reduce((p, q) => (q[1] > p[1] ? q : p)); m.trim(f, [line[line.length - 1], k, line[0]], [[-0.3, 0], [-0.28, 0.06], [-0.12, 0.08], [-0.05, 0.18], [-0.04, 0.24], [-0.04, 0]], WALL);
  m.fine(() => { for (const [p, q] of [[line[line.length - 1], k], [k, line[0]]]) { const l = Math.hypot(q[0] - p[0], q[1] - p[1]), w = Math.round(l / 0.36); for (let i = 0; i < w; i++) { const s = (t: number) => V(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t + 0.05, 0.27).applyMatrix4(f); m.rod(s(i / w), s((i + 1) / w), 0.085, TILES, 6, 0.07); } } });
}

export function pinkas(m: Mason): void {
  const nave = edges(PINKAS.nave), wing = edges(PINKAS.wing); roofOf(m, PINKAS.nave, TILES, -10.9, 0.3); roofOf(m, PINKAS.wing, TILES, -Infinity, 0.3);
  west(m); street(m, wing[3]);
  // dvůr: křídlo a síň
  { const { f, at: u } = edgeFrame(wing[2]); wallOf(m, wing[2], WALL, FOOT, () => [pair(m, f, u(5.1), 8.2, 3, 3), pair(m, f, u(2.45), 8.3, 1.25, 2.8, 1), pair(m, f, u(0.95), 8.3, 1.25, 2.8, 1)]); dormer(m, f, u(5.2), 3, WALL); dormer(m, f, u(2.2), 1.4, WOOD); const p = V(u(3.35), 0, 0.12).applyMatrix4(f); pipe(m, p.x, p.z, LOW, 11.9, 0.065); }
  { const { f, at: u } = edgeFrame(nave[3]); const x = [u(0), u(10.4)].sort((p, q) => p - q), y = Math.min(...nave[3].top.map((t) => t[1])); m.wall(f, [[x[0], FOOT], [x[1], FOOT], [x[1], y], [x[0], y]], [2.2, 5.3, 8.3].map((v) => pair(m, f, u(v), 8.3, 2.5, 2.8)), WALL); }
  { const f = at(-10.98, 0, 0, -Math.PI / 2); for (const u of [2.3, 5.5, 8.7]) dormer(m, f, 11.2 - u, 1.6, WOOD); }
  // komín
  m.box(-6.4, 7.6, 0.9, 0.9, 15.5, 18.8, WALL); m.loft(-6.4, 7.6, [[0.66, 18.8], [0.58, 19]], 4, SLAB); m.fine(() => m.rod(V(-6.4, 18.9, 7.6), V(-6.4, 20.2, 7.6), 0.015, IRON, 4));
  // strana ke hřbitovu: lomená okna mezi opěráky
  const lancet = (f: M4, x: number, y: number, w: number, h: number): P2[] => window(m, f, x, y, w, h - gothicTop(w, 0.95), LIGHT, { depth: 0.45, splay: 0.16, lights: 2, bars: 8 });
  { const e = nave[0], { f, at: u } = edgeFrame(e); wallOf(m, e, WALL, FOOT, () => Array.from({ length: 5 }, (_, i) => lancet(f, u(0.6 + (e.len - 1.2) * (i + 0.5) / 5), 6.4, 1.1, 4.4)));
    for (const v of [0.5, 4.45, 8.3, 12.15, 16, 19.9]) { const g = tr(f, u(v), 0).multiply(at(0, 0, 0, -Math.PI / 2)); extrude(m, g, [[-0.05, FOOT], [0.95, FOOT], [0.95, 7.2], [0.62, 7.75], [0.62, 10.2], [-0.05, 11.2]], [], -0.32, 0.32, WALL); extrude(m, g, [[0.55, 7.7], [1.02, 7.05], [1.02, 7.2], [0.6, 7.85]], [], -0.36, 0.36, SLAB); extrude(m, g, [[-0.05, 11.2], [0.7, 10.05], [0.7, 10.2], [-0.05, 11.36]], [], -0.36, 0.36, SLAB); } }
  { const e = nave[2], { f, at: u } = edgeFrame(e); wallOf(m, e, WALL, FOOT, () => [lancet(f, u(3.2), 6.4, 1.1, 4.8), lancet(f, u(8.6), 6.4, 1.1, 4.8), cellar(m, f, u(5.9), 13.6, 0.8, 1.2)]); } wallOf(m, nave[1], WALL, FOOT);
}
