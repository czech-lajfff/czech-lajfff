// Cihelná brána na Vyšehradě a přilehlá hradba podrobně. Rozměry a korunu sdílí s běžným modelem (brickGatePlan.ts,
// brickGate.ts). Vnitřek průjezdu je zjednodušený: boční síně a schodiště za mřížemi model nemá.
import * as THREE from 'three';
import { GATE as G, WALL as W, WALL_LINE, crestPath, wallX } from '../../brickGatePlan';
import { crestQuads } from '../../brickGate';
import { IRON } from './gothic';
import { KIND, LAYER, at, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { V, block, tr } from './palace';
import { TURF_STONE, tufts } from './turf';

const INNER: Stone = { color: '#a87a62', kind: KIND.rubble, soot: 0.12 }, OLD: Stone = { color: '#8d5b48', kind: KIND.rubble, soot: 0.4 }, PALE: Stone = { color: '#9c8069', kind: KIND.rubble, soot: 0.26 }, RED: Stone = { color: '#a05c49', kind: KIND.rubble, soot: 0.16 };
const REDSTONE: Stone = { color: '#9a6a5f', soot: 0.24 }, STONE: Stone = { color: '#c9b68c', soot: 0.16 }, BAND: Stone = { color: '#8d8677', kind: KIND.ashlar, soot: 0.4 }, ROLL: Stone = { color: '#a0967f', soot: 0.36 }, VAULT: Stone = { color: '#8b6452', kind: KIND.rubble, soot: 0.3 };
const HOLE: Stone = { color: '#171513', kind: KIND.paint, rough: 0.9 }, OAK: Stone = { color: '#33363a', layer: LAYER.wood, rough: 0.7 }, SETTS: Stone = { color: '#8d857a', kind: KIND.setts, rough: 0.85 }, PATH: Stone = { color: '#c4b9a6', rough: 0.95 };
const BACK = at(G.xi, 0, 0, -Math.PI / 2), FRONT = at(G.xo, 0, 0, Math.PI / 2), F = G.floorIn, U = -3;
const TORUS: Profile = [[0, 0], [0.12, 0.02], [0.22, 0.1], [0.25, 0.2], [0.22, 0.31], [0.12, 0.4], [0, 0.45]];
const CORNICE: Profile = [[0, 0], [0.06, 0.05], [0.1, 0.16], [0.26, 0.2], [0.3, 0.3], [0.62, 0.34], [0.62, 0.48], [0.72, 0.54], [0.75, 0.6], [-0.3, 0.6]];

const arched = (x: number, w: number, y0: number, spring: number, crown: number, n = 14): P2[] => { const p = roundArch(w, spring, n, (crown - spring) / (w / 2)); p[0] = [-w / 2, y0]; p[1] = [w / 2, y0]; return shift(p, x, 0); };
const quad4 = (x: number, w: number, y0: number, y1: number): P2[] => shift([[-w / 2, y0], [w / 2, y0], [w / 2, y1], [-w / 2, y1]], x, 0);
/** klenáky kolem oblouku i svisle po ostění */
function voussoirs(m: Mason, f: THREE.Matrix4, x: number, w: number, spring: number, crown: number, n: number, t: number, out: number, s: Stone): void {
  const p = (a: number, k: number): P2 => [x + (w / 2 + k) * Math.cos(a), spring + (crown - spring + k) * Math.sin(a)];
  for (let i = 0; i < n; i++) {
    const a = Math.PI * i / n + 0.008, b = Math.PI * (i + 1) / n - 0.008, d = i === (n - 1) / 2 ? t * 1.18 : t * (i % 2 ? 0.94 : 1), q: P2[] = [p(a, 0), p(a, d), p(b, d), p(b, 0)];
    m.plate(f, q, [], 0, out, s); m.reveal(f, [...q].reverse(), out, 0, s);
  }
}
/** kvádrové ostění: střídavě delší a kratší kameny */
function quoins(m: Mason, f: THREE.Matrix4, x: number, w: number, y0: number, y1: number, h: number, t: number, out: number): void {
  const n = Math.round((y1 - y0) / h);
  for (const e of [-1, 1]) for (let i = 0; i < n; i++) { const a = y0 + (y1 - y0) * i / n, b = y0 + (y1 - y0) * (i + 1) / n - 0.015, l = i % 2 ? t : t * 0.72, z0 = x + e * w / 2, z1 = z0 + e * l; block(m, f, Math.min(z0, z1), Math.max(z0, z1), a, b, 0, out, STONE); }
}
/** zapuštěná mříž v okně */
function bars(m: Mason, f: THREE.Matrix4, x: number, w: number, y0: number, y1: number, z: number): void {
  m.fine(() => {
    const p = (a: number, b: number) => V(a, b, z).applyMatrix4(f), n = Math.round(w / 0.17);
    for (let i = 1; i < n; i++) m.rod(p(x - w / 2 + w * i / n, y0), p(x - w / 2 + w * i / n, y1), 0.014, IRON, 5);
    for (let y = y0 + 0.3; y < y1; y += 0.42) m.rod(p(x - w / 2, y), p(x + w / 2, y), 0.012, IRON, 5);
  });
}

function innerFront(m: Mason): void {
  const { arch, door, upper: o, lower: l, hz } = G, spring = F + arch.crownIn - arch.w / 2, crown = F + arch.crownIn;
  const main = arched(0, arch.w, U, spring, crown), sides = [-1, 1].map((e) => quad4(e * door.z, door.w, U, F + door.hIn));
  const ups = o.z.map((z) => arched(z, o.w, F + o.sill, F + o.crown - 0.55, F + o.crown, 10)), lows = l.z.map((z) => quad4(z, l.w, F + l.sill, F + l.top));
  const face: P2[] = [[-hz, U], [hz, U], [hz, G.deck - 0.4], [-hz, G.deck - 0.4]];
  m.wall(BACK, face, [main, ...sides, ...ups, ...lows], INNER);
  m.reveal(BACK, main, 0, -0.85, STONE); for (const h of sides) m.reveal(BACK, h, 0, -0.85, STONE);
  for (const [i, h] of ups.entries()) {
    const x = o.z[i]; m.reveal(BACK, h, 0, -0.8, INNER); m.panel(BACK, h, -0.8, HOLE);
    // kamenný rám s křížovým sloupkem
    for (const e of [-1, 1]) block(m, BACK, x + e * (o.w / 2 - 0.12) - 0.12, x + e * (o.w / 2 - 0.12) + 0.12, F + o.sill, F + o.crown - 0.35, -0.8, -0.62, STONE);
    block(m, BACK, x - 0.11, x + 0.11, F + o.sill, F + o.crown - 0.12, -0.8, -0.6, STONE); block(m, BACK, x - o.w / 2, x + o.w / 2, F + o.sill, F + o.sill + 0.12, -0.8, -0.58, STONE);
    for (const e of [-1, 1]) bars(m, BACK, x + e * 0.5, 0.78, F + o.sill + 0.12, F + o.crown - 0.35, -0.68);
    // cihelný pás nad oknem
    voussoirs(m, BACK, x, o.w, F + o.crown - 0.55, F + o.crown, 25, 0.42, 0.015, { ...INNER, color: '#b08a70', kind: KIND.plain });
  }
  const frame = (x: number) => {
    const w = l.w, h = quad4(x, w, F + l.sill, F + l.top); m.panel(BACK, h, -0.3, HOLE); bars(m, BACK, x, w, F + l.sill, F + l.top, -0.12);
    for (const e of [-1, 1]) block(m, BACK, x + e * (w / 2 + 0.1) - 0.1, x + e * (w / 2 + 0.1) + 0.1, F + l.sill, F + l.top, -0.3, 0.05, STONE);
    block(m, BACK, x - w / 2 - 0.2, x + w / 2 + 0.2, F + l.top, F + l.top + 0.22, -0.3, 0.06, STONE); block(m, BACK, x - w / 2 - 0.26, x + w / 2 + 0.26, F + l.sill - 0.2, F + l.sill, -0.3, 0.12, STONE);
  };
  for (const [i, h] of lows.entries()) { m.reveal(BACK, h, 0, -0.3, INNER); frame(l.z[i]); }
  // hlavní oblouk s patkami, ostění a nárožníky
  voussoirs(m, BACK, 0, arch.w, spring, crown, 13, 0.56, 0.07, STONE); quoins(m, BACK, 0, arch.w, F, spring - 0.32, 0.42, 0.56, 0.07);
  for (const e of [-1, 1]) { const x = e * (arch.w / 2 + 0.3); block(m, BACK, x - 0.4, x + 0.4, spring - 0.32, spring - 0.02, 0, 0.13, STONE); block(m, BACK, x - 0.42, x + 0.42, F - 0.4, F + 0.42, 0, 0.16, STONE); m.loft(G.xi - 0.25, e * (arch.w / 2 + 0.02), [[0.24, F - 0.3], [0.24, F + 0.35], [0.17, F + 0.5], [0, F + 0.56]], 12, STONE, 0, true); }
  for (const e of [-1, 1]) {
    const x = e * door.z; quoins(m, BACK, x, door.w, F, F + door.hIn, 0.36, 0.46, 0.06);
    const h = F + door.hIn; for (const [a, b, c, d] of [[-0.2, 0.2, -0.26, 0.26], [0.22, 0.66, 0.28, 0.9], [0.68, 1.08, 0.92, 1.08], [-0.66, -0.22, -0.9, -0.28], [-1.08, -0.68, -1.08, -0.92]]) { const y1 = Math.abs(a + b) < 0.1 ? 0.54 : 0.44, q: P2[] = [[x + a, h], [x + b, h], [x + d, h + y1], [x + c, h + y1]]; m.plate(BACK, q, [], 0, 0.07, STONE); m.reveal(BACK, [...q].reverse(), 0.07, 0, STONE); }
  }
  // kamenný sokl mezi otvory
  for (const e of [-1, 1]) for (const [a, b] of [[arch.w / 2 + 0.72, door.z - door.w / 2 - 0.46], [door.z + door.w / 2 + 0.46, G.wing]]) if (b > a) block(m, BACK, Math.min(e * a, e * b), Math.max(e * a, e * b), U, F + 0.38, 0, 0.07, STONE);
  for (const z of G.spouts) { block(m, BACK, z - 0.2, z + 0.2, F + 7.66, F + 7.8, 0, 0.62, STONE); for (const e of [-1, 1]) block(m, BACK, z + e * 0.15 - 0.05, z + e * 0.15 + 0.05, F + 7.8, F + 8.06, 0, 0.58, STONE); m.fine(() => m.rod(V(G.xi, F + 7.98, z), V(G.xi - 0.72, F + 7.9, z), 0.075, IRON, 10)); }
  // boky tělesa a křídla
  for (const e of [-1, 1]) {
    m.wall(at(0, 0, e * hz, e > 0 ? 0 : Math.PI), (e > 0 ? [[G.xi, F + 4], [2, F + 4], [2, G.deck - 0.4], [G.xi, G.deck - 0.4]] : [[-2, F + 4], [-G.xi, F + 4], [-G.xi, G.deck - 0.4], [-2, G.deck - 0.4]]) as P2[], [], INNER);
    const x0 = e > 0 ? hz : -G.wing, x1 = e > 0 ? G.wing : -hz, win = e < 0 ? [quad4(G.wingWindow, l.w, F + l.sill, F + l.top)] : [];
    m.wall(BACK, [[x0, U], [x1, U], [x1, G.wingTop - 0.3], [x0, G.wingTop - 0.3]], win, INNER); for (const h of win) { m.reveal(BACK, h, 0, -0.3, INNER); frame(G.wingWindow); }
    m.wall(at(0, 0, e * G.wing, e > 0 ? 0 : Math.PI), (e > 0 ? [[G.xi, U], [G.xi + 0.8, U], [G.xi + 0.8, G.wingTop - 0.3], [G.xi, G.wingTop - 0.3]] : [[-G.xi - 0.8, U], [-G.xi, U], [-G.xi, G.wingTop - 0.3], [-G.xi - 0.8, G.wingTop - 0.3]]) as P2[], [], INNER);
    m.box(G.xi + 0.4, (x0 + x1) / 2, 0.8, x1 - x0, G.wingTop - 0.4, G.wingTop, STONE); m.course([[G.xi, x1], [G.xi, x0]], TORUS, G.wingTop - 0.42, STONE, false);
  }
  // oblá římsa a zábradlí s kamennými patkami
  const plan: P2[] = [[-1.5, hz], [G.xi, hz], [G.xi, -hz], [-1.5, -hz]]; m.course(plan, TORUS, G.deck - 0.45, STONE, false);
  m.box(G.xi + 0.4, 0, 0.82, hz * 2, G.deck - 0.4, G.deck + 0.03, STONE); for (const e of [-1, 1]) m.box((G.xi - 1.5) / 2, e * (hz - 0.35), -1.5 - G.xi, 0.7, G.deck - 0.4, G.deck + 0.03, STONE);
  m.fine(() => {
    const r: P2[] = [[-1.5, -hz + 0.3], [G.xi + 0.35, -hz + 0.3], [G.xi + 0.35, hz - 0.3], [-1.5, hz - 0.3]];
    for (let i = 0; i < 3; i++) {
      const [a, b] = [r[i], r[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.round(L / 1.9);
      for (const y of [0.55, 1.08]) m.rod(V(a[0], G.deck + y, a[1]), V(b[0], G.deck + y, b[1]), y > 1 ? 0.03 : 0.02, IRON, 6);
      for (let j = 0; j <= n; j++) { const x = a[0] + (b[0] - a[0]) * j / n, z = a[1] + (b[1] - a[1]) * j / n; m.rod(V(x, G.deck, z), V(x, G.deck + 1.08, z), 0.028, IRON, 6); m.box(x, z, 0.22, 0.22, G.deck, G.deck + 0.1, STONE); }
    }
  });
}

function passage(m: Mason): void {
  const { arch, door } = G, x0 = G.xi + 0.85, x1 = G.xo - 0.9, w = arch.w + 0.5, f = tr(BACK, 0, 0, -0.85), L = x1 - x0;
  const main = arched(0, w, U, F + 2.6, F + 4.3), sides = [-1, 1].map((e) => quad4(e * door.z, door.w, U, F + door.hIn + 0.2));
  // čela tělesa za vnitřním lícem a za portálem, klenba a stěny průchodů
  for (const [g, big] of [[f, main], [tr(FRONT, 0, 0, -0.9), main]] as const) m.wall(g, [[-G.hz, U], [G.hz, U], [G.hz, F + 5], [-G.hz, F + 5]], [big, ...sides], VAULT);
  for (const h of [main, ...sides]) m.reveal(f, h, 0, -L, VAULT);
  // klenební pasy
  for (const t of [0.25, 0.5, 0.75]) for (const e of [-1, 1]) m.box(x0 + L * t, e * (w / 2 - 0.06), 0.6, 0.14, 0, F + 2.6, VAULT);
  const s = door.z + door.w / 2; m.quad(V(G.xo + 0.6, 0.02, -s), V(G.xi - 0.3, F + 0.02, -s), V(G.xi - 0.3, F + 0.02, s), V(G.xo + 0.6, 0.02, s), SETTS);
}

function portal(m: Mason): void {
  const { arch, door, portal: p } = G, spring = arch.crownOut - arch.w / 2, main = arched(0, arch.w, U, spring, arch.crownOut), sides = [-1, 1].map((e) => quad4(e * door.z, door.w, U, door.hOut));
  m.wall(FRONT, [[-p.half, U], [p.half, U], [p.half, p.cornice], [-p.half, p.cornice]], [main, ...sides], RED);
  for (const h of [main, ...sides]) m.reveal(FRONT, h, 0, -0.9, RED);
  voussoirs(m, FRONT, 0, arch.w, spring, arch.crownOut, 17, 0.85, 0.09, { ...RED, kind: KIND.plain }); 
  { const q: P2[] = [[-0.32, arch.crownOut], [0.32, arch.crownOut], [0.5, p.cap - 0.05], [-0.5, p.cap - 0.05]]; m.plate(FRONT, q, [], 0, 0.2, RED); m.reveal(FRONT, [...q].reverse(), 0.2, 0, RED); }
  for (const e of [-1, 1]) {
    const x = e * door.z; for (const [a, b, c, d] of [[-0.17, 0.17, -0.24, 0.24], [0.19, 0.62, 0.26, 0.86], [-0.62, -0.19, -0.86, -0.26]]) { const q: P2[] = [[x + a, door.hOut], [x + b, door.hOut], [x + d, door.hOut + 0.9], [x + c, door.hOut + 0.9]]; m.plate(FRONT, q, [], 0, 0.08, RED); m.reveal(FRONT, [...q].reverse(), 0.08, 0, RED); }
    for (const [a, b] of p.pilasters) {
      const z0 = e > 0 ? a : -b, z1 = e > 0 ? b : -a, n = 5;
      // bosované pásy s hlubokou spárou
      block(m, FRONT, z0 + 0.03, z1 - 0.03, p.plinth, p.cap - 0.35, 0, 0.24, RED);
      for (let i = 0; i < n; i++) { const h = (p.cap - 0.35 - p.plinth) / n; block(m, FRONT, z0, z1, p.plinth + i * h + 0.04, p.plinth + (i + 1) * h - 0.04, 0, 0.31, RED); }
      block(m, FRONT, z0 - 0.1, z1 + 0.1, U, p.plinth - 0.24, 0, 0.48, REDSTONE); block(m, FRONT, z0 - 0.06, z1 + 0.06, p.plinth - 0.24, p.plinth - 0.1, 0, 0.43, REDSTONE); block(m, FRONT, z0 - 0.02, z1 + 0.02, p.plinth - 0.1, p.plinth, 0, 0.37, REDSTONE);
      for (const [y, h, o] of [[-0.35, 0.1, 0.04], [-0.25, 0.12, 0.1], [-0.13, 0.13, 0.17]]) block(m, FRONT, z0 - o, z1 + o, p.cap + y, p.cap + y + h, 0, 0.31 + o, REDSTONE);
      block(m, FRONT, z0, z1, p.cap, p.cornice, 0, 0.3, RED);
      // lizény nástavce a zapuštěná pole mezi nimi
      block(m, FRONT, z0 - 0.05, z1 + 0.05, p.corniceTop, p.attic - 0.2, -0.05, 0.14, OLD);
    }
    const y0 = door.hOut + 1.2, y1 = p.cap - 0.2; m.trim(FRONT, [[x - 0.72, y0], [x + 0.72, y0], [x + 0.72, y1], [x - 0.72, y1], [x - 0.72, y0]], [[0, 0], [0, 0.03], [0.05, 0.03], [0.06, 0]], RED);
  }
  const X = G.xo + 0.02, h = p.half, plan: P2[] = [[X - 0.9, -h], [X, -h], [X, h], [X - 0.9, h]]; 
  m.course(plan, CORNICE, p.cornice, REDSTONE, false); m.box(X - 0.45, 0, 0.9, h * 2, p.cornice, p.corniceTop, REDSTONE);
  m.wall(FRONT, [[-h, p.corniceTop], [h, p.corniceTop], [h, p.attic], [-h, p.attic]], [], OLD); m.box(X - 0.5, 0, 1.1, h * 2 + 0.1, p.attic - 0.2, p.attic, REDSTONE);
  m.wall(tr(FRONT, 0, 0, -0.95).multiply(at(0, 0, 0, Math.PI)), [[-h, G.deck - 0.3], [h, G.deck - 0.3], [h, p.attic], [-h, p.attic]], [], OLD);
  for (const [a, b] of [[-h + 1.35, -3], [-1.6, 1.6], [3, h - 1.35]]) m.trim(FRONT, [[a, p.corniceTop + 0.35], [b, p.corniceTop + 0.35], [b, p.attic - 0.45], [a, p.attic - 0.45], [a, p.corniceTop + 0.35]], [[0, 0], [0, 0.05], [0.1, 0.05], [0.12, 0]], OLD);
  for (const e of [-1, 1]) { const a = e > 0 ? h : -p.notch - 0.2, b = e > 0 ? p.notch + 0.2 : -h; m.box(G.xo - 0.6, (a + b) / 2, 0.8, b - a, U, p.attic, OLD); m.box(G.xo - 0.46, e * (h - 0.05), 0.9, 0.1, U, p.attic, RED); }
  // prkenná výplň oblouku a otevřená vrata s kováním
  const lun = main.map(([x, y]) => [x, Math.max(y, spring - 0.2)] as P2), g = tr(FRONT, 0, 0, -0.55); m.panel(g, lun, 0, OAK); m.panel(tr(g, 0, 0, -0.1).multiply(at(0, 0, 0, Math.PI)), lun, 0, OAK); block(m, g, -arch.w / 2, arch.w / 2, spring - 0.42, spring - 0.18, -0.12, 0.12, OAK);
  for (const e of [-1, 1]) {
    const z = e * (arch.w / 2 + 0.02); m.box(G.xo - 1.75, z, 1.45, 0.1, 0.35, spring - 0.45, OAK);
    m.fine(() => { for (let i = 0; i < 9; i++) for (const s of [0, 1]) { const y = 0.6 + i * 0.44; if (y + 0.4 < spring - 0.45) m.rod(V(G.xo - 2.45 + s * 0.72, y, z - e * 0.06), V(G.xo - 1.77 + s * 0.72, y + 0.4, z - e * 0.06), 0.022, OAK, 4); } });
    m.loft(G.xo + 0.18, e * (arch.w / 2 - 0.02), [[0.26, -0.3], [0.24, 0.5], [0.16, 0.7], [0, 0.78]], 12, STONE, 0, true);
  }
}

function rampart(m: Mason, from: number, to: number): void {
  const n = Math.round((to - from) / 9), face = (y: number) => W.batter * (W.cordon - y) / W.cordon, [b0, b1] = W.band;
  for (let i = 0; i < n; i++) {
    const a = from + (to - from) * i / n, b = from + (to - from) * (i + 1) / n, xa = wallX(a), xb = wallX(b);
    const strip = (y0: number, o0: number, y1: number, o1: number, s: Stone) => m.quad(V(xb + o0, y0, b), V(xa + o0, y0, a), V(xa + o1, y1, a), V(xb + o1, y1, b), s);
    strip(W.foot, face(W.foot), b0, face(b0), PALE); strip(b0, face(b0), b0, face(b0) + 0.08, BAND); strip(b0, face(b0) + 0.08, b1, face(b1) + 0.08, BAND); strip(b1, face(b1) + 0.08, b1 + 0.06, face(b1), BAND);
    strip(b1 + 0.06, face(b1), W.cordon, 0, OLD);
    strip(W.cordon, 0, W.parapet - 0.12, -0.05, OLD); strip(W.parapet - 0.12, 0.05, W.parapet, 0.05, ROLL); strip(W.parapet - 0.12, -0.05, W.parapet - 0.12, 0.05, ROLL); strip(W.parapet, 0.05, W.parapet, -0.65, ROLL); strip(W.parapet, -0.65, W.crest - 0.3, -0.6, INNER);
  }
  // oblý kordon po kratších kusech, dlouhé trojúhelníky by se při stínování lámaly
  for (let i = 0; i < n; i++) { const a = from + (to - from) * i / n, b = from + (to - from) * (i + 1) / n; m.course([[wallX(a), a], [wallX(b), b]], TORUS, W.cordon - 0.42, ROLL, false); }
  for (const [z, e] of [[from, -1], [to, 1]]) {
    const x = wallX(z), q: P2[] = [[x - 2.4, W.foot], [x + face(W.foot) + 0.08, W.foot], [x + 0.08, W.cordon], [x, W.parapet], [x - 2.4, W.parapet]];
    m.wall(at(0, 0, z, e > 0 ? 0 : Math.PI), e > 0 ? q : q.map(([a, y]) => [-a, y] as P2).reverse(), [], OLD);
  }
}

export function brickGate(m: Mason): void {
  innerFront(m); passage(m); portal(m);
  const p = G.portal; rampart(m, WALL_LINE[0][0], -p.notch); rampart(m, p.notch, WALL_LINE[WALL_LINE.length - 1][0]);
  // střílna vedle portálu
  const x = wallX(9.3) + 0.62; m.box(x + 0.02, 9.3, 0.2, 1.5, 5.35, 6.4, STONE); m.box(x + 0.09, 9.3, 0.1, 1.05, 5.58, 6.18, HOLE);
  const top = crestQuads(-1), put = (q: number[], s: Stone) => m.quad(V(q[0], q[1], q[2]), V(q[3], q[4], q[5]), V(q[6], q[7], q[8]), V(q[9], q[10], q[11]), s);
  for (const q of top.grass) put(q, TURF_STONE); for (const q of top.path) put(q, PATH);
  // u pěšiny a u parapetu, kudy se chodí, je tráva hustší než na vzdáleném svahu
  tufts(m, top.grass, 45_000, (x, z) => { const d = Math.abs(x - crestPath(z)); return d < 1.2 ? 0 : d < 4 ? 1 : 0.15; }, 1412);
}
