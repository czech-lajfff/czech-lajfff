// Maiselova synagoga v Ultra (novogotická podoba z let 1893–1905): stupňovitý štít s fiálami a oknem Desatera, velké kružbové okno
// s hexagramem, dvě schodišťová křídla s vlysem čtyřlistů a osmiboká předsíň pod prejzovým stanem. Půdorys, střechy a výšky sdílí
// s běžným modelem (josefovPlan.ts), členění a barvy jsou z fotografií; dvorní strany jsou zjednodušené.
import * as THREE from 'three';
import { edges, roofAt, MAISEL, MAISEL_GABLE as G, MAISEL_PORCH, type Edge, type Mass } from '../../josefovPlan';
import { GLASS, GOLD, IRON, slab, window } from './gothic';
import { KIND, LAYER, at, ellipse, foil, gothicArch, gothicTop, offset, shift, type Mason, type P2, type Stone } from './mason';
import { lettering } from './ornament';
import { V, block, tr } from './palace';
import { METAL, both, edgeFrame, extrude, roofOf, wallOf } from './josefov';
import { pipe } from './staronova';
import { FENCE, FENCE_RUNS, FENCE_SHADE, GATE_LEAVES, fencePosts } from '../../maiselFence';

const WALL: Stone = { color: '#e6decb', layer: LAYER.stucco, rough: 0.93, soot: 0.14 }, STONE: Stone = { color: '#a59a88', rough: 0.9, soot: 0.34 }, PALE: Stone = { color: '#c9bfac', rough: 0.9, soot: 0.24 };
const TILES: Stone = { color: '#ad5b3a', layer: LAYER.tile, rough: 0.84 }, PINK: Stone = { color: '#cf9378', rough: 0.88, soot: 0.1 }, RED: Stone = { color: '#6d3c34', kind: KIND.paint, rough: 0.7 }, WOOD: Stone = { color: '#7a4627', layer: LAYER.wood, rough: 0.6 };
const LEAD: Stone = { color: '#7f8487', kind: KIND.paint, metal: 0.5, rough: 0.5 }, GILT: Stone = { ...GOLD, color: '#cda042', rough: 0.38 };
const FOOT = -1.2, LOW = 3.4, WEST = -Math.PI / 2;
type M4 = THREE.Matrix4;
/** zazubené kamenné lemování v líci omítky: svislý pás u `x`, zuby na straně `d` */
function teeth(m: Mason, f: M4, x: number, d: number, y0: number, y1: number, w = 0.3, z = 0.012): void {
  const n = Math.max(1, Math.round((y1 - y0) / 0.42)), h = (y1 - y0) / n;
  for (let i = 0; i < n; i++) {
    const t = w + (i % 2 ? 0.2 : 0) + 0.05 * Math.sin(i * 5.3 + x), a = Math.min(x, x + d * t), b = Math.max(x, x + d * t), c = '#' + new THREE.Color(STONE.color).multiplyScalar([1, 0.93, 1.05][(i * 5 + (x > 0 ? 1 : 0)) % 3]).getHexString();
    m.panel(f, [[a, y0 + i * h], [b, y0 + i * h], [b, y0 + (i + 1) * h], [a, y0 + (i + 1) * h]], z, { ...STONE, color: c });
  }
}
/** štítek z pálené hlíny */
function shield(m: Mason, f: M4, x: number, y: number, w = 0.46): void {
  const p: P2[] = [[-w / 2, 0], [-w / 2, -w * 0.62], [-w * 0.3, -w * 0.98], [0, -w * 1.22], [w * 0.3, -w * 0.98], [w / 2, -w * 0.62], [w / 2, 0]]; extrude(m, tr(f, x, y), p, [], 0, 0.07, PINK);
}
/** krab na šikmé hraně: `up` směr nahoru po hraně, list míří kolmo ven */
function rake(m: Mason, f: M4, a: P2, b: P2, n: number, size: number, z: number): void {
  m.fine(() => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l, s = ux > 0 ? -1 : 1, nx = s * uy, ny = -s * ux;
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, q = new THREE.Matrix4().makeBasis(V(0, 0, ux * ny - uy * nx), V(ux, uy, 0), V(nx, ny, 0)).setPosition(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z); m.crocket(f.clone().multiply(q), size, STONE); }
  });
}
/** prejzová koruna stupně štítu: hřeben kolmo ke stěně, oblé konce prejzů v líci */
function tileCap(m: Mason, f: M4, x0: number, x1: number, y: number, back: number): void {
  const z1 = 0.13, z0 = -back - 0.13, zm = (z0 + z1) / 2, P = (x: number, q: number, z: number) => V(x, q, z).applyMatrix4(f);
  extrude(m, f, [[x0, y - 0.06], [x1, y - 0.06], [x1, y + 0.05], [x0, y + 0.05]], [], z0 + 0.04, z1 - 0.04, TILES);
  const n = Math.max(2, Math.round((x1 - x0) / 0.2)); for (let i = 0; i < n; i++) { const x = x0 + (i + 0.5) * (x1 - x0) / n; m.rod(P(x, y + 0.2, zm), P(x, y + 0.07, z1), 0.085, TILES, 6); m.rod(P(x, y + 0.2, zm), P(x, y + 0.07, z0), 0.085, TILES, 6); }
}

/** lomené okno: kamenné ostění se zuby, dva pruty kružby a olovo */
function lancet(m: Mason, f: M4, u: number, y: number, w: number, h: number, lights = 2, tone = STONE): P2[] {
  const hs = h - gothicTop(w, 0.95), hole = window(m, f, u, y, w, hs, tone, { depth: 0.38, splay: 0.14, lights, bars: Math.round(hs / 0.45) });
  m.trim(tr(f, u, y), gothicArch(w + 0.28, hs, 0.95, 8).slice(1), [[0, 0.013], [0.24, 0.013], [0.24, 0]], STONE); teeth(m, f, u - w / 2 - 0.14, -1, y, y + hs, 0.26); teeth(m, f, u + w / 2 + 0.14, 1, y, y + hs, 0.26);
  return hole;
}
/** štěrbina s mříží; boky otvoru dělá deska stěny */
function slit(m: Mason, f: M4, u: number, y: number, w: number, h: number): P2[] {
  const o: P2[] = [[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]], g = tr(f, u, y); m.panel(g, o, -0.28, GLASS);
  m.fine(() => { const p = (a: number, b: number) => V(a, b, -0.2).applyMatrix4(g); for (let v = 0.2; v < h; v += 0.22) m.rod(p(-w / 2, v), p(w / 2, v), 0.01, IRON, 4); for (const a of [-w / 6, w / 6]) m.rod(p(a, 0), p(a, h), 0.01, IRON, 4); });
  return shift(o, u, y);
}

const plain = (m: Mason, e: Edge, holes?: (f: M4, w: number) => P2[][]): void => wallOf(m, e, WALL, FOOT, holes);
const roof = (m: Mason, mass: Mass, x0: number): void => roofOf(m, mass, TILES, x0);

/** hlavní štít a velké okno */
function front(m: Mason): void {
  const f = at(G.x, 0, G.z, WEST), t = 0.55, [[s0, y0], [s1, y1], [s2, y2], [s3, y3]] = G.steps, p = G.piers, W = G.window, k = 0.95, hs = W.top - W.sill - gothicTop(W.w, k);
  const arch = (e: number): P2[] => { const a = s1 + 0.08, b = p.z - p.w / 2 + 0.02, o: P2[] = [[a, 23.55], [b, 22.95], [b, 24.7]]; for (let i = 1; i <= 6; i++) { const c = i / 7 * Math.PI / 2; o.push([b - (b - a) * Math.sin(c), 24.7 - 0.8 * (1 - Math.cos(c))]); } return o.map(([x, y]): P2 => [e * x, y]); };
  const big = tr(f, 0, W.sill), splay = 0.45, inner = gothicArch(W.w, hs, k, 14), outer = offset(inner, splay).map(([a, b]): P2 => [a, Math.max(b, -0.15)]);
  const T = G.tablet, ths = T.top - T.y - gothicTop(T.w, k), tab = gothicArch(T.w, ths, k, 8);
  const outline = both([[G.half, 9], [G.half, G.outer], [p.z, G.inner + 0.3], [s0, y0], [s1, y0], [s1, y1], [s2, y1], [s2, y2], [s3, y2], [s3, y3 - 0.55], [0.01, y3]]);
  extrude(m, f, outline, [arch(1), arch(-1), shift(outer, 0, W.sill), shift(tab, 0, T.y)], -t, 0, WALL);
  // velké okno: rozevřené profilované ostění, pruty, kruhy a hexagram
  m.reveal(big, outer, 0, -0.42, STONE, splay); m.reveal(big, inner, -0.42, -0.72, STONE); m.panel(big, inner, -0.7, GLASS);
  for (const [q, z] of [[0.3, -0.13], [0.14, -0.28]] as const) m.trim(big, offset(inner, q).slice(1), [[-0.05, z - 0.03], [-0.03, z + 0.06], [0.05, z + 0.06], [0.07, z]], PALE);
  m.trim(big, outer.slice(1), [[0, 0.013], [0.3, 0.013], [0.3, 0]], STONE); teeth(m, f, -W.w / 2 - splay, -1, W.sill, W.sill + hs, 0.3); teeth(m, f, W.w / 2 + splay, 1, W.sill, W.sill + hs, 0.3);
  for (const e of [-1, 1]) for (let i = 0; i < 6; i++) { const c = (i + 0.5) / 6 * 1.05, R = W.w * k + splay, x = -(W.w * k - W.w / 2) + R * Math.cos(c), y = hs + R * Math.sin(c); if (i % 2) block(m, tr(big, e * x, y), e > 0 ? 0 : -0.55, e > 0 ? 0.55 : 0, -0.2, 0.2, 0, 0.012, STONE); }
  const eye: P2 = [0, 5.82], lights = [-1.56, -0.52, 0.52, 1.56].map((x): P2[] => shift(gothicArch(0.86, 3.08, 0.95, 6), x, 0.08)), small = [-1.04, 1.04].map((x): P2[] => foil(x, 4.52, 0.47, 4, 6));
  m.plate(big, inner, [...lights, ...small, ellipse(...eye, 0.98, 0.98, 28)], -0.62, -0.44, PALE);
  m.trim(big, ellipse(...eye, 1.02, 1.02, 28), [[-0.02, -0.44], [0, -0.37], [0.07, -0.37], [0.09, -0.44]], PALE, true); for (const e of [-1, 1]) m.trim(big, ellipse(e * 1.04, 4.52, 0.5, 0.5, 20), [[-0.01, -0.44], [0.01, -0.38], [0.06, -0.38], [0.08, -0.44]], PALE, true);
  for (const r of [0, Math.PI]) m.trim(big, Array.from({ length: 3 }, (_, i): P2 => { const a = Math.PI / 2 + r + i * Math.PI * 2 / 3; return [0.86 * Math.cos(a), eye[1] + 0.86 * Math.sin(a)]; }), [[0, -0.62], [0, -0.45], [0.085, -0.45], [0.085, -0.62]], PALE, true);
  m.fine(() => { const q = (x: number, y: number) => V(x, y, -0.6).applyMatrix4(big); for (const x of [-1.56, -0.52, 0.52, 1.56]) { for (let y = 0.35; y < 3.7; y += 0.36) m.rod(q(x - 0.4, y), q(x + 0.4, y), 0.012, IRON, 4); m.rod(q(x, 0.1), q(x, 3.8), 0.012, IRON, 4); } });
  m.trim(f, [[-W.w / 2 - 0.6, W.sill - 0.15], [W.w / 2 + 0.6, W.sill - 0.15]], [[-0.02, 0], [-0.02, 0.1], [0.06, 0.12], [0.13, 0]], STONE);
  // pilíře středního pole a krajní fiály
  for (const e of [-1, 1]) {
    const px = tr(f, e * p.z, 0); block(m, px, -p.w / 2, p.w / 2, 9, 22.4, 0, 0.34, STONE); block(m, px, -p.w / 2 - 0.05, p.w / 2 + 0.05, 13.02, 13.2, 0, 0.42, STONE);
    const c = V(0, 0, -0.05).applyMatrix4(px); m.box(c.x, c.z, p.w, p.w, 21.8, 24.6, STONE); m.pinnacle(c.x, c.z, 24.6, p.w * 0.94, p.tip - 24.6, STONE, 0.4);
    teeth(m, f, e * (p.z - p.w / 2), -e, 9, 22.6, 0.12); teeth(m, f, e * (p.z + p.w / 2), e, 9, 21.6, 0.12);
    const d = V(e * (G.half + 0.05), 0, -0.1).applyMatrix4(f); m.box(d.x, d.z, 0.52, 0.52, 9, 20.9, STONE); m.pinnacle(d.x, d.z, 20.9, 0.5, G.corner.tip - 20.9, STONE, 0.4); teeth(m, f, e * (G.half - 0.2), -e, 9, G.outer - 0.1, 0.18);
    // kamenné krytí šikmin a pás pod průlomem
    const rk: P2[] = [[p.z + p.w / 2, G.inner + 0.14], [G.half - 0.2, G.outer + 0.05]], path = e > 0 ? [...rk].reverse() : rk.map(([a, b]): P2 => [-a, b]);
    m.trim(f, path, [[-0.12, 0], [-0.1, 0.1], [0.05, 0.14], [0.14, 0.06], [0.14, -t], [0, -t - 0.08]], STONE);
    const lo: P2[] = [[p.z - p.w / 2, 22.92], [s1 + 0.2, 23.5]], lp = e > 0 ? lo : lo.map(([a, b]): P2 => [-a, b]).reverse(); m.trim(f, lp, [[-0.2, 0], [-0.18, 0.1], [0.02, 0.12], [0.05, 0], [0.05, -t]], STONE); block(m, f, e > 0 ? s1 : -s1 - 0.42, e > 0 ? s1 + 0.42 : -s1, 23.32, 23.72, 0, 0.14, PALE);
    m.fine(() => m.trim(f, foil(e * (s1 + 0.21), 23.52, 0.13, 4, 4), [[0, 0.14], [0, 0.18], [0.03, 0.18], [0.03, 0.14]], PALE, true));
    for (const [a, b, y] of [[s1, p.z - p.w / 2, y0], [s2, s1, y1], [s3 + 0.05, s2, y2]]) tileCap(m, f, e > 0 ? a : -b - 0.06, e > 0 ? b + 0.06 : -a, y, t);
    shield(m, f, e * 4.3, 20); shield(m, f, e * 0.46, 26.6, 0.4);
    // nástavec: vimperk s kraby
    m.trim(f, e > 0 ? [[s3 + 0.06, y3 - 0.62], [0, y3 + 0.02]] : [[0, y3 + 0.02], [-s3 - 0.06, y3 - 0.62]], [[-0.1, 0], [-0.08, 0.08], [0.04, 0.1], [0.08, 0], [0.08, -t]], STONE);
    rake(m, f, [e * (s3 + 0.08), y3 - 0.6], [e * 0.08, y3 + 0.04], 2, 0.19, -0.1); { const c1 = V(e * (s3 + 0.02), 0, -t / 2).applyMatrix4(f); m.box(c1.x, c1.z, 0.2, 0.2, y3 - 0.95, y3 - 0.45, STONE); m.loft(c1.x, c1.z, [[0.14, y3 - 0.45], [0.02, y3 - 0.1]], 4, STONE); }
  }
  { const c = V(0, 0, -t / 2).applyMatrix4(f); m.fine(() => m.finial(c.x, y3 + 0.05, c.z, 0.3, STONE)); m.trim(f, gothicArch(0.42, 0.55, 0.95, 5).map(([a, b]): P2 => [a, b + y2 + 0.25]), [[0, 0], [0, 0.03], [0.05, 0.03], [0.05, 0]], WALL, true); }
  // okno štítu s deskami Desatera
  const g = tr(f, 0, T.y); m.reveal(g, tab, 0, -0.24, STONE, 0.1); m.panel(g, offset(tab, -0.1), -0.23, PALE); m.trim(g, tab, [[0, 0.013], [0.17, 0.013], [0.17, 0]], STONE, true); m.trim(g, [[-T.w / 2 - 0.25, -0.1], [T.w / 2 + 0.25, -0.1]], [[0, 0], [0, 0.09], [0.1, 0.05], [0.1, 0]], STONE);
  for (const e of [-1, 1]) {
    const c = e * 0.29, o: P2[] = [[c - 0.27, 0.18], [c + 0.27, 0.18], [c + 0.27, 1.16]]; for (let i = 1; i < 8; i++) o.push([c + 0.27 * Math.cos(i * Math.PI / 8), 1.16 + 0.2 * Math.sin(i * Math.PI / 8)]); o.push([c - 0.27, 1.16]);
    extrude(m, g, o, [], -0.23, -0.17, RED); m.fine(() => (e < 0 ? ['I', 'II', 'III', 'IV', 'V'] : ['VI', 'VII', 'VIII', 'IX', 'X']).forEach((s, i) => lettering(m, tr(g, c, 1.09 - i * 0.2, -0.168), s, 0.13, GILT, 0.13)));
    m.fine(() => m.trim(g, gothicArch(0.54, 0.1, 0.95, 5).slice(1).map(([a, b]): P2 => [a + c, b + 1.12]), [[0, -0.22], [0, -0.15], [0.05, -0.15], [0.05, -0.22]], STONE));
  }
}

/** průčelí schodišťového křídla */
function wing(m: Mason, px: number, c: number, h: number, e: number): void {
  const f = at(px, 0, c, WEST), holes: P2[][] = [], q = h - 0.12;
  // sdružené lomené okno s růžovým prutem
  { const w = 1.75, y = 6.7, hs = 3.8 - gothicTop(w, 0.95), o = gothicArch(w, hs, 0.95, 10), out = offset(o, 0.2).map(([a, b]): P2 => [a, Math.max(b, -0.08)]), g = tr(f, 0, y); holes.push(shift(out, 0, y));
    m.reveal(g, out, 0, -0.22, STONE, 0.2); m.reveal(g, o, -0.22, -0.42, PINK); m.panel(g, o, -0.4, GLASS); m.plate(g, o, [shift(gothicArch(0.7, hs - 0.25, 0.95, 6), -0.44, 0.06), shift(gothicArch(0.7, hs - 0.25, 0.95, 6), 0.44, 0.06), foil(0, hs + 0.86, 0.29, 4, 5)], -0.36, -0.2, PINK);
    m.trim(g, ellipse(0, hs + 0.86, 0.34, 0.34, 18), [[0, -0.2], [0, -0.15], [0.05, -0.15], [0.05, -0.2]], PINK, true); m.trim(g, out.slice(1), [[0, 0.013], [0.26, 0.013], [0.26, 0]], STONE); for (const s of [-1, 1]) teeth(m, f, s * (w / 2 + 0.2), s, y, y + hs, 0.28);
    m.trim(g, [[-w / 2 - 0.3, -0.08], [w / 2 + 0.3, -0.08]], [[0, -0.2], [0.02, 0.1], [0.1, 0.12], [0.14, 0]], STONE);
    m.fine(() => { const P = (a: number, b: number) => V(a, b, -0.34).applyMatrix4(g); for (const x of [-0.44, 0.44]) { for (let v = 0.25; v < hs + 0.3; v += 0.26) m.rod(P(x - 0.35, v), P(x + 0.35, v), 0.011, IRON, 4); for (const d of [-0.12, 0.12]) m.rod(P(x + d, 0.06), P(x + d, hs + 0.2), 0.011, IRON, 4); } }); }
  // čtveřice štěrbin nad kordonovou římsou
  const sw = 0.38, sp = 0.62; for (let j = 0; j < 4; j++) holes.push(slit(m, f, (j - 1.5) * sp, 13.36, sw, 1.02)); m.trim(f, [[-1.5 * sp - sw / 2, 13.36], [1.5 * sp + sw / 2, 13.36], [1.5 * sp + sw / 2, 14.38], [-1.5 * sp - sw / 2, 14.38]], [[0, 0.03], [0.2, 0.03], [0.2, 0]], STONE, true); for (let j = 0; j < 3; j++) block(m, f, (j - 1) * sp - (sp - sw) / 2, (j - 1) * sp + (sp - sw) / 2, 13.36, 14.38, 0, 0.03, STONE);
  extrude(m, f, both([[h, FOOT], [h, 16.7], [0.36, 19], [0.36, 19.35], [0.01, 19.35]]), holes, -0.5, 0, WALL);
  m.course([[px, c - h], [px, c + h]].map(([a, b]): P2 => [a, b]).reverse(), [[0, 0], [0.12, 0.05], [0.2, 0.16], [0.16, 0.22], [0, 0.3]], 12.98, STONE, false);
  for (const s of [-1, 1]) { teeth(m, f, s * h, -s, LOW, 12.98, 0.42); teeth(m, f, s * h, -s, 13.28, 15.5, 0.42); }
  // vlys se čtyřlisty
  { const n = 7, w = 2 * q - 0.75, cw = w / n; block(m, f, -h, h, 15.44, 15.6, 0, 0.17, STONE); m.plate(f, slab(w + 0.3, 15.6, 16.16), Array.from({ length: n }, (_, i) => foil((i - (n - 1) / 2) * cw, 15.88, Math.min(0.24, cw * 0.46), 4, 5)), 0.01, 0.1, PALE); block(m, f, -h, h, 16.16, 16.32, 0, 0.2, STONE); }
  // štít: střední pilíř, šikmé krytí s kraby, fiály
  block(m, f, -0.27, 0.27, 16.32, 18.2, 0, 0.12, STONE); block(m, f, -0.33, 0.33, 18.02, 18.2, 0, 0.3, STONE); { const d = V(0, 0, -0.02).applyMatrix4(f); m.box(d.x, d.z, 0.5, 0.56, 18.2, 19.5, STONE); m.pinnacle(d.x, d.z, 19.5, 0.44, 2.2, STONE, 0.28); }
  for (const s of [-1, 1]) {
    const d = V(s * (h - 0.16), 0, -0.05).applyMatrix4(f); m.loft(d.x, d.z, [[0.1, 14.7], [0.36, 15.44]], 4, STONE); m.box(d.x, d.z, 0.5, 0.5, 15.44, 17.2, STONE); m.pinnacle(d.x, d.z, 17.2, 0.46, 2.5, STONE, 0.3);
    const a: P2 = [s * (h - 0.35), 16.95], b: P2 = [s * 0.4, 19.08], pr: P2[] = [[-0.2, 0], [-0.18, 0.08], [0.02, 0.13], [0.1, 0.05], [0.1, -0.5]]; m.trim(f, s > 0 ? [a, b] : [b, a], pr, STONE); rake(m, f, [a[0], a[1] + 0.12], [b[0], b[1] + 0.12], 5, 0.2, -0.08);
    tileCap(m, f, s > 0 ? 0.24 : -0.66, s > 0 ? 0.66 : -0.24, 19.38, 0.5); shield(m, f, s * h * 0.42, 17.35, 0.44); for (const x of [0.3, h - 0.45]) teeth(m, f, s * x, x < 1 ? s : -s, 16.32, x < 1 ? 18 : 17, 0.05);
  }
  const d = V(e * (h + 0.08), 0, -0.75).applyMatrix4(f); pipe(m, d.x, d.z, LOW, 14.9, 0.06);
}

/** osmiboká předsíň */
function porch(m: Mason): void {
  const { x, z, r, eaves, top } = MAISEL_PORCH, d = r * Math.cos(Math.PI / 8), a = r * Math.sin(Math.PI / 8), plan = Array.from({ length: 8 }, (_, i): P2 => { const t = Math.PI * (i / 4 + 1 / 8); return [x + r * Math.cos(t), z + r * Math.sin(t)]; });
  for (let i = 2; i <= 6; i++) {
    const t = i * Math.PI / 4, f = at(x + d * Math.cos(t), 0, z + d * Math.sin(t), Math.atan2(Math.cos(t), Math.sin(t))), open = i > 2 && i < 6, w = 1.42, y = 4.4, hs = 3.45, o = gothicArch(w, hs, 0.95, 10), out = offset(o, 0.24).map(([u, v]): P2 => [u, Math.max(v, 0)]), g = tr(f, 0, y);
    m.wall(f, slab(2 * a, FOOT, eaves), open ? [shift(out, 0, y)] : [], PALE);
    if (open) {
      m.reveal(g, out, 0, -0.26, PALE, 0.24); m.reveal(g, o, -0.26, -0.5, PALE); m.trim(g, out.slice(1), [[-0.05, 0], [-0.03, 0.07], [0.04, 0.09], [0.08, 0]], PALE); m.trim(g, offset(o, 0.1).slice(1), [[-0.04, -0.18], [-0.02, -0.1], [0.04, -0.1], [0.05, -0.17]], PALE);
      m.panel(g, o, -0.46, GLASS);
      const door = i === 4 ? 2.75 : 0.5, P = (u: number, v: number) => V(u, v, -0.38).applyMatrix4(g);
      if (i === 4) { for (const e of [-1, 1]) { const u0 = e > 0 ? 0.02 : -w / 2, u1 = e > 0 ? w / 2 : -0.02; block(m, g, u0, u1, 0, door - 0.12, -0.46, -0.34, WOOD); for (const [v0, v1] of [[0.18, 0.95], [1.1, 1.55], [1.7, 2.45]]) m.trim(g, [[u0 + 0.12, v0], [u1 - 0.12, v0], [u1 - 0.12, v1], [u0 + 0.12, v1]], [[-0.05, -0.34], [-0.03, -0.3], [0.02, -0.3], [0.03, -0.34]], WOOD, true); } block(m, g, -w / 2, w / 2, door - 0.12, door + 0.06, -0.46, -0.28, WOOD); }
      else block(m, g, -w / 2, w / 2, 0, door, -0.46, -0.3, PALE);
      m.trim(g, o.slice(1), [[-0.09, -0.46], [-0.09, -0.36], [0, -0.36]], WOOD);
      // kovaná mříž s kroužky
      m.fine(() => { const half = (v: number): number => (v <= hs ? w / 2 : Math.max(0, -(w * 0.95 - w / 2) + Math.sqrt(Math.max(0, (w * 0.95) ** 2 - (v - hs) ** 2)))), peak = hs + gothicTop(w, 0.95);
        for (let u = -0.6; u < 0.61; u += 0.15) { let v = door; while (v < peak - 0.05 && half(v) > Math.abs(u)) v += 0.05; m.rod(P(u, door), P(u, v), 0.011, IRON, 5); }
        for (let v = door + 0.24; v < peak - 0.25; v += 0.42) { const u = half(v); m.rod(P(-u, v), P(u, v), 0.013, IRON, 5); for (let q = -Math.floor(u / 0.3); q <= Math.floor(u / 0.3); q++) if (Math.abs(q * 0.3) + 0.1 < half(v + 0.24)) { const c = ellipse(q * 0.3, v + 0.13, 0.1, 0.1, 10); c.forEach((s, k) => { const n = c[(k + 1) % 10]; m.rod(P(...s), P(...n), 0.009, IRON, 4); }); } } });
    }
    // vlys se slepými oblouky a kroužky
    const cw = (2 * a - 0.3) / 5, y0 = 9.93, h = 0.76, arcs = Array.from({ length: 5 }, (_, j) => shift(gothicArch(cw - 0.06, h - 0.07 - gothicTop(cw - 0.06, 0.95), 0.95, 6), (j - 2) * cw, y0));
    m.plate(f, slab(2 * a - 0.22, y0, y0 + h), arcs, 0.012, 0.13, PALE); for (let j = -2; j <= 2; j++) m.fine(() => { m.plate(f, slab(cw - 0.05, y0 + 0.2, y0 + h - 0.03).map(([u, v]): P2 => [u + j * cw, v]), [ellipse(j * cw, y0 + 0.45, 0.115, 0.115, 12)], 0.012, 0.05, PALE); m.trim(f, ellipse(j * cw, y0 + 0.45, 0.115, 0.115, 12), [[0, 0.05], [0, 0.09], [0.03, 0.09], [0.03, 0.05]], PALE, true); });
  }
  m.course(plan, [[0, 0], [0.16, 0.05], [0.18, 0.12], [0.05, 0.2], [0, 0.2]], 9.72, STONE); m.course(plan, [[0, 0], [0.06, 0.03], [0.16, 0.14], [0.16, 0.2], [0, 0.2]], eaves - 0.22, PALE);
  m.course(plan, [[0.1, 0], [0.24, 0.02], [0.27, 0.18], [0.2, 0.18]], eaves - 0.02, METAL); m.course(plan, [[0.24, 0], [0.02, 0.22]], eaves + 0.14, LEAD);
  // prejzový stan: řady tašek a hřebeny prejzů rovnoběžné se spádnicí
  const R = r + 0.14, y1 = eaves + 0.2, rows = 15, ring: P2[] = []; for (let i = 0; i < rows; i++) { const q = (t: number): P2 => [R * (1 - t) + 0.12 * t, y1 + (top - y1) * t]; const [ra, ya] = q(i / rows), [rb, yb] = q((i + 1) / rows); ring.push([ra + 0.035, ya], [rb, yb]); } m.loft(x, z, ring, 8, TILES);
  for (let i = 0; i < 8; i++) {
    const t = i * Math.PI / 4, dir = V(Math.cos(t), 0, Math.sin(t)), side = V(-Math.sin(t), 0, Math.cos(t)), hw = R * Math.sin(Math.PI / 8), P = (u: number, k: number) => V(x, y1 + (top - y1) * k + 0.035, z).addScaledVector(dir, R * Math.cos(Math.PI / 8) * (1 - k) + 0.05).addScaledVector(side, u);
    m.fine(() => { for (let j = -4; j <= 4; j++) { const u = j * hw / 4.6, k = Math.min(0.95, 1 - Math.abs(u) / hw); if (k > 0.03) for (let s = 0; s < k; s += 1 / rows) m.rod(P(u, s - 0.004), P(u, Math.min(k, s + 1 / rows)), 0.088, TILES, 6, 0.068); } });
    const c = t + Math.PI / 8, H = (k: number) => V(x + (R * (1 - k) + 0.05) * Math.cos(c), y1 + (top - y1) * k + 0.03, z + (R * (1 - k) + 0.05) * Math.sin(c)); m.rod(H(0), H(0.96), 0.1, TILES, 6);
  }
  // opěráky se štítky a odsazené chrliče na nárožích
  for (let i = 2; i <= 5; i++) {
    const t = Math.PI * (i / 4 + 1 / 8), [px, pz] = plan[i]; if (px > -12.9) continue;
    const s = at(px, 0, pz, -t), o = at(px, 0, pz, Math.PI / 2 - t);
    extrude(m, s, [[-0.2, FOOT], [0.55, FOOT], [0.55, 7.7], [-0.2, 9]], [], -0.25, 0.25, PALE); extrude(m, o, [[-0.31, FOOT], [0.31, FOOT], [0.31, 7.75], [0, 8.5], [-0.31, 7.75]], [], 0.45, 0.72, PALE);
    block(m, o, -0.36, 0.36, FOOT, 5, 0.4, 0.8, STONE); m.trim(o, [[0.37, 7.68], [0, 8.58], [-0.37, 7.68]], [[-0.08, 0.7], [-0.06, 0.8], [0.03, 0.8], [0.04, 0.42]], STONE);
    m.trim(o, gothicArch(0.36, 1.9, 0.95, 5).map(([u, v]): P2 => [u, v + 5.35]), [[0, 0.72], [0, 0.75], [0.04, 0.75], [0.05, 0.72]], PALE, true); m.fine(() => { for (const e of [-1, 1]) rake(m, o, [e * 0.36, 7.75], [e * 0.06, 8.5], 3, 0.13, 0.7); const c = V(0, 0, 0.66).applyMatrix4(o); m.finial(c.x, 8.62, c.z, 0.2, STONE); });
    extrude(m, s, [[-0.2, 8.6], [0.17, 8.6], [0.17, 10.1], [0.24, 10.35], [0.42, 10.55], [0.85, 10.62], [0.85, 10.92], [-0.2, 11.12]], [], -0.17, 0.17, PALE);
  }
  // makovice a hexagram
  m.loft(x, z, [[0.24, top - 0.25], [0.2, top + 0.02], [0.07, top + 0.12]], 12, LEAD, 0, true); m.rod(V(x, top, z), V(x, top + 0.75, z), 0.045, GILT, 8); m.ball(x, top + 0.42, z, 0.2, GILT, 16); m.fine(() => { for (let i = 0; i < 8; i++) { const c = i * Math.PI / 4; m.ball(x + 0.2 * Math.cos(c), top + 0.42, z + 0.2 * Math.sin(c), 0.045, GILT, 6); } });
  const h = at(x, top + 1.1, z, WEST); for (const u of [0, Math.PI]) { const p = Array.from({ length: 3 }, (_, i) => { const c = Math.PI / 2 + u + i * Math.PI * 2 / 3; return V(0.42 * Math.cos(c), 0.42 * Math.sin(c), u ? 0.02 : -0.02).applyMatrix4(h); }); p.forEach((c, i) => m.rod(c, p[(i + 1) % 3], 0.03, GILT, 6)); }
}

// sytě modrý nátěr je podle fotografií; teplé lampy z modré odrazí málo a reflektory průčelí stojí za plotem
const BLUE: Stone = { color: '#1f57ab', kind: KIND.paint, rough: 0.42, shade: FENCE_SHADE }, PLINTH: Stone = { color: '#9a8d7a', rough: 0.94, soot: 0.4 }, SLATE: Stone = { color: '#5b5c5d', rough: 0.88, soot: 0.3 };
const LAMP: Stone = { color: '#cfd4d2', kind: KIND.glass, rough: 0.15, soot: 1 };
/** kovaná mříž předzahrádky: svislé tyče spojené lomenými oblouky, terče v pásu u paty a střídavě kopí a křížové květy */
function fence(m: Mason): void {
  const F = FENCE;
  for (const run of FENCE_RUNS) {
    const [a, b] = run, l = Math.hypot(b[0] - a[0], b[1] - a[1]), ga = m.ground(...a), gb = m.ground(...b), P = (u: number, y: number, z = 0) => V(a[0] + (b[0] - a[0]) * u / l + z * (b[1] - a[1]) / l, ga + (gb - ga) * u / l + y, a[1] + (b[1] - a[1]) * u / l - z * (b[0] - a[0]) / l);
    // podezdívka po kvádrech, krytina z břidlicových desek s přesahem
    const box = (u0: number, u1: number, y0: number, y1: number, h: number, s: Stone): void => {
      const q = [P(u0, y0, h), P(u1, y0, h), P(u1, y1, h), P(u0, y1, h), P(u0, y0, -h), P(u1, y0, -h), P(u1, y1, -h), P(u0, y1, -h)];
      for (const [i, j, k, n] of [[0, 1, 2, 3], [5, 4, 7, 6], [3, 2, 6, 7], [4, 0, 3, 7], [1, 5, 6, 2], [4, 5, 1, 0]]) m.quad(q[i], q[j], q[k], q[n], s);
    };
    const flip = V(0, 0, 0).subVectors(P(1, 0), P(0, 0)).cross(V(0, 1, 0)).dot(V(0, 0, 0).subVectors(P(0, 0, 1), P(0, 0))) < 0 ? -1 : 1, H = flip * F.thick / 2;
    box(0, l, -1, F.base, H, PLINTH);
    const slabs = Math.round(l / 0.95); for (let i = 0; i < slabs; i++) box(i * l / slabs + 0.008, (i + 1) * l / slabs - 0.008, F.base, F.cap, H + flip * 0.05, { ...SLATE, color: ['#5b5c5d', '#646361', '#545658'][i * 7 % 3] });
    for (const y of [F.cap + 0.07, F.solid, F.rail]) box(0, l, y - 0.02, y + 0.02, flip * 0.022, BLUE);
    const n = Math.round(l / 0.19), d = l / n, r = 0.013;
    for (let i = 1; i < n; i++) m.rod(P(i * d, F.cap), P(i * d, i % 2 ? F.tip - 0.12 : F.rail + 0.1), r, BLUE, 5);
    m.fine(() => {
      for (let i = 0; i < n; i++) {
        const u = i * d, c = u + d / 2;
        // terč v pásu u paty, lomený oblouk pod horním prutem
        for (let j = 0; j < 8; j++) { const t = j * Math.PI / 4, e = t + Math.PI / 4, y = (F.cap + 0.07 + F.solid) / 2, q = 0.075; m.rod(P(c + q * Math.cos(t), y + q * Math.sin(t)), P(c + q * Math.cos(e), y + q * Math.sin(e)), 0.008, BLUE, 3); }
        for (const s of [-1, 1]) { m.rod(P(c + s * d / 2, F.rail - 0.3), P(c + s * d * 0.36, F.rail - 0.15), 0.009, BLUE, 3); m.rod(P(c + s * d * 0.36, F.rail - 0.15), P(c, F.rail - 0.03), 0.009, BLUE, 3); }
        if (!i) continue;
        if (i % 2) { m.rod(P(u, F.tip - 0.14), P(u, F.tip - 0.09), 0.03, BLUE, 4, 0.03); m.rod(P(u, F.tip - 0.09), P(u, F.tip + 0.04), 0.03, BLUE, 4, 0.002); }
        else { const y = F.rail + 0.14; m.rod(P(u, y - 0.05), P(u, y + 0.09), 0.026, BLUE, 4, 0.004); for (const s of [-1, 1]) m.rod(P(u, y - 0.02), P(u + s * 0.055, y + 0.03), 0.015, BLUE, 4, 0.004); }
      }
    });
    for (const { x, z, lamp } of fencePosts(run)) {
      const g = m.ground(x, z), top = g + F.post;
      m.loft(x, z, [[0.1, g + F.cap], [0.1, g + F.cap + 0.12], [0.062, g + F.cap + 0.18], [0.055, top - 0.1], [0.09, top - 0.05], [0.09, top], [0.04, top + 0.05]], 8, BLUE);
      if (!lamp) { m.ball(x, top + 0.09, z, 0.06, BLUE, 8); continue; }
      m.loft(x, z, [[0.05, top + 0.03], [0.13, top + 0.09], [0.13, top + 0.12]], 6, BLUE); m.loft(x, z, [[0.115, top + 0.12], [0.19, top + 0.46]], 6, LAMP);
      m.loft(x, z, [[0.24, top + 0.46], [0.24, top + 0.5], [0.13, top + 0.62], [0.1, top + 0.64], [0.1, top + 0.7], [0.03, top + 0.76], [0, top + 0.86]], 6, BLUE);
      m.fine(() => { for (let i = 0; i < 6; i++) { const t = i * Math.PI / 3 + Math.PI / 6, c = Math.sin(t), s = Math.cos(t); m.rod(V(x + c * 0.12, top + 0.11, z + s * 0.12), V(x + c * 0.197, top + 0.47, z + s * 0.197), 0.011, BLUE, 4); m.rod(V(x + c * 0.23, top + 0.49, z + s * 0.23), V(x + c * 0.25, top + 0.58, z + s * 0.25), 0.02, BLUE, 4, 0.003); } });
    }
  }
  // otevřená křídla brány: plný sokl, tyče a lomený oblouk s kruhem
  for (const [a, b] of GATE_LEAVES) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), g = m.ground(...a), P = (u: number, y: number) => V(a[0] + (b[0] - a[0]) * u / l, g + y, a[1] + (b[1] - a[1]) * u / l), arch = gothicArch(l - 0.06, 1.0, 0.95, 8).slice(1);
    m.box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, l, 0.035, g + 0.08, g + 0.78, BLUE, -Math.atan2(b[1] - a[1], b[0] - a[0]));
    for (const y of [0.78, 1.62]) m.rod(P(0.03, y), P(l - 0.03, y), 0.022, BLUE, 6);
    for (const u of [0.03, l - 0.03]) m.rod(P(u, 0.05), P(u, 1.78), 0.03, BLUE, 6);
    for (let i = 1; i < arch.length; i++) m.rod(P(l / 2 + arch[i - 1][0], 0.78 + arch[i - 1][1]), P(l / 2 + arch[i][0], 0.78 + arch[i][1]), 0.026, BLUE, 6);
    m.fine(() => {
      for (let i = 1; i < 9; i++) m.rod(P(l * i / 9, 0.78), P(l * i / 9, 1.62), 0.012, BLUE, 5);
      for (const [q, y] of [[0.3, 2.12], [0.2, 2.12]]) for (let j = 0; j < 14; j++) { const t = j * Math.PI / 7, e = t + Math.PI / 7; m.rod(P(l / 2 + q * Math.cos(t), y + q * Math.sin(t)), P(l / 2 + q * Math.cos(e), y + q * Math.sin(e)), 0.012, BLUE, 4); }
    });
  }
}

export function maisel(m: Mason): void {
  const nave = edges(MAISEL.nave), east = edges(MAISEL.east), north = edges(MAISEL.north), south = edges(MAISEL.south), low = edges(MAISEL.front), link = edges(MAISEL.link);
  const sides = (f: M4, w: number): P2[][] => Array.from({ length: 5 }, (_, i) => (i + 0.5) * w / 5 - w / 2).flatMap((u) => [lancet(m, f, u, 6.4, 1.3, 2.6), lancet(m, f, u, 10.4, 1.3, 3.8)]);
  for (const i of [0, 4]) { plain(m, nave[i], sides); const { f } = edgeFrame(nave[i]), w = nave[i].len; for (let j = 1; j < 5; j++) { const g = tr(f, j * w / 5 - w / 2, 0).multiply(at(0, 0, 0, -Math.PI / 2)); extrude(m, g, [[-0.05, FOOT], [0.75, FOOT], [0.75, 8.4], [0.5, 8.9], [0.5, 12.6], [-0.05, 13.8]], [], -0.25, 0.25, STONE); } }
  for (const i of [1, 3, 5]) plain(m, nave[i]);
  plain(m, nave[2], (f, w) => [-1, 0, 1].map((j) => lancet(m, f, j * w / 3.6, 6.4, 1.3, 6.2)));
  // západní stěna lodi jen vedle štítu
  for (const [z0, z1] of [[-11.2, G.z - G.half], [G.z + G.half, 7.5]]) { const f = at(-8.8, 0, 0, WEST); m.wall(f, [[z0, FOOT], [z1, FOOT], [z1, roofAt(MAISEL.nave, -8.8, z1)], [z0, roofAt(MAISEL.nave, -8.8, z0)]], [], WALL); }
  east.forEach((e, i) => plain(m, e, i < 2 ? (f, w) => [-1, 1].map((j) => lancet(m, f, j * w / 4, 7, 1.15, 4)) : undefined));
  for (const e of [...north.slice(0, 3), ...south.slice(0, 3), ...link.slice(0, 2), link[3]]) plain(m, e);
  plain(m, low[3], () => []); for (const u of [-3.95, 3.7]) { const g = at(-12.915, 0, G.z, WEST); m.trim(tr(g, u, 5.4), [[-0.3, 0], [0.3, 0], [0.3, 2.3], [-0.3, 2.3]], [[0, 0.02], [0.18, 0.02], [0.18, 0]], STONE, true); m.panel(tr(g, u, 5.4), [[-0.3, 0], [0.3, 0], [0.3, 2.3], [-0.3, 2.3]], 0.008, GLASS); }
  roof(m, MAISEL.nave, -8.75); roof(m, MAISEL.east, -99); roof(m, MAISEL.north, -13.6); roof(m, MAISEL.south, -14); roof(m, MAISEL.front, -99); roof(m, MAISEL.link, -99);
  for (const e of [nave[0], nave[4], ...east.slice(0, 2)]) { const { f } = edgeFrame(e); m.trim(f, [[e.len / 2, e.top[0][1] - 0.64], [-e.len / 2, e.top[0][1] - 0.64]], [[0, 0], [0.06, 0.05], [0.18, 0.18], [0.3, 0.2], [0.3, 0]], STONE); }
  front(m); wing(m, -13.86, -8.95, 2.5, 1); wing(m, -14.28, 5.45, 2.1, -1); porch(m); fence(m);
}
