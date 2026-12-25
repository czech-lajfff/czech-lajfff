// Klementinum podrobně: Astronomická věž (1722, úprava 1749) a obě uliční průčelí jezuitské koleje. Rozměry věže sdílí s běžným
// modelem přes world/klementinumPlan.ts. Sluneční hodiny jsou zjednodušená malba, Atlas obecná klečící postava z válců.
import * as THREE from 'three';
import { TOWERS } from '../../landmarkRules';
import { GATE, TOWER, chamfer, rect4 } from '../../klementinumPlan';
import type { XZ } from '../../nationalTheatrePlan';
import { CLEAR as GLASS, GOLD, IRON, slab } from './gothic';
import { KIND, LAYER, at, ellipse, jambs, roundArch, shift, type Mason, type P2, type Stone } from './mason';
import { leaf, lettering, star, volute } from './ornament';
import { V, block, bud, palace, tr, wallFrame } from './palace';

const WALL: Stone = { color: '#ead6ae', layer: LAYER.stucco, soot: 0.12 }, TRIM: Stone = { color: '#efe0c0', layer: LAYER.stucco, soot: 0.16 }, STUCCO: Stone = { color: '#e6d3ad', soot: 0.3 };
const COPPER: Stone = { color: '#79a58d', layer: LAYER.copper, rough: 0.55 }, WOOD: Stone = { color: '#5f3026', layer: LAYER.wood, rough: 0.55 }, BRONZE: Stone = { color: '#4a4741', kind: KIND.bronze, metal: 0.5, rough: 0.5 }, GUTTER: Stone = { color: '#3b3a38', kind: KIND.paint, metal: 0.4, rough: 0.5 };
const SAND: Stone = { color: '#cfb184', soot: 0.22 }, SANDTRIM: Stone = { color: '#d5bb8f', soot: 0.25 }, CARVED: Stone = { color: '#bda57c', soot: 0.4 }, TILE: Stone = { color: '#a9573b', layer: LAYER.tile, rough: 0.7 }, FRAMES: Stone = { color: '#7a2f22', layer: LAYER.wood, rough: 0.5 }, DIAL: Stone = { color: '#a98c70', kind: KIND.paint, rough: 0.9 }, DIALEDGE: Stone = { color: '#76503f', kind: KIND.paint, rough: 0.9 };
const PORTAL: Stone = { color: '#6f6354', soot: 0.5 }, RED: Stone = { color: '#6b2a27', kind: KIND.granite, rough: 0.35 }, INK: Stone = { color: '#1f1e1f', kind: KIND.paint, metal: 0.2, rough: 0.45 }, BALL: Stone = { color: '#857c6b', soot: 0.5 };
const { pilaster, cornice } = palace({ rustic: WALL, trim: TRIM });
/** zlacený šíp: matnější kov, aby držel zlatou i proti obloze */
const ARROW: Stone = { color: '#f0c04a', kind: KIND.paint, metal: 0.25, rough: 0.35 };
const turn = (a: number) => new THREE.Matrix4().makeRotationZ(a), site = TOWERS.find((s) => s.key === 'klementinum')!;

/** okno s dřevěným křížem a rámem na líci; vrací otvor pro stěnu */
function opening(m: Mason, w: THREE.Matrix4, o: P2[], depth: number, wall: Stone, trim: Stone, bars: Stone, frame = 0.22): P2[] {
  m.reveal(w, o, 0, -depth, wall); m.panel(w, o, -depth + 0.02, GLASS);
  m.trim(w, o, [[0, 0], [0, 0.05], [frame * 0.5, 0.08], [frame, 0.08], [frame, 0]], trim, true);
  const xs = o.map((p) => p[0]), ys = o.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), c = (x0 + x1) / 2, mid = y0 + (y1 - y0) * 0.62;
  m.fine(() => { block(m, w, c - 0.04, c + 0.04, y0, y1, -depth, -depth + 0.09, bars); block(m, w, x0, x1, mid - 0.04, mid + 0.04, -depth, -depth + 0.09, bars); m.trim(w, o, [[-0.07, -depth + 0.08], [0, -depth + 0.08]], bars, true); });
  return o;
}
/** kovaná spirála viditelná z obou stran */
function curl(m: Mason, f: THREE.Matrix4, r: number, dir: number, turns = 1.4): void { volute(m, f, r, 0.03, IRON, turns, dir); volute(m, f.clone().multiply(at(0, 0, 0, Math.PI)), r, 0.03, IRON, turns, -dir); }

function tower(m: Mason): void {
  const T = TOWER, low = -m.under, body = rect4(T.x - T.hw, T.x + T.hw, T.z - T.hd, T.z + T.hd), [rw, rd, rc] = T.room, room = chamfer(T.x, T.z, rw, rd, rc), foot = chamfer(T.x, T.z, rw + 0.3, rd + 0.3, rc + 0.1);
  for (let i = 0; i < 4; i++) {
    const { f, m: w } = wallFrame(body[i], body[(i + 1) % 4]), L = f.len, c = -L / 2, holes: P2[][] = [];
    holes.push(opening(m, w, ellipse(c, 29.6, 0.82, 0.82, 24), 0.55, WALL, TRIM, WOOD, 0.36)); block(m, w, c - 0.14, c + 0.14, 30.55, 31.05, 0, 0.16, TRIM);
    if (i === 2) { // jižní strana: slepé okno s malým průzorem
      const o = shift(slab(1.7, 24.1, 27), c, 0); m.reveal(w, o, 0, -0.22, WALL); m.panel(w, o, -0.22, WALL); m.trim(w, o, [[0, 0], [0, 0.05], [0.12, 0.08], [0.3, 0.08], [0.3, 0]], TRIM, true); block(m, w, c - 0.45, c + 0.75, 24.1, 25.4, -0.22, -0.04, WALL); m.panel(w, shift(slab(0.42, 24.5, 25.2), c, 0), -0.03, GLASS); holes.push(o);
    } else holes.push(opening(m, w, shift(slab(1.25, 23.9, 26.2), c, 0), 0.4, WALL, TRIM, WOOD, 0.24));
    holes.push(opening(m, w, shift(slab(1.1, 18.6, 20.5), c, 0), 0.4, WALL, TRIM, WOOD));
    m.wall(w, [[-L, low], [0, low], [0, T.cornice], [-L, T.cornice]], holes, WALL);
    // nárožní pilastry s patkou, iónskou hlavicí a závěsem
    for (const e of [-1, 1]) {
      const x = c + e * (L / 2 - 0.62), g = tr(w, x, 0); block(m, g, -0.52, 0.52, T.belt + 0.05, 24.1, 0, 0.16, TRIM); block(m, g, -0.44, 0.44, 24.1, 31.2, 0, 0.1, WALL); block(m, g, -0.52, 0.52, 31.2, 31.42, 0, 0.2, TRIM); block(m, g, -0.44, 0.44, 15.6, T.belt - 0.3, 0, 0.1, WALL);
      m.fine(() => { for (const q of [-1, 1]) { volute(m, tr(g, q * 0.36, 30.98, 0.08), 0.24, 0.16, STUCCO, 1.5, q); for (const [j, r] of [0.11, 0.1, 0.08, 0.06].entries()) { const b = V(q * 0.02, 30.75 - j * 0.24, 0.16).applyMatrix4(g); m.ball(b.x, b.y, b.z, r, STUCCO, 6); } } leaf(m, tr(g, 0, 30.72, 0.12), 0.4, 0.55, 0.12, STUCCO); });
      m.far(() => bud(m, tr(g, 0, 30.6, 0.08), 0.9, 0.7, 0.2, STUCCO));
    }
    // segmentový štít s mušlí a rozvilinami
    const hw = L / 2 + 0.55, rise = T.pediment - T.cornice, line = Array.from({ length: 17 }, (_, j): P2 => { const t = 1 - j / 8; return [hw * t, rise * (1 - t * t)]; }), g = tr(w, c, T.cornice);
    m.panel(g, line, 0.12, WALL); m.trim(g, line, [[-0.62, 0.1], [-0.6, 0.18], [-0.42, 0.22], [-0.38, 0.4], [-0.16, 0.46], [-0.1, 0.62], [-0.02, 0.66]], TRIM); m.trim(g, line, [[-0.02, 0.68], [0.05, 0.68], [0.06, -0.5]], GUTTER);
    m.panel(g, shift(ellipse(0, 0, 0.62, 0.42, 16), 0, 0.62), 0.16, { color: '#b5705a', kind: KIND.paint, rough: 0.9 });
    m.fine(() => { for (const a of [-1.1, -0.55, 0, 0.55, 1.1]) leaf(m, tr(g, 0, 0.72, 0.14).multiply(turn(a)), 0.34, 0.72, 0.22, STUCCO); for (const e of [-1, 1]) { volute(m, tr(g, e * 0.95, 0.42, 0.13), 0.28, 0.1, STUCCO, 1.3, e); volute(m, tr(g, e * 1.55, 0.28, 0.13), 0.2, 0.08, STUCCO, 1.2, -e); leaf(m, tr(g, e * 1.25, 0.3, 0.13).multiply(turn(-e * 1.3)), 0.28, 0.75, 0.12, STUCCO); } });
    if (i === 1) { // sluneční hodiny na východní straně
      const q = tr(w, c, 27.45), edge = Array.from({ length: 40 }, (_, j): P2 => { const a = j / 40 * Math.PI * 2, r = 1 + 0.07 * Math.sin(a * 9) + 0.05 * Math.sin(a * 5); return [1.42 * r * Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.6, 0.98 * r * Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.6]; });
      m.panel(q, edge, 0.012, DIALEDGE); m.panel(q, [[-0.95, -0.78], [0.95, -0.6], [1.0, 0.62], [0.1, 0.72], [-1.05, 0.55]], 0.02, DIAL);
      m.fine(() => { const o: P2 = [-0.7, 0.5]; for (let j = 0; j < 7; j++) { const a = -0.25 - j * 0.22, x = o[0] + 1.6 * Math.cos(a), y = Math.max(-0.66, o[1] + 1.6 * Math.sin(a)); m.rod(V(o[0], o[1], 0.024).applyMatrix4(q), V(Math.min(0.92, x), y, 0.024).applyMatrix4(q), 0.012, DIALEDGE, 3); } m.rod(V(o[0], o[1], 0).applyMatrix4(q), V(-0.1, 0.1, 0.75).applyMatrix4(q), 0.018, IRON, 4); });
    }
  }
  m.course(body, [[0, -0.3], [0.16, -0.24], [0.2, 0], [0.26, 0.04], [0.26, 0.14], [0, 0.22]], T.belt, TRIM); m.course(body, [[0, -0.2], [0.18, -0.12], [0.22, 0.1], [0, 0.2]], 15.4, TRIM);
  m.course(body, [[0, -1], [0.1, -0.96], [0.12, -0.78], [0.05, -0.74], [0.05, -0.62], [0.2, -0.56], [0.24, -0.4], [0.5, -0.32], [0.52, -0.16], [0.6, -0.12], [0.64, 0]], T.cornice, TRIM); m.course(body, [[0.64, 0], [0.7, 0], [0.7, 0.05], [0, 0.1]], T.cornice, GUTTER);
  // kované konzoly na nárožích
  for (const [x, z] of body) {
    const dx = Math.sign(x - T.x), dz = Math.sign(z - T.z), f = at(x, 31.7, z, Math.atan2(-dz, dx)), P = (a: number, b: number) => V(a, b, 0).applyMatrix4(f);
    m.rod(P(0, 0.35), P(2.5, 0.35), 0.03, IRON, 5); m.rod(P(0.05, -1.05), P(1.9, 0.3), 0.022, IRON, 4);
    m.fine(() => { for (const [a, b, r, e] of [[0.35, 0.02, 0.28, 1], [0.85, -0.05, 0.25, -1], [1.32, 0.08, 0.2, 1], [0.35, -0.55, 0.24, -1], [1.72, 0.15, 0.14, -1], [0.8, 0.62, 0.2, 1], [1.3, 0.6, 0.17, -1], [2.5, 0.52, 0.18, 1]]) curl(m, tr(f, a, b), r, e); m.rod(P(2.66, 0.5), P(2.6, 0.95), 0.025, IRON, 4); });
  }
  // patka ochozu s volutovými konzolami a zvlněná deska
  m.prism(foot, T.cornice, T.gallery - 0.1, WALL, false);
  const edge = (o: number): P2[] => { const p = chamfer(T.x, T.z, rw + T.walk + o, rd + T.walk + o, rc + 0.5), out: P2[] = []; for (let i = 0; i < 8; i++) { const a = p[i], b = p[(i + 1) % 8], { f } = wallFrame(a, b), n = i % 2 ? 9 : 14; for (let j = 0; j < n; j++) { const t = j / n, q = (i % 2 ? 0.44 : 0.36) * Math.sin(Math.PI * t) ** 1.6 - 0.2; out.push([a[0] + (b[0] - a[0]) * t + f.v * q, a[1] + (b[1] - a[1]) * t - f.u * q]); } } return out; };
  const slabEdge = edge(0); m.prism(slabEdge, T.gallery - 0.12, T.gallery, TRIM, true, true); m.course(slabEdge, [[-0.35, -0.42], [-0.12, -0.36], [-0.06, -0.24], [0.04, -0.2], [0.08, -0.06], [0.06, 0.02], [0, 0.03]], T.gallery, TRIM); m.course(slabEdge, [[-1.3, -0.4], [-0.35, -0.42]], T.gallery, WALL);
  for (let i = 0; i < 8; i++) {
    const { f, m: w } = wallFrame(foot[i], foot[(i + 1) % 8]); for (const t of i % 2 ? [0.5] : [0.08, 0.36, 0.64, 0.92]) { const g = tr(w, -t * f.len, 0); block(m, g, -0.17, 0.17, 34.55, 35.4, 0, 0.32, TRIM); block(m, g, -0.17, 0.17, 35.05, 35.4, 0.3, 0.72, TRIM); m.fine(() => { for (const e of [-1, 1]) curlStone(m, tr(g, e * 0.17, 35.1, 0.5).multiply(at(0, 0, 0, e * Math.PI / 2)), 0.24, e); }); }
  }
  // tmavé zábradlí: madlo, pata a prolamované ploché kuželky s prstenci
  const rail = edge(-0.1); for (const [y0, y1, d] of [[T.rail - 0.12, T.rail, 0.09], [T.gallery + 0.33, T.gallery + 0.38, 0.05], [T.gallery + 0.05, T.gallery + 0.1, 0.05]]) m.course(rail, [[-d, y0], [d, y0], [d, y1], [-d, y1], [-d, y0]], 0, GUTTER);
  const run: P2[] = []; { let left = 0; for (let i = 0; i < rail.length; i++) { const a = rail[i], b = rail[(i + 1) % rail.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); while (left < l) { run.push([a[0] + (b[0] - a[0]) * left / l, a[1] + (b[1] - a[1]) * left / l]); left += 0.29; } left -= l; } }
  const h = T.rail - T.gallery - 0.5, vase = ([[0.05, 0], [0.11, 0.18], [0.12, 0.3], [0.05, 0.52], [0.04, 0.62], [0.09, 0.72], [0.09, 0.84], [0.04, 1]] as P2[]).map(([x, y]): P2 => [x, y * h + T.gallery + 0.38]), shape: P2[] = [...vase, ...[...vase].reverse().map(([x, y]): P2 => [-x, y])];
  m.far(() => m.course(rail, [[0, T.gallery + 0.45], [0, T.rail - 0.2]], 0, { ...GUTTER, ao: 0.7 }));
  m.fine(() => run.forEach((p, i) => { const q = run[(i + 1) % run.length], { f, m: w } = wallFrame(p, q); if (f.len < 0.1) return; const g = tr(w, -f.len / 2, 0), back = g.clone().multiply(at(0, 0, 0, Math.PI)), ring = ellipse(0, T.gallery + 0.215, 0.115, 0.115, 10), hole = ellipse(0, T.gallery + 0.215, 0.075, 0.075, 10); for (const e of [g, back]) { m.panel(e, shape, 0.015, GUTTER); m.wall(e, ring, [hole], GUTTER, 0.015); } if (i % 8 === 0) m.box(p[0], p[1], 0.09, 0.09, T.gallery, T.rail, GUTTER, f.yaw); }));
  // pozorovatelna
  for (let i = 0; i < 8; i++) {
    const { f, m: w } = wallFrame(room[i], room[(i + 1) % 8]), L = f.len, c = -L / 2, wide = i % 2 === 0, holes: P2[][] = [], y = T.gallery, d = wide ? 1.5 : 0.85, o = shift(roundArch(d, wide ? 2.15 : 1.5, 12), c, y + 0.05);
    m.reveal(w, o, 0, -0.3, WALL); m.panel(w, o, -0.28, WOOD); holes.push(o); m.trim(w, jambs(o), [[0, 0], [0, 0.05], [0.1, 0.08], [0.2, 0.08], [0.22, 0]], TRIM);
    m.fine(() => { block(m, w, c - 0.025, c + 0.025, y + 0.05, y + (wide ? 2.85 : 1.9), -0.28, -0.24, GUTTER); for (const e of wide ? [-1, 1] : []) for (const [a, b] of [[0.2, 1.0], [1.15, 2.1]]) block(m, w, c + e * 0.36 - 0.22, c + e * 0.36 + 0.22, y + a, y + b, -0.28, -0.25, { ...WOOD, color: '#6d3a2e' }); });
    if (wide) { // vlnitá nadokenní římsa nad rozvilinami
      const wave: P2[] = [[1.12, 4.05], [1.0, 4.02], [0.75, 4.05], [0.45, 4.25], [0.2, 4.55], [0, 4.68], [-0.2, 4.55], [-0.45, 4.25], [-0.75, 4.05], [-1.0, 4.02], [-1.12, 4.05]]; m.trim(tr(w, c, y), wave, [[-0.16, 0], [-0.12, 0.12], [0, 0.16], [0.04, 0.26], [0.1, 0.26], [0.12, 0]], TRIM); block(m, w, c - 0.12, c + 0.12, y + 2.85, y + 3.5, 0, 0.18, TRIM);
      m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(w, c + e * 0.42, y + 3.55, 0.03), 0.24, 0.1, STUCCO, 1.4, e); volute(m, tr(w, c + e * 0.88, y + 2.95, 0.03), 0.17, 0.08, STUCCO, 1.2, -e); leaf(m, tr(w, c + e * 0.55, y + 3.0, 0.03).multiply(turn(-e * 1.0)), 0.25, 0.55, 0.14, STUCCO); } leaf(m, tr(w, c, y + 3.45, 0.06), 0.4, 0.8, 0.2, STUCCO); });
    } else { holes.push(opening(m, w, ellipse(c, 41, 0.42, 0.5, 18), 0.3, WALL, TRIM, WOOD, 0.22)); m.fine(() => { for (const a of [-0.9, -0.3, 0.3, 0.9]) leaf(m, tr(w, c, y + 2.15, 0.03).multiply(turn(a)), 0.26, 0.6, 0.18, STUCCO); }); }
    m.wall(w, [[-L, y - 0.05], [0, y - 0.05], [0, T.eaves], [-L, T.eaves]], holes, WALL);
    for (const e of [0.27, L - 0.27]) pilaster(m, w, e, y, 42, 0.42, 0.1);
  }
  cornice(m, room as XZ[], 42.05, T.eaves, 0.5, 0.42); m.course(room, [[0.45, 0], [0.56, -0.05], [0.62, 0.02], [0.6, 0.1], [0.3, 0.12]], T.eaves, GUTTER);
  // měděná báň po osmi stěnách, hřebeny a stojaté drážky
  const D = T.dome.map(([r, y]): [P2[], number] => [chamfer(T.x, T.z, rw * r, rd * r, rc * r) as P2[], y]), at3 = (p: P2, y: number) => V(p[0], y, p[1]);
  for (let j = 1; j < D.length; j++) for (let i = 0; i < 8; i++) {
    const k = (i + 1) % 8, [a, ya] = D[j - 1], [b, yb] = D[j], A = at3(a[i], ya), B = at3(a[k], ya), C = at3(b[k], yb), E = at3(b[i], yb); m.quad(A, E, C, B, COPPER);
    m.fine(() => { if (j > 1) m.rod(A, E, 0.05, COPPER, 5); const n = i % 2 ? 4 : 7; for (let q = 1; q < n; q++) m.rod(A.clone().lerp(B, q / n), E.clone().lerp(C, q / n), 0.02, COPPER, 3); });
  }
  m.prism(D[D.length - 1][0], T.atlas - 0.05, T.atlas + 0.12, COPPER);
  // chrliče na skosených rozích
  for (let i = 1; i < 8; i += 2) { const { f, m: w } = wallFrame(room[i], room[(i + 1) % 8]), g = tr(w, -f.len / 2, T.eaves, 0.5), P = (y: number, z: number) => V(0, y, z).applyMatrix4(g); m.rod(P(0, 0), P(0.16, 2.1), 0.075, COPPER, 6); m.fine(() => { m.rod(P(-0.75, -0.3), P(0.08, 1.2), 0.02, IRON, 4); const b = P(0.2, 2.15); m.ball(b.x, b.y, b.z, 0.13, COPPER, 7); bud(m, tr(g, 0, 0.2, 2.2).multiply(new THREE.Matrix4().makeRotationX(0.9)), 0.22, 0.4, 0.1, COPPER); curl(m, tr(g, 0, -0.15, 0.7).multiply(at(0, 0, 0, Math.PI / 2)), 0.16, 1); }); }
  atlas(m);
}
/** kamenná voluta z boku konzoly */
const curlStone = (m: Mason, f: THREE.Matrix4, r: number, e: number): void => volute(m, f, r, 0.04, TRIM, 1.3, -e);

/** klečící Atlas s armilární sférou a zlaceným šípem */
function atlas(m: Mason): void {
  const T = TOWER, f = at(T.x, T.atlas + 0.12, T.z, 0.5).multiply(new THREE.Matrix4().makeScale(1.15, 1.15, 1.15)), P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(f), [cy, r] = T.sphere, c = V(T.x, cy, T.z);
  const limb = (a: [number, number, number], b: [number, number, number], r0: number, r1: number): void => { const A = P(...a), B = P(...b); m.rod(A, B, r0, BRONZE, 8, r1); m.ball(B.x, B.y, B.z, r1 * 1.06, BRONZE, 8); };
  const ball = (x: number, y: number, z: number, q: number, sx = 1, sy = 1, sz = 1): void => m.mesh(new THREE.SphereGeometry(q, 10, 7), tr(f, x, y, z).multiply(new THREE.Matrix4().makeScale(sx, sy, sz)), BRONZE, true);
  ball(0, 0.62, -0.05, 0.27, 1.15, 0.85, 1); ball(0, 0.92, 0, 0.23, 1.1, 1.2, 0.9); ball(0, 1.24, 0.03, 0.29, 1.25, 0.95, 0.85); ball(0, 1.62, 0.16, 0.16, 0.9, 1.15, 1); ball(0, 1.55, 0.27, 0.1, 1, 1.3, 0.8); ball(0, 1.72, 0.1, 0.17, 1.05, 0.8, 1.05); limb([0, 1.3, 0], [0, 1.55, 0.12], 0.12, 0.09);
  limb([0.16, 0.6, 0], [0.3, 0.72, 0.55], 0.19, 0.14); limb([0.3, 0.72, 0.55], [0.3, 0.1, 0.5], 0.13, 0.08); ball(0.3, 0.05, 0.6, 0.12, 0.8, 0.6, 1.6);
  limb([-0.16, 0.6, 0], [-0.26, 0.14, 0.32], 0.19, 0.14); limb([-0.26, 0.14, 0.32], [-0.28, 0.1, -0.4], 0.12, 0.08); ball(-0.28, 0.05, -0.5, 0.12, 0.8, 1, 1.3);
  for (const e of [-1, 1]) { limb([e * 0.3, 1.36, 0], [e * 0.66, 1.52, 0.04], 0.13, 0.1); limb([e * 0.66, 1.52, 0.04], [e * 0.6, 2.05, 0], 0.09, 0.06); ball(e * 0.6, 2.13, 0, 0.08); }
  m.fine(() => { for (const a of [-1.1, -0.5, 0.2, 2.6, 3.4]) leaf(m, tr(f, 0.26 * Math.sin(a), 0.78, 0.24 * Math.cos(a)).multiply(at(0, 0, 0, a)).multiply(new THREE.Matrix4().makeRotationX(Math.PI)), 0.36, 0.62, -0.12, BRONZE); });
  const ring = (q: number, y: number, tilt: number, yaw: number, t: number): void => m.mesh(new THREE.TorusGeometry(q, t, 4, 32), at(c.x, c.y + y, c.z, yaw).multiply(new THREE.Matrix4().makeRotationX(tilt)), BRONZE, true);
  for (const a of [0, 1, 2]) ring(r, 0, 0, a * Math.PI / 3, 0.022); ring(r * 1.04, 0, Math.PI / 2, 0, 0.045);
  m.fine(() => { for (const a of [0, 1, 2]) ring(r, 0, 0, (a + 0.5) * Math.PI / 3, 0.014); for (const y of [-0.75, -0.4, 0.4, 0.75]) ring(Math.sqrt(r * r - y * y), y, Math.PI / 2, 0, 0.014); ring(r * 0.98, 0, 1.15, 0.7, 0.03); for (let i = 0; i < 7; i++) { const a = i * 2.4, q = 0.25 + i * 0.09; m.ball(c.x + q * Math.sin(a), c.y + 0.35 * Math.sin(a * 1.7), c.z + q * Math.cos(a), 0.05, GOLD, 6); } m.ball(c.x, c.y, c.z, 0.12, GOLD, 10); });
  m.rod(V(c.x, cy - r, c.z), V(c.x, T.tip, c.z), 0.025, BRONZE, 5);
  const y = T.tip - 0.55, q = at(c.x, y, c.z, 0.7).multiply(turn(0.35)), A = (x: number, z = 0, h = 0) => V(x, h, z).applyMatrix4(q); m.rod(A(-0.7), A(0.62), 0.045, ARROW, 6);
  for (const e of [q, q.clone().multiply(at(0, 0, 0, Math.PI))]) { const k = e === q ? 1 : -1; m.panel(e, (k > 0 ? [[0.55, -0.13], [0.95, 0], [0.55, 0.13]] : [[-0.95, 0], [-0.55, -0.13], [-0.55, 0.13]]) as P2[], 0.012, ARROW); m.panel(e, (k > 0 ? [[-0.95, -0.14], [-0.5, -0.02], [-0.5, 0.02], [-0.95, 0.14], [-0.82, 0]] : [[0.5, -0.02], [0.95, -0.14], [0.82, 0], [0.95, 0.14], [0.5, 0.02]]) as P2[], 0.012, ARROW); }
}

/** vysoký řád: bosovaný pilíř na soklu, v Křižovnické hlavice s maskaronem mezi volutami */
function giant(m: Mason, g: THREE.Matrix4, west: boolean): void {
  block(m, g, -0.7, 0.7, -2, 1.2, 0, 0.34, SANDTRIM);
  m.far(() => block(m, g, -0.5, 0.5, 1.2, 13.9, 0, 0.24, SAND)); m.fine(() => { for (let j = 0; j < 18; j++) { const y = 1.2 + j * 0.6; if (y > 11.9) break; block(m, g, j % 2 ? -0.5 : -0.62, j % 2 ? 0.5 : 0.62, y, y + 0.56, 0, j % 2 ? 0.2 : 0.28, SAND); } });
  block(m, g, -0.72, 0.72, 13.75, 14, 0, 0.42, SANDTRIM);
  if (!west) { block(m, g, -0.6, 0.6, 13.2, 13.45, 0, 0.32, SANDTRIM); return; }
  m.fine(() => { block(m, g, -0.5, 0.5, 11.9, 13.75, 0, 0.18, SAND); for (const e of [-1, 1]) { volute(m, tr(g, e * 0.42, 13.4, 0.18), 0.32, 0.22, CARVED, 1.6, e); leaf(m, tr(g, e * 0.3, 12.1, 0.18).multiply(turn(-e * 0.3)), 0.4, 0.95, 0.22, CARVED); volute(m, tr(g, e * 0.3, 12.35, 0.2), 0.16, 0.1, CARVED, 1.1, -e); } const b = (x0: number, y: number, z: number, r: number, sy = 1): void => m.mesh(new THREE.SphereGeometry(r, 9, 7), tr(g, x0, y, z).multiply(new THREE.Matrix4().makeScale(0.85, sy, 0.9)), CARVED, true); b(0, 13.15, 0.36, 0.24, 1.25); b(0, 13.12, 0.58, 0.05, 1.5); b(0, 13.38, 0.34, 0.24, 0.7); leaf(m, tr(g, 0, 12.35, 0.22), 0.4, 0.62, 0.18, CARVED); });
  m.far(() => { bud(m, tr(g, 0, 12.2, 0.2), 1.3, 1.5, 0.35, CARVED); });
}
/** kladí se zubořezem a okapem od x0 po x1, stejné na obou hmotách */
function entablature(m: Mason, w: THREE.Matrix4, x0: number, x1: number, top: number): void {
  m.trim(w, [[x1, top], [x0, top]], [[-1.6, 0], [-1.58, 0.42], [-1.42, 0.46], [-1.4, 0.3], [-0.75, 0.3], [-0.72, 0.42], [-0.4, 0.46], [-0.36, 0.75], [-0.16, 0.8], [-0.06, 0.95], [0, 0.95]], SANDTRIM); m.trim(w, [[x1, top], [x0, top]], [[0, 0.93], [0, 1.06], [0.1, 1.08], [0.12, 0.9], [0.04, 0.6]], { color: '#5b4436', kind: KIND.paint, metal: 0.4, rough: 0.5 });
  m.fine(() => { const n = Math.round((x1 - x0) / 0.34); for (let i = 0; i < n; i++) { const x = x0 + (i + 0.5) / n * (x1 - x0); block(m, w, x - 0.09, x + 0.09, top - 0.66, top - 0.44, 0.4, 0.6, SANDTRIM); } });
}

/** vstupní rizalit do Křižovnické vedle Salvátora: portál s orlicí, josefinská deska a štít se sdruženým oknem */
function gatehouse(m: Mason): void {
  const { a: [ax, az], b: [bx, bz], axis: c, order, slit, eaves: top, gable: G } = GATE, len = Math.hypot(bx - ax, bz - az), a = Math.atan2(bz - az, bx - ax);
  const local = (x: number, z: number): P2 => { const dx = x - site.c[0], dz = z - site.c[1], q = Math.cos(site.a), s = Math.sin(site.a); return [dx * q + dz * s, -dx * s + dz * q]; };
  const [u, v] = local(ax, az), base = m.ground(u, v), k = 1 + Math.max(0, m.ground(...local(-480.9, 138.9)) - base) / 15.6, w = at(u, base, v, site.a - a).multiply(new THREE.Matrix4().makeScale(1, k, 1)).multiply(at(0, 0, 0.3));
  const P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(w), holes: P2[][] = [], twin = (g: THREE.Matrix4, y0: number, y1: number): P2[][] => [-1, 1].map((e) => { const o = shift(slab(1, y0, y1), c + e * 0.68, 0); opening(m, g, o, 0.3, SAND, SANDTRIM, FRAMES, 0.16); return o; });
  // brána: mřížované půlkruhové světlo nad dvoukřídlými vraty
  const door = shift(roundArch(2.3, 2.75, 18), c, 0.05); holes.push(door); m.reveal(w, door, 0.2, -0.55, PORTAL); m.panel(w, door, -0.53, WOOD); m.panel(w, shift(roundArch(2.2, 0.02, 18), c, 2.88), -0.5, GLASS);
  m.fine(() => {
    for (let i = 1; i < 10; i++) { const t = i / 10 * Math.PI; m.rod(P(c, 2.9, -0.46), P(c + 1.1 * Math.cos(t), 2.9 + 1.1 * Math.sin(t), -0.46), 0.018, GOLD, 4); }
    for (const q of [0.4, 0.75]) for (let i = 0; i < 10; i++) { const [t0, t1] = [i, i + 1].map((j) => j / 10 * Math.PI); m.rod(P(c + q * Math.cos(t0), 2.9 + q * Math.sin(t0), -0.46), P(c + q * Math.cos(t1), 2.9 + q * Math.sin(t1), -0.46), 0.016, GOLD, 4); }
    for (const e of [-1, 1]) for (const [y0, y1] of [[0.3, 1.2], [1.4, 2.6]]) block(m, w, c + e * 0.57 - 0.42, c + e * 0.57 + 0.42, y0, y1, -0.53, -0.47, WOOD); block(m, w, c - 1.15, c + 1.15, 2.72, 2.9, -0.53, -0.42, WOOD);
  });
  // portál z tmavého pískovce: klenáky, sloupy, kladí a segmentový štít se šiškami
  m.trim(w, jambs(door), [[0, 0.1], [0, 0.24], [0.1, 0.26], [0.44, 0.24], [0.46, 0]], PORTAL); m.fine(() => { for (let i = 0; i <= 8; i++) { const t = i / 8 * Math.PI, g = tr(w, c, 2.8).multiply(turn(t - Math.PI / 2)); block(m, g, -0.16, 0.16, 1.22, 1.82, 0, i % 2 ? 0.28 : 0.34, PORTAL); } });
  for (const e of [-1, 1]) {
    const q = c + e * 1.85, p = P(q, 0, 0.42); block(m, w, q - 0.42, q + 0.42, -1, 0.95, 0, 0.85, PORTAL); block(m, w, q - 0.36, q + 0.36, 0.95, 4.45, 0, 0.16, PORTAL);
    m.loft(p.x, p.z, ([[0.33, 0.95], [0.33, 1.08], [0.27, 1.16], [0.28, 2.2], [0.24, 3.85], [0.3, 3.92]] as P2[]).map(([r, y]): P2 => [r, base + y * k]), 14, PORTAL, 0, true); m.loft(p.x, p.z, ([[0.32, 1.95], [0.32, 2.3]] as P2[]).map(([r, y]): P2 => [r, base + y * k]), 14, PORTAL, 0, true);
    m.fine(() => { for (const t of [-0.9, 0, 0.9]) leaf(m, tr(w, q, 3.9, 0.42).multiply(at(0.2 * Math.sin(t), 0, 0.2 * Math.cos(t), t)), 0.3, 0.42, 0.16, PORTAL); }); block(m, w, q - 0.38, q + 0.38, 4.28, 4.42, 0, 0.8, PORTAL); block(m, w, q - 0.34, q + 0.34, 4.42, 4.95, 0, 0.72, PORTAL);
    const f = P(q, 5.55, 0.35); m.box(f.x, f.z, 0.5, 0.5, f.y - 0.45, f.y, PORTAL, site.a - a); m.loft(f.x, f.z, ([[0.1, 0], [0.09, 0.12], [0.24, 0.3], [0.29, 0.52], [0.2, 0.82], [0.04, 0.98]] as P2[]).map(([r, y]): P2 => [r, f.y + y * k]), 10, PORTAL, 0, true);
  }
  block(m, w, c - 2.2, c + 2.2, 4.42, 4.9, 0, 0.3, PORTAL); m.trim(w, [[c + 2.3, 5.08], [c - 2.3, 5.08]], [[-0.2, 0.1], [-0.14, 0.62], [-0.02, 0.86], [0.06, 0.9], [0.08, 0]], PORTAL);
  const seg = Array.from({ length: 15 }, (_, i): P2 => { const t = 1 - i / 7; return [c + 2.3 * t, 5.12 + 1.15 * (1 - t * t)]; }); m.panel(w, seg, 0.16, PORTAL); m.trim(w, seg, [[-0.24, 0.12], [-0.2, 0.55], [-0.04, 0.86], [0.08, 0.9], [0.1, 0]], PORTAL);
  m.panel(w, shift(slab(1.3, 5.2, 5.72), c, 0), 0.24, PORTAL); m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(w, c + e * 0.95, 5.45, 0.2), 0.26, 0.14, PORTAL, 1.4, e); leaf(m, tr(w, c + e * 0.5, 5.7, 0.2).multiply(turn(-e * 1.1)), 0.24, 0.5, 0.14, PORTAL); } });
  // dvojhlavá orlice s korunou nad klenákem
  m.fine(() => {
    const g = tr(w, c, 4.35, 0.5); m.mesh(new THREE.SphereGeometry(0.2, 10, 8), g.clone().multiply(new THREE.Matrix4().makeScale(1, 1.6, 0.7)), INK, true); m.panel(g, [[-0.12, -0.16], [0, -0.24], [0.12, -0.16], [0.12, 0.14], [-0.12, 0.14]], 0.16, GOLD);
    for (const e of [-1, 1]) { for (const [t, h] of [[0.35, 0.72], [0.75, 0.78], [1.15, 0.68], [1.6, 0.55], [2.05, 0.45]]) leaf(m, tr(g, e * 0.12, 0.02).multiply(turn(-e * t)), 0.22, h, 0.08, INK); m.rod(V(e * 0.05, 0.25, 0).applyMatrix4(g), V(e * 0.16, 0.48, 0.05).applyMatrix4(g), 0.06, INK, 6); const h = V(e * 0.2, 0.52, 0.06).applyMatrix4(g), b = V(e * 0.34, 0.48, 0.08).applyMatrix4(g); m.ball(h.x, h.y, h.z, 0.075, INK, 7); m.rod(h, b, 0.03, GOLD, 4, 0.005); m.rod(V(e * 0.1, -0.3, 0.04).applyMatrix4(g), V(e * 0.16, -0.55, 0.08).applyMatrix4(g), 0.03, GOLD, 5); }
    const q = V(0, 0.66, 0.04).applyMatrix4(g); m.loft(q.x, q.z, [[0.13, q.y], [0.2, q.y + 0.2], [0.12, q.y + 0.27], [0.02, q.y + 0.34]], 8, GOLD);
  });
  m.far(() => bud(m, tr(w, c, 3.95, 0.3), 1, 0.9, 0.2, INK));
  // josefinská deska z červeného mramoru v rámu s rozeklaným volutovým štítem
  for (const e of [-1, 1]) { block(m, w, c + e * 1.55 - 0.3, c + e * 1.55 + 0.3, 6.6, 10.15, 0, 0.14, SANDTRIM); m.fine(() => { for (let i = 0; i < 9; i++) leaf(m, tr(w, c + e * 1.55, 9.7 - i * 0.2, 0.14).multiply(at(0, 0, 0, 0)).multiply(new THREE.Matrix4().makeRotationX(Math.PI)), 0.16, 0.24, -0.06, CARVED); }); volute(m, tr(w, c + e * 1.0, 11.0, 0.04), 0.24, 0.24, SANDTRIM, 1.4, -e); m.trim(w, e > 0 ? [[c + 1.95, 10.42], [c + 1.45, 10.62], [c + 1.0, 11.24]] : [[c - 1.0, 11.24], [c - 1.45, 10.62], [c - 1.95, 10.42]], [[-0.16, 0], [-0.14, 0.2], [0, 0.26], [0.02, 0]], SANDTRIM); }
  m.trim(w, [[c + 2, 10.4], [c - 2, 10.4]], [[-0.3, 0], [-0.26, 0.18], [-0.1, 0.24], [-0.04, 0.4], [0.02, 0.42], [0.04, 0]], SANDTRIM); m.fine(() => { m.trim(w, ellipse(c, 11.05, 0.24, 0.24, 16), [[0, 0], [0, 0.07], [0.06, 0.07], [0.08, 0]], SANDTRIM, true); star(m, tr(w, c, 11.05, 0.02), 0.22, SANDTRIM, 12, 0.7); });
  m.panel(w, shift(slab(2.3, 7.75, 9.95), c, 0), 0.12, RED); m.trim(w, shift(slab(2.3, 7.75, 9.95), c, 0), [[0, 0.02], [0, 0.18], [0.1, 0.2], [0.14, 0.02]], RED, true); block(m, w, c - 1.3, c + 1.3, 7.45, 7.66, 0, 0.3, RED);
  m.fine(() => {
    for (const [i, t] of ['INSTRUCTIONI CLERI', 'RELIGIONIS FIRMAMENTO', 'VOVIT', 'IOSEPHUS II AUGUSTUS', 'MDCCLXXXIII'].entries()) lettering(m, tr(w, c, 9.52 - i * 0.37, 0.13), t, 0.12, GOLD, 0.16);
    for (const e of [-1, 1]) { block(m, w, c + e * 0.95 - 0.16, c + e * 0.95 + 0.16, 7.0, 7.45, 0, 0.18, RED); for (const y of [7.36, 9.86]) { const p = P(c + e * 0.95, y, 0.24); m.ball(p.x, p.y, p.z, 0.08, GOLD, 8); } leaf(m, tr(w, c + e * 0.3, 7.42, 0.08).multiply(turn(e * 2.2)), 0.22, 0.5, 0.1, RED); }
  });
  // sdružené okno pod římsou, průduchy schodiště u kostela, vysoký řád
  holes.push(...twin(w, 11.75, 13.6)); block(m, w, c - 1.5, c + 1.5, 11.4, 11.55, 0, 0.2, SANDTRIM);
  for (const y of slit.y) { const o = shift(slab(0.32, y, y + 0.95), slit.x, 0); holes.push(o); m.reveal(w, o, 0, -0.35, SAND); m.panel(w, o, -0.34, { color: '#2b2620', kind: KIND.paint }); }
  m.wall(w, [[-0.35, -2], [len, -2], [len, top], [-0.35, top]], holes, SAND);
  for (const x of order) giant(m, tr(w, x, 0), true);
  entablature(m, w, -0.3, len, top);
  // štít se sdruženým oknem, volutami, kamennými koulemi a sedlovou střechou kolmo k ulici
  const g = tr(w, 0, 0, -0.1), Q = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(g), { half: h, wall: y1, apex } = G;
  m.wall(g, [[c - h, top], [c + h, top], [c + h, y1], [c - h, y1]], twin(g, top + 0.75, top + 1.85), SAND);
  for (const e of [-1, 1]) {
    const A = Q(c + e * h, top, 0), B = Q(c + e * h, top, -G.back), C = Q(c + e * h, y1, -G.back), D = Q(c + e * h, y1, 0); if (e > 0) m.quad(A, B, C, D, SAND); else m.quad(B, A, D, C, SAND);
    block(m, g, c + e * (h - 0.32) - 0.28, c + e * (h - 0.32) + 0.28, top, y1 - 0.4, 0, 0.12, SANDTRIM); volute(m, tr(g, c + e * (h + 0.32), top + 0.42, -0.2), 0.34, 0.3, SANDTRIM, 1.5, e); m.fine(() => leaf(m, tr(g, c + e * (h + 0.12), top + 0.7, -0.05).multiply(turn(-e * 0.1)), 0.3, 1.1, 0.06, SANDTRIM));
    const p = Q(c + e * (h + 0.05), y1 + 0.35, -0.2); m.box(p.x, p.z, 0.4, 0.4, p.y - 0.3, p.y + 0.25, SANDTRIM, site.a - a); m.ball(p.x, p.y + 0.5, p.z, 0.27, BALL, 12);
  }
  m.trim(g, [[c + h, y1], [c - h, y1]], [[-0.42, 0], [-0.4, 0.12], [-0.16, 0.16], [-0.08, 0.38], [0.04, 0.42], [0.06, 0]], SANDTRIM); m.fine(() => { for (let i = 0; i < 16; i++) { const x = c - h + (i + 0.5) / 16 * 2 * h; block(m, g, x - 0.08, x + 0.08, y1 - 0.36, y1 - 0.18, 0.1, 0.26, SANDTRIM); } });
  m.panel(g, [[c - h - 0.1, y1], [c + h + 0.1, y1], [c, apex - 0.25]], 0.06, SAND); m.trim(g, [[c + h + 0.4, y1 + 0.02], [c, apex], [c - h - 0.4, y1 + 0.02]], [[-0.3, 0.05], [-0.26, 0.26], [-0.04, 0.42], [0.08, 0.46], [0.1, -0.2]], SANDTRIM);
  { const o = ellipse(c, y1 + 0.95, 0.4, 0.24, 16); m.trim(g, o, [[0, 0.05], [0, 0.14], [0.12, 0.12], [0.16, 0.05]], SANDTRIM, true); m.panel(g, o, 0.07, GLASS); }
  { const p = Q(c, apex, -0.15); m.box(p.x, p.z, 0.4, 0.4, p.y - 0.2, p.y + 0.3, SANDTRIM, site.a - a); m.ball(p.x, p.y + 0.56, p.z, 0.3, BALL, 12); }
  for (const e of [-1, 1]) { const A = Q(c, apex + 0.08, 0.3), B = Q(c + e * (h + 0.45), y1 + 0.06, 0.3), C = Q(c + e * (h + 0.45), y1 + 0.06, -G.back), D = Q(c, apex + 0.08, -G.back); if (e > 0) m.quad(B, C, D, A, TILE); else m.quad(A, D, C, B, TILE); }
  m.rod(Q(c, apex + 0.1, 0.2), Q(c, apex + 0.1, -G.back), 0.14, TILE, 6); m.panel(tr(w, 0, 0, -0.1 - G.back).multiply(at(0, 0, 0, Math.PI)), [[-c - h, top], [-c + h, top], [-c + h, y1], [-c, apex], [-c - h, y1]], 0, SAND);
  // zbylé pásy střechy po stranách štítu
  m.quad(P(-0.1, top + 0.04, 0.6), P(len, top + 0.04, 0.6), P(len, 19, -G.back), P(-0.1, 19, -G.back), TILE);
}

/** uliční průčelí koleje mezi vrcholy obrysu z OSM (stejná poloha i dorovnání výšky jako v běžném modelu) */
function frontage(m: Mason, ax: number, az: number, bx: number, bz: number, depth: number, bays: number, west = false): void {
  const len = Math.hypot(bx - ax, bz - az), a = Math.atan2(bz - az, bx - ax), local = (x: number, z: number): P2 => { const dx = x - site.c[0], dz = z - site.c[1], c = Math.cos(site.a), s = Math.sin(site.a); return [dx * c + dz * s, -dx * s + dz * c]; };
  const [u, v] = local((ax + bx) / 2, (az + bz) / 2), base = m.ground(u, v), k = 1 + Math.max(0, m.ground(...local(-480.9, 138.9)) - base) / 15.6, w = at(u, base, v, site.a - a).multiply(new THREE.Matrix4().makeScale(1, k, 1)).multiply(at(0, 0, 0.18));
  const L = len / 2, step = len / bays, X = (i: number) => (i + 0.5) * step - L, holes: P2[][] = [], P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(w), top = 15.6;
  for (let i = 0; i < bays; i++) {
    const x = X(i), rows: [number, number, number][] = [[1.6, 3.9, 1.35], [6.3, 9.4, 1.5], [11.9, 13.5, 1.4]];
    for (const [j, [y0, y1, b]] of rows.entries()) {
      holes.push(opening(m, w, shift(slab(b, y0, y1), x, 0), 0.35, SAND, SANDTRIM, FRAMES, 0.2)); block(m, w, x - b / 2 - 0.3, x + b / 2 + 0.3, y0 - 0.22, y0, 0, 0.2, SANDTRIM);
      if (j < 2) { // nadokenní římsa na konzolách se štukovou výplní
        const y = y1 + 0.75, q = b / 2 + 0.38; m.trim(w, [[x + q, y], [x - q, y]], [[-0.12, 0], [-0.1, 0.12], [0.02, 0.18], [0.06, 0.4], [0.18, 0.44], [0.2, 0]], SANDTRIM); m.fine(() => { for (const e of [-1, 1]) { block(m, w, x + e * (q - 0.14) - 0.12, x + e * (q - 0.14) + 0.12, y - 0.6, y - 0.1, 0, 0.26, SANDTRIM); volute(m, tr(w, x + e * 0.3, y - 0.36, 0.03), 0.2, 0.06, CARVED, 1.2, e); } bud(m, tr(w, x, y - 0.6, 0.03), 0.3, 0.45, 0.12, CARVED); });
      } else m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(w, x + e * 0.4, y1 + 0.42, 0.04), 0.22, 0.1, CARVED, 1.2, e); leaf(m, tr(w, x + e * 0.55, y1 + 0.24, 0.04).multiply(turn(-e * 1.2)), 0.24, 0.5, 0.12, CARVED); } leaf(m, tr(w, x, y1 + 0.18, 0.05), 0.4, 0.5, 0.16, CARVED); });
      if (!j) m.fine(() => { for (let q = -2; q <= 2; q++) m.rod(P(x + q * 0.25, y0, 0.03), P(x + q * 0.25, y1, 0.03), 0.018, IRON, 4); for (const y of [0.25, 0.5, 0.75]) m.rod(P(x - b / 2, y0 + (y1 - y0) * y, 0.03), P(x + b / 2, y0 + (y1 - y0) * y, 0.03), 0.018, IRON, 4); });
    }
  }
  m.wall(w, [[-L, -2], [L, -2], [L, top], [-L, top]], holes, SAND);
  for (let i = 0; i <= bays; i++) giant(m, tr(w, Math.max(-L + 0.55, Math.min(L - 0.55, i * step - L)), 0), west);
  // kladí se zubořezem, okap a sedlová střecha
  entablature(m, w, -L, L, top);
  const R = 21, d = -depth / 2, E = L - depth / 2, roof = (...p: THREE.Vector3[]): void => { if (p.length === 4) m.quad(p[0], p[1], p[2], p[3], TILE); else m.tri(p[0], p[1], p[2], TILE); }, y = top + 0.02;
  roof(P(-L, y, 0.75), P(L, y, 0.75), P(E, R, d), P(-E, R, d)); roof(P(L, y, -depth - 0.3), P(-L, y, -depth - 0.3), P(-E, R, d), P(E, R, d)); roof(P(L, y, 0.75), P(L, y, -depth - 0.3), P(E, R, d)); roof(P(-L, y, -depth - 0.3), P(-L, y, 0.75), P(-E, R, d));
  m.rod(P(-E, R, d), P(E, R, d), 0.16, TILE, 6);
  if (west) for (let i = 0; i < bays; i += 2) { // zděné vikýře se štítem a kamennými šiškami
    const g = tr(w, X(i), 0, -0.25), o = shift(slab(1.1, top + 0.55, top + 1.95), 0, 0); m.wall(g, [[-1.65, top], [1.65, top], [1.65, 18], [-1.65, 18]], [o], SAND); opening(m, g, o, 0.25, SAND, SANDTRIM, FRAMES, 0.18);
    const Q = (x: number, h: number, z: number) => V(x, h, z).applyMatrix4(g); for (const e of [-1, 1]) { const A = Q(e * 1.65, top, 0), B = Q(e * 1.65, top, -2.6), C = Q(e * 1.65, 18, -2.6), D = Q(e * 1.65, 18, 0); if (e > 0) m.quad(A, B, C, D, SAND); else m.quad(B, A, D, C, SAND); block(m, g, e * 1.35 - 0.24, e * 1.35 + 0.24, top, 17.7, 0, 0.1, SANDTRIM); }
    m.trim(g, [[1.65, 18], [-1.65, 18]], [[-0.32, 0], [-0.3, 0.1], [-0.12, 0.14], [-0.06, 0.32], [0.04, 0.36], [0.06, 0]], SANDTRIM); m.panel(g, [[-1.7, 18], [1.7, 18], [0, 19.25]], 0.05, SAND); m.trim(g, [[1.95, 18.02], [0, 19.42], [-1.95, 18.02]], [[-0.2, 0.05], [-0.16, 0.22], [0, 0.32], [0.06, 0.36], [0.08, -0.2]], SANDTRIM); m.fine(() => m.trim(g, ellipse(0, 18.5, 0.26, 0.26, 12), [[-0.05, 0.05], [0, 0.12], [0.08, 0.1], [0.1, 0.05]], SANDTRIM, true)); m.panel(g, ellipse(0, 18.5, 0.24, 0.24, 12), 0.06, GLASS);
    m.quad(Q(0, 19.5, 0.2), Q(-2, 18.06, 0.2), Q(-2, 18.06, -4.4), Q(0, 19.5, -5.8), TILE); m.quad(Q(2, 18.06, 0.2), Q(0, 19.5, 0.2), Q(0, 19.5, -5.8), Q(2, 18.06, -4.4), TILE);
    for (const e of [-1, 1]) { const p = Q(e * 0.95, 18.75, -0.35); m.box(p.x, p.z, 0.44, 0.44, p.y - 0.2, p.y + 0.5 * k, SANDTRIM, site.a - a); m.loft(p.x, p.z, ([[0.1, 0.5], [0.08, 0.62], [0.24, 0.78], [0.3, 1.0], [0.24, 1.26], [0.06, 1.46]] as P2[]).map(([r, h]): P2 => [r, p.y + h * k]), 10, { color: '#857c6b', soot: 0.5 }, 0, true); }
  }
}

export function klementinum(m: Mason): void {
  tower(m);
  frontage(m, -445.6, 52.2, -479.3, 130.3, 13, 19, true);
  gatehouse(m);
  frontage(m, -352.1, 150.3, -321, 152.2, 12, 7);
}
