// Černínský palác v Ultra: třicet korintských polosloupů na pilířích s diamantovou bosáží, střídavé frontony, portály
// s průběžným balkonem, zahradní lodžie nad dvěma velkými oblouky a volská oka. Rozměry sdílí s běžným modelem
// czerninPlan.ts. Socha v zahradní nice je obecná postava; vlajky ani státní znak model nenese.
import * as THREE from 'three';
import { centerMason } from '../../modelCenter';
import { CENTER, AXES, BALCONY, CHIMNEYS, COLUMN, COLUMNS, EDGE, EYES, FACES, FRONT, HALF, LOGGIA, MODERN_BLOCKS, MODERN_FACES, PAVILION, PIER, POLES, POLE_TOP, PORCH, PORTAL, PORTICO, ROOFS, SIDE_PORTALS, TOWER_AXES, TOWER_PILASTERS, Y, axis, up, type Face, type P3, type Win, type XZ } from '../../czerninPlan';
import { COPPER, CLEAR as GLASS, IRON, slab } from './gothic';
import { KIND, LAYER, at, jambs, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { ATTIC_BASE, leaf, turned, volute } from './ornament';
import { V, block, bud, palace, scaled, tr } from './palace';
import { place, type Statues } from './statues';

const WALL: Stone = { color: '#d5d0c7', layer: LAYER.stucco, rough: 0.94, soot: 0.1 }, TRIM: Stone = { color: '#dbd6cc', layer: LAYER.stucco, rough: 0.92, soot: 0.16 }, STONE: Stone = { color: '#cac3b8', rough: 0.92, soot: 0.22 }, PLAIN: Stone = { color: '#d4cec5', layer: LAYER.stucco, rough: 0.95, soot: 0.08 };
const TILES: Stone = { color: '#b5583f', layer: LAYER.tile, rough: 0.86 }, SASH: Stone = { color: '#7a5e45', layer: LAYER.wood, rough: 0.6 }, DOOR: Stone = { color: '#5d3b26', layer: LAYER.wood, rough: 0.55 }, SHADE: Stone = { color: '#2a2622', kind: KIND.paint }, MODERN: Stone = { color: '#c5bfb5', layer: LAYER.stucco, rough: 0.95 }, FLAT: Stone = { color: '#8f8a82', kind: KIND.paint, rough: 0.9 }, FIGURE: Stone = { color: '#d6d0c5', rough: 0.88, soot: 0.3 };
type M4 = THREE.Matrix4;
const P = palace({ rustic: STONE, trim: TRIM }), frame = (f: Face): M4 => at(f.at[0], 0, f.at[1], f.yaw), turn = (f: M4, a: number): M4 => f.clone().multiply(new THREE.Matrix4().makeRotationZ(a));
/** římsa podél lomené čáry zleva doprava při pohledu zvenku */
const run = (m: Mason, line: XZ[], profile: Profile, y: number, s: Stone): void => m.course([...line].reverse(), profile, y, s, false);
/** rámec stěny od a k b zleva doprava */
const wallAt = (a: XZ, b: XZ): { g: M4; len: number } => ({ g: at(a[0], 0, a[1], Math.atan2(-(b[1] - a[1]), b[0] - a[0])), len: Math.hypot(b[0] - a[0], b[1] - a[1]) });

/** diamantová bosáž: řady jehlanů na vazbu, výřezy pro otvory */
function diamonds(m: Mason, g: M4, x0: number, x1: number, y0: number, y1: number, size: number, proud: number, cuts: P2[][] = []): void {
  const rows = Math.max(1, Math.round((y1 - y0) / 0.64)), h = (y1 - y0) / rows, n = Math.max(1, Math.round((x1 - x0) / size)), w = (x1 - x0) / n, p = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(g);
  for (let j = 0; j < rows; j++) {
    const c = y0 + j * h + 0.025, d = y0 + (j + 1) * h - 0.025, edges = j % 2 ? [0, ...Array.from({ length: n }, (_, i) => i + 0.5), n] : Array.from({ length: n + 1 }, (_, i) => i);
    for (let i = 1; i < edges.length; i++) {
      let a = x0 + edges[i - 1] * w + 0.025, b = x0 + edges[i] * w - 0.025;
      for (const [[u0, v0], [u1, v1]] of cuts) if (d > v0 && c < v1) { if (a >= u0 && b <= u1) b = a; else if (a < u0 && b > u0) b = u0; else if (a < u1 && b > u1) a = u1; }
      if (b - a < 0.12) continue; const k = Math.min(proud, (b - a) * 0.3), top = p((a + b) / 2, (c + d) / 2, k), q = [p(a, c, 0), p(b, c, 0), p(b, d, 0), p(a, d, 0)]; for (let e = 0; e < 4; e++) m.tri(q[e], q[(e + 1) % 4], top, STONE);
    }
  }
}
/** segmentový fronton nad oknem */
function segment(m: Mason, f: M4, w: number, rise: number, d: number): void {
  const half = w / 2, r = (half * half + rise * rise) / (2 * rise), t = Math.asin(half / r), n = 10, arc = Array.from({ length: n + 1 }, (_, i): P2 => { const a = t - 2 * t * i / n; return [r * Math.sin(a), rise - r + r * Math.cos(a)]; });
  m.panel(f, [[-half, 0], [half, 0], ...arc.slice(1, -1)], 0.08, TRIM); m.trim(f, arc, [[-0.03, 0.04], [0, d * 0.6], [0.06, d], [0.13, d], [0.15, 0]], TRIM); m.trim(f, [[-half - 0.12, 0], [half + 0.12, 0]], [[0, 0], [0, d], [0.07, d * 0.8], [0.12, 0]], TRIM);
}
/** stěna s řadami obdélníkových otvorů po pásech: čisté čtyřúhelníky místo triangulace desítek děr v jedné ploše */
function panes(m: Mason, g: M4, L: number, y0: number, y1: number, holes: P2[][], s: Stone): void {
  const box = holes.map((h) => [Math.min(...h.map((p) => p[0])), Math.max(...h.map((p) => p[0])), Math.min(...h.map((p) => p[1])), Math.max(...h.map((p) => p[1]))]), cuts = [...new Set([y0, y1, ...box.flatMap((b) => [b[2], b[3]])].map((v) => Math.min(y1, Math.max(y0, v)).toFixed(3)))].map(Number).sort((a, b) => a - b), q = (a: number, b: number, c: number, d: number): void => { if (b - a > 1e-3) m.quad(V(a, c, 0).applyMatrix4(g), V(b, c, 0).applyMatrix4(g), V(b, d, 0).applyMatrix4(g), V(a, d, 0).applyMatrix4(g), s, [[a, c], [b, c], [b, d], [a, d]]); };
  for (let i = 1; i < cuts.length; i++) { const c = cuts[i - 1], d = cuts[i], mid = (c + d) / 2; let x = 0; for (const b of box.filter((e) => e[2] < mid && e[3] > mid).sort((e, f) => e[0] - f[0])) { q(x, b[0], c, d); x = Math.max(x, b[1]); } q(x, L, c, d); }
}
const FRAME: Profile = [[0, 0], [0, 0.07], [0.1, 0.09], [0.16, 0.14], [0.21, 0.12], [0.23, 0]];
/** okno: ostění, příčle, šambrána s uchy, parapet a fronton na konzolách; vrátí otvor do stěny */
function sash(m: Mason, g: M4, w: Win, plain = false): P2[] {
  const f = tr(g, w.x, w.y), a = w.w / 2, o = slab(w.w, 0, w.h), deep = 0.26; m.reveal(f, o, 0, -deep, plain ? PLAIN : TRIM); m.panel(f, o, -deep + 0.04, GLASS);
  const bar = (x0: number, x1: number, y0: number, y1: number, t = 0.05): void => block(m, f, x0, x1, y0, y1, -deep + 0.04, -deep + 0.04 + t, SASH);
  if (plain) { m.fine(() => { bar(-0.04, 0.04, 0, w.h); if (w.h > 1.8) bar(-a, a, w.h * 0.64, w.h * 0.64 + 0.07); }); return shift(o, w.x, w.y); }
  m.fine(() => {
    bar(-a, -a + 0.07, 0, w.h); bar(a - 0.07, a, 0, w.h); bar(-a, a, 0, 0.08); bar(-a, a, w.h - 0.08, w.h); bar(-0.05, 0.05, 0, w.h, 0.08); if (w.h > 2) { bar(-a, a, w.h * 0.64 - 0.05, w.h * 0.64 + 0.05, 0.08); for (const e of [-1, 1]) bar(e * a / 2 - a / 2, e * a / 2 + a / 2, w.h * 0.32 - 0.02, w.h * 0.32 + 0.02); }
    if (w.bars) for (let i = 0; i <= 5; i++) { // mříž kosočtverců
      const u = -a + i / 5 * w.w; m.rod(V(u, 0, 0.02).applyMatrix4(f), V(u, w.h, 0.02).applyMatrix4(f), 0.017, IRON, 4); if (i < 5) for (const e of [-1, 1]) m.rod(V(-e * a, i / 5 * w.h, 0.02).applyMatrix4(f), V(e * a, (i + 1) / 5 * w.h, 0.02).applyMatrix4(f), 0.015, IRON, 4);
    }
  });
  m.trim(f, o, FRAME, TRIM, true); if (w.bars || w.low) return shift(o, w.x, w.y);
  if (w.h > 2) { block(m, f, -a - 0.36, a + 0.36, -0.36, -0.22, 0, 0.26, TRIM); m.fine(() => { for (const e of [-1, 1]) block(m, f, e * (a + 0.28) - 0.1, e * (a + 0.28) + 0.1, w.h - 0.35, w.h + 0.21, 0, 0.1, TRIM); }); }
  if (!w.hood) return shift(o, w.x, w.y);
  const t = w.h + 0.72, wide = w.w + 0.95, top = tr(f, 0, t + 0.04, 0.02); block(m, f, -a - 0.2, a + 0.2, w.h + 0.22, t, 0, 0.1, TRIM); if (w.hood === 'tri') P.gable(m, top, wide, 0.72, 0.4); else segment(m, top, wide, 0.68, 0.4);
  m.fine(() => {
    for (const e of [-1, 1]) { block(m, f, e * (a + 0.32) - 0.1, e * (a + 0.32) + 0.1, w.h - 0.05, t, 0, 0.24, TRIM); bud(m, tr(f, e * (a + 0.32), w.h - 0.42, 0), 0.18, 0.4, 0.14, TRIM); }
    // klenák s listem v tympanonu a rámovaná výplň pod parapetem
    bud(m, tr(top, 0, 0.12, 0.08), 0.34, 0.42, 0.12, TRIM); m.trim(f, slab(w.w + 0.3, -1.42, -0.62), [[0, 0], [0.02, 0.05], [0.08, 0]], TRIM, true);
  });
  return shift(o, w.x, w.y);
}
/** polovina korintské hlavice nad polosloupem: dva věnce akantu, voluty a abakus */
function halfCapital(m: Mason, g: M4, y: number, r: number, h: number): void {
  const c = V(0, 0, 0).applyMatrix4(g); m.loft(c.x, c.z, [[r * 1.02, y], [r * 1.14, y + h * 0.03], [r * 1.14, y + h * 0.07], [r, y + h * 0.1], [r, y + h * 0.5], [r * 1.3, y + h * 0.86]], 16, STONE, 0, true);
  m.fine(() => {
    for (const [n, off, y0, hh, k] of [[5, 0, 0.08, 0.4, 0.42], [4, 0.5, 0.2, 0.55, 0.5]] as const) for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (i + off) * Math.PI / 4; leaf(m, g.clone().multiply(at(Math.sin(a) * r, y + h * y0, Math.cos(a) * r, a)), r * 0.76, h * hh, r * k, TRIM); }
    for (const e of [-1, 1]) { const a = e * Math.PI / 4, q = g.clone().multiply(at(Math.sin(a) * r * 1.5, y + h * 0.72, Math.cos(a) * r * 1.5)); for (const s of [-1, 1]) volute(m, q.clone().multiply(new THREE.Matrix4().makeRotationY(a + s * 0.7)).multiply(at(-s * r * 0.12, 0, 0)), r * 0.34, r * 0.12, TRIM, 1.3, s); volute(m, tr(g, e * r * 0.25, y + h * 0.74, r * 1.18), r * 0.2, r * 0.1, TRIM, 1.1, -e); }
    bud(m, tr(g, 0, y + h * 0.84, r * 1.42), r * 0.42, r * 0.42, r * 0.2, TRIM);
  });
  m.far(() => { for (const e of [-1, 0, 1]) bud(m, g.clone().multiply(at(Math.sin(e) * r, y + h * 0.1, Math.cos(e) * r, e)), r, h * 0.75, r * 0.5, TRIM); });
  block(m, g, -r * 1.42, r * 1.42, y + h * 0.87, y + h, -0.25, r * 1.42, TRIM);
}

function front(m: Mason, f: Face): void {
  const g = frame(f), L = f.len, d = PIER.z - FRONT, z = COLUMN.z - FRONT, low = f.wins.filter((w) => w.bars), portals = new Set([...SIDE_PORTALS, 13, 14, 15]);
  for (let i = 0; i <= AXES; i++) {
    const x = COLUMNS[i] + HALF, q = tr(g, x, 0), h = PIER.w / 2; block(m, q, -h, h, -m.under, Y.boss, 0, d, STONE); diamonds(m, tr(q, 0, 0, d), -h, h, Y.plinth, Y.boss, 1.05, 0.19);
    block(m, q, -h - 0.08, h + 0.08, -m.under, Y.plinth - 0.04, 0, d + 0.1, STONE); for (const e of [-1, 1]) diamonds(m, q.clone().multiply(at(e * h, 0, e > 0 ? d : 0, e * Math.PI / 2)), 0.02, d - 0.02, Y.plinth, Y.boss, 1.05, 0.14);
    // podstavec, patka, dřík s náběhem, hlavice a úsek kladí nad ní
    const line: XZ[] = [[-h + 0.12, 0], [-h + 0.12, d - 0.1], [h - 0.12, d - 0.1], [h - 0.12, 0]].map(([a, b]): XZ => { const p = V(a, 0, b).applyMatrix4(q); return [p.x, p.z]; }); block(m, q, -h + 0.12, h - 0.12, Y.boss, Y.base, 0, d - 0.1, TRIM); run(m, line, [[0, 0], [0.1, 0.03], [0.24, 0.16], [0.28, 0.34], [0.3, 0.52], [0.12, 0.65], [0, 0.7]], Y.boss - 0.05, TRIM); run(m, line, [[0, 0], [0.08, 0.06], [0.1, 0.2], [0, 0.22]], Y.base - 0.22, TRIM);
    const c = V(0, 0, z).applyMatrix4(q); block(m, q, -0.98, 0.98, Y.base, Y.base + 0.14, 0, z + 0.98, TRIM); turned(m, c.x, c.z, Y.base + 0.12, ATTIC_BASE, TRIM, 20, COLUMN.r); m.loft(c.x, c.z, [[COLUMN.r, Y.base + 0.7], [COLUMN.r * 1.005, Y.base + 3.6], [COLUMN.r * 0.95, Y.base + 7], [COLUMN.r * 0.87, Y.cap]], 24, WALL, 0, true); halfCapital(m, tr(q, 0, 0, z), Y.cap, COLUMN.r * 0.87, Y.abacus - Y.cap);
    const e: XZ[] = [[-0.76, 0], [-0.76, z + 0.72], [0.76, z + 0.72], [0.76, 0]].map(([a, b]): XZ => { const p = V(a, 0, b).applyMatrix4(q); return [p.x, p.z]; }); block(m, q, -0.76, 0.76, Y.abacus, Y.cornice, 0, z + 0.72, TRIM); run(m, e, [[0, 0], [0.03, 0.01], [0.03, 0.22], [0.07, 0.24], [0.07, 0.48], [0.18, 0.6], [0.2, 0.68], [0, 0.72]], Y.abacus, TRIM); run(m, e, [[0, 0], [0.06, 0.04], [0.2, 0.22], [0.24, 0.36], [0, 0.4]], Y.cornice - 0.4, TRIM);
    m.fine(() => { m.trim(tr(q, 0, 0, z + 0.72), slab(1, Y.abacus + 0.86, Y.cornice - 0.5), [[0, 0], [0.02, 0.05], [0.08, 0]], TRIM, true); });
  }
  const cuts = low.map((w): P2[] => [[w.x - w.w / 2 - 0.26, w.y - 0.26], [w.x + w.w / 2 + 0.26, w.y + w.h + 0.26]]);
  for (let i = 0; i < AXES; i++) { const a = COLUMNS[i] + HALF + PIER.w / 2, b = COLUMNS[i + 1] + HALF - PIER.w / 2; if (!portals.has(i)) { diamonds(m, g, a, b, Y.plinth, Y.boss, 1.25, 0.17, cuts.slice(0).filter(([[u], [v]]) => v > a && u < b)); block(m, g, a, b, -m.under, Y.plinth - 0.04, 0, 0.1, STONE); } m.trim(g, [[b, Y.boss], [a, Y.boss]], [[0, 0], [0.03, 0.1], [0.2, 0.2], [0.34, 0.28], [0.5, 0.3], [0.62, 0.12], [0.68, 0]], TRIM); }
  m.trim(g, [[L, 13.05], [0, 13.05]], [[0, 0], [0.04, 0.06], [0.12, 0.1], [0.16, 0]], TRIM);
}
/** boční a střední portál: průchozí oblouky před lícem průčelí, dveře, průběžný balkon s kuželkami na volutových krakorcích */
function portals(m: Mason, g0: M4): P2[][] {
  const b = BALCONY, arched = (g: M4, len: number, r: number, spring: number, back: number): void => {
    const o = shift(roundArch(2 * r, spring, 18), len / 2, 0); o[0] = [o[0][0], -m.under]; o[1] = [o[1][0], -m.under]; m.wall(g, slab(len, -m.under, b.y0).map(([x, y]): P2 => [x + len / 2, y]), [o], STONE); m.reveal(g, o, 0, -back, TRIM);
    const f = tr(g, len / 2, 0); m.trim(f, jambs(roundArch(2 * r, spring, 18)), [[0, 0], [0, 0.08], [0.12, 0.12], [0.24, 0.2], [0.32, 0.18], [0.34, 0]], TRIM); for (const e of [-1, 1]) block(m, f, e * (r + 0.17) - 0.24, e * (r + 0.17) + 0.24, spring - 0.12, spring + 0.12, 0, 0.26, TRIM); m.fine(() => { leaf(m, tr(f, 0, spring + r - 0.15, 0.08), 0.46, 0.85, 0.32, TRIM); });
  };
  const door = (x: number, w: number, spring: number): P2[] => {
    const f = tr(g0, x + HALF, 0), o = roundArch(w, spring, 14); m.reveal(f, o, 0, -0.35, TRIM); m.panel(f, o, -0.3, DOOR); m.trim(f, jambs(o), FRAME, TRIM);
    m.fine(() => { block(m, f, -w / 2, w / 2, spring - 0.08, spring + 0.08, -0.3, -0.2, DOOR); for (const e of [-1, 1]) for (const [y0, y1] of [[0.25, 1.1], [1.25, spring - 0.2]]) m.trim(f, slab(w / 2 - 0.3, y0, y1).map(([u, v]): P2 => [u + e * w / 4, v]), [[0, -0.3], [0.03, -0.24], [0.09, -0.3]], DOOR, true); m.panel(f, roundArch(w * 0.8, 0.1, 12).map(([u, v]): P2 => [u, v + spring + 0.1]), -0.27, GLASS); for (let i = 1; i < 6; i++) { const a = i / 6 * Math.PI; m.rod(V(0, spring + 0.15, -0.24).applyMatrix4(f), V(Math.cos(a) * w * 0.4, spring + 0.2 + Math.sin(a) * w * 0.38, -0.24).applyMatrix4(f), 0.02, IRON, 4); } }); const box = slab(w + 0.02, 0, spring + w / 2 + 0.02); m.wall(f, box, [o], WALL); return shift(box, x + HALF, 0);
  };
  for (const i of SIDE_PORTALS) {
    const x = axis(i), h = PORTAL.half + 0.15, d = PORTAL.z - FRONT; arched(at(x - h, 0, PORTAL.z), 2 * h, PORTAL.w / 2, PORTAL.spring, d); for (const e of [-1, 1]) { const { g, len } = e > 0 ? wallAt([x + h, PORTAL.z], [x + h, FRONT]) : wallAt([x - h, FRONT], [x - h, PORTAL.z]); m.wall(g, [[0, -m.under], [len, -m.under], [len, b.y0], [0, b.y0]], [], STONE); }
    m.fine(() => { for (const e of [-1, 1]) for (let y = 0.9; y < 5.6; y += 0.64) block(m, at(x, 0, PORTAL.z), e * 2 - 0.42, e * 2 + 0.42, y, y + 0.58, 0, 0.07, STONE); });
  }
  for (let i = 1; i < PORCH.length; i++) { const { g, len } = wallAt(PORCH[i - 1], PORCH[i]); if (len > 5) arched(g, len, 1.75, 3, 0.75); else if (len > 3) arched(g, len, 1.22, 3.3, 0.7); else m.wall(g, [[0, -m.under], [len, -m.under], [len, b.y0], [0, b.y0]], [], STONE); }
  // sdružené pilíře na zlomech středního portálu
  for (const e of [-1, 1]) for (const [x, z, a] of [[4.05, 13.45, 0.35], [6.65, 10.45, 0.35]]) { const f = at(e * x, 0, z, e * a); block(m, f, -0.42, 0.42, -m.under, 0.7, -0.5, 0.5, STONE); block(m, f, -0.34, 0.34, 0.7, 5.5, -0.4, 0.42, TRIM); block(m, f, -0.46, 0.46, 5.3, b.y0, -0.45, 0.55, TRIM); m.fine(() => { for (let y = 1; y < 5; y += 0.72) block(m, f, -0.4, 0.4, y, y + 0.5, -0.4, 0.48, STONE); }); }
  m.prism(EDGE, b.y0, b.y1, STONE, true, true); run(m, EDGE, [[0, 0], [0.05, 0.03], [0.06, 0.2], [0.16, 0.3], [0.2, 0.48], [0.22, 0.6], [0, 0.65]], b.y0, TRIM); const inner = EDGE.map(([x, z], i): XZ => (i > 0 && i < 9 ? [x - Math.sign(x) * (Math.abs(x) > 20 || Math.abs(x) < 6 ? 0.25 : 0), z - 0.25] : [x - Math.sign(x) * 0.25, z])); P.rail(m, [...inner].reverse(), b.y1, b.rail - b.y1, false, TRIM, 0.34);
  for (const x of COLUMNS) if (Math.abs(x) < b.x && Math.abs(x) > 7.5) for (const e of [-0.62, 0.62]) { const c = at(x + e, 0, PIER.z); block(m, c, -0.17, 0.17, b.y0 - 0.16, b.y0, 0, 1.15, STONE); m.far(() => block(m, c, -0.15, 0.15, b.y0 - 0.7, b.y0 - 0.1, 0, 0.7, STONE)); m.fine(() => { const v = c.clone().multiply(at(-0.15, 0, 0, Math.PI / 2)); volute(m, tr(v, -0.82, b.y0 - 0.38, 0), 0.24, 0.3, STONE, 1.4, -1); volute(m, tr(v, -0.24, b.y0 - 0.62, 0), 0.2, 0.3, STONE, 1.3, 1); block(m, c, -0.13, 0.13, b.y0 - 0.5, b.y0 - 0.14, 0, 0.7, STONE); }); }
  return [door(0, 2.6, 3), ...SIDE_PORTALS.map((i) => door(axis(i), 2.3, 2.7))];
}
/** nárožní rizalit: bosované přízemí, pilastry vysokého řádu, dole hladké pásy k zahradě */
function tower(m: Mason, f: Face): void {
  const g = frame(f), c = f.len / 2, garden = f.y0 < -8, low = f.wins.filter((w) => w.y > 1 && w.y < 5).map((w): P2[] => [[w.x - w.w / 2 - 0.26, w.y - 0.26], [w.x + w.w / 2 + 0.26, w.y + w.h + 0.26]]);
  diamonds(m, g, 0.02, f.len - 0.02, garden ? Y.low + 0.1 : Y.plinth, Y.boss, 1.22, 0.16, low); m.trim(g, [[f.len, Y.boss], [0, Y.boss]], [[0, 0], [0.03, 0.1], [0.2, 0.2], [0.34, 0.28], [0.5, 0.3], [0.62, 0.12], [0.68, 0]], TRIM); m.trim(g, [[f.len, 13.05], [0, 13.05]], [[0, 0], [0.04, 0.06], [0.12, 0.1], [0.16, 0]], TRIM);
  for (const e of TOWER_PILASTERS) {
    const q = tr(g, c + e, 0); block(m, q, -0.72, 0.72, Y.belt, Y.base, 0, 0.26, TRIM); block(m, q, -0.7, 0.7, Y.base, Y.base + 0.32, 0, 0.24, TRIM); block(m, q, -0.58, 0.58, Y.base + 0.3, Y.cap + 0.1, 0, 0.14, WALL); block(m, q, -0.78, 0.78, Y.abacus - 0.2, Y.abacus, 0, 0.34, TRIM); block(m, q, -0.64, 0.64, Y.abacus, Y.cornice, 0, 0.2, TRIM); block(m, q, -0.72, 0.72, Y.abacus + 0.5, Y.abacus + 0.7, 0, 0.32, TRIM); block(m, q, -0.6, 0.6, Y.cap, Y.abacus - 0.15, 0, 0.12, STONE);
    m.fine(() => { for (const s of [-0.37, 0, 0.37]) leaf(m, tr(q, s, Y.cap + 0.08, 0.13), 0.42, 0.72, 0.22, TRIM); for (const s of [-0.2, 0.2]) leaf(m, tr(q, s, Y.cap + 0.36, 0.13), 0.42, 0.85, 0.26, TRIM); for (const s of [-1, 1]) volute(m, tr(q, s * 0.56, Y.abacus - 0.48, 0.16), 0.24, 0.12, TRIM, 1.3, s); });
  }
  if (!garden) { block(m, g, 0, f.len, -m.under, Y.plinth - 0.04, 0, 0.1, STONE); return; }
  m.trim(g, [[f.len, Y.low - 0.35], [0, Y.low - 0.35]], [[0, 0], [0.05, 0.1], [0.2, 0.22], [0.34, 0.24], [0.42, 0]], TRIM);
  m.fine(() => { const holes = f.wins.filter((w) => w.low); for (let y = -8.9; y < Y.low - 0.8; y += 0.62) { let a = 0; for (const [u, v] of [...holes.filter((w) => w.y - 0.25 < y + 0.58 && w.y + w.h + 0.25 > y).map((w): P2 => [w.x - w.w / 2 - 0.25, w.x + w.w / 2 + 0.25]).sort((p, q) => p[0] - q[0]), [f.len, f.len] as P2]) { if (u - a > 0.1) block(m, g, a, u, y, y + 0.57, 0, 0.05, STONE); a = v; } } });
}
/** střed zahradní strany */
function loggia(m: Mason, st: Statues, f: Face): void {
  const g = frame(f), L = f.len, c = L / 2, p = PORTICO, q = LOGGIA, half = p.half, holes: P2[][] = [], deck = 7.2, zb = -0.4;
  for (const e of [-1, 1]) { // serliana: velký oblouk a nižší průchody po stranách na sloupech
    const x = c + e * p.x, h = tr(g, x, 0), arc = Array.from({ length: 21 }, (_, i): P2 => { const a = i / 20 * Math.PI; return [p.r * Math.cos(a), p.spring + p.r * Math.sin(a)]; }), o: P2[] = [[-half, p.floor], [half, p.floor], [half, p.beam], [p.r, p.beam], ...arc, [-p.r, p.beam], [-half, p.beam]];
    m.reveal(h, o, 0, -p.depth, WALL); m.panel(h, slab(2 * half + 0.1, p.floor, p.spring + p.r + 0.1), -p.depth + 0.01, PLAIN); holes.push(shift(o, x, 0));
    m.trim(tr(h, 0, 0), arc, [[0, 0], [0, 0.08], [0.16, 0.12], [0.3, 0.2], [0.42, 0.18], [0.44, 0]], TRIM); m.fine(() => { leaf(m, tr(h, 0, p.spring + p.r - 0.2, 0.1), 0.6, 1.1, 0.4, TRIM); });
    for (const s of [-1, 1]) {
      m.trim(h, s > 0 ? [[half + 0.35, p.beam + 0.02], [p.r, p.beam + 0.02]] : [[-p.r, p.beam + 0.02], [-half - 0.35, p.beam + 0.02]], [[0, 0], [0.04, 0.06], [0.28, 0.08], [0.32, 0.16], [0.5, 0.26], [0.6, 0]], TRIM);
      for (const u of [p.column - 0.15, half - 0.1]) { const w = V(s * u, 0, -0.42).applyMatrix4(h), r = 0.36; m.box(w.x, w.z, 1, 1, p.floor - 0.2, p.floor + 0.35, STONE); turned(m, w.x, w.z, p.floor + 0.35, ATTIC_BASE, TRIM, 16, r); m.loft(w.x, w.z, [[r, p.floor + 0.7], [r, p.floor + 3], [r * 0.86, p.beam - 0.55]], 18, TRIM, 0, true); m.loft(w.x, w.z, [[r * 0.86, p.beam - 0.55], [r, p.beam - 0.5], [r * 0.88, p.beam - 0.42], [r * 1.25, p.beam - 0.16]], 18, TRIM, 0, true); m.box(w.x, w.z, r * 2.7, r * 2.7, p.beam - 0.16, p.beam, TRIM); }
      m.fine(() => m.trim(tr(h, s * 4, 0), slab(1.9, 2.5, 4.7), [[0, 0], [0.03, 0.06], [0.1, 0]], TRIM, true));
    }
    const k = tr(h, 0, p.floor, -p.depth); m.trim(k, jambs(roundArch(1.7, 3, 12)), [[0, 0], [0, 0.1], [0.14, 0.16], [0.2, 0]], TRIM); m.panel(k, roundArch(1.7, 3, 12), 0.03, STONE); m.fine(() => { for (const s of [-1, 1]) m.trim(tr(k, s * 3.6, 0), slab(2.2, 1.2, 7.2), [[0, 0], [0.03, 0.06], [0.1, 0]], TRIM, true); });
  }
  { // nika se sochou a vstup pod ní
    const n = tr(g, c, p.niche[0]), o = roundArch(p.nicheW, p.niche[1] - p.niche[0] - p.nicheW / 2, 16), d = tr(g, c, p.door[0]), v = roundArch(p.doorW, p.door[1] - p.door[0] - p.doorW / 2, 16); m.reveal(n, o, 0, -1.25, WALL); m.panel(n, o, -1.24, STONE); m.trim(n, jambs(o), FRAME, TRIM); block(m, n, -p.nicheW / 2 - 0.3, p.nicheW / 2 + 0.3, -0.35, 0, 0, 0.35, TRIM); block(m, n, -0.75, 0.75, 0, 0.55, -1.1, 0.1, STONE); const s = scaled(tr(n, 0, 0.55, -0.5), 1.95); m.fine(() => place(m, st, 'apollon', s, FIGURE)); m.far(() => { const w = V(0, 0, -0.5).applyMatrix4(n); m.loft(w.x, w.z, [[0.65, p.niche[0] + 0.5], [0.42, p.niche[0] + 3.2], [0.25, p.niche[0] + 3.9]], 7, FIGURE); });
    m.reveal(d, v, 0, -0.5, STONE); m.panel(d, v, -0.46, SHADE); m.trim(d, jambs(v), [[0, 0], [0, 0.12], [0.3, 0.18], [0.36, 0]], STONE); m.fine(() => { for (let i = -5; i <= 5; i++) m.rod(V(i * 0.22, 0, -0.3).applyMatrix4(d), V(i * 0.22, 3.8 + Math.sqrt(Math.max(0, 1.5 - (i * 0.22) ** 2)), -0.3).applyMatrix4(d), 0.022, IRON, 4); for (const y of [0.4, 2, 3.7]) block(m, d, -1.2, 1.2, y, y + 0.05, -0.32, -0.27, IRON); }); holes.push(shift(o, c, p.niche[0]), shift(v, c, p.door[0]));
  }
  m.wall(g, [[0, -Math.max(9, m.under)], [L, -Math.max(9, m.under)], [L, deck], [0, deck]], holes, WALL);
  m.trim(g, [[L, 6.65], [0, 6.65]], [[0, 0], [0.04, 0.12], [0.2, 0.2], [0.3, 0.38], [0.46, 0.42], [0.55, 0]], TRIM);
  // patro: slepé oblouky mezi pilastry, za nimi stěna s okny
  const arches: P2[][] = [], back = tr(g, 0, 0, zb);
  for (let i = 0; i < q.n; i++) {
    const x = c + (i - 3) * q.pitch, h = tr(g, x, deck), o = roundArch(2 * q.arch, q.spring - deck, 16); m.reveal(h, o, 0, zb, WALL); arches.push(shift(o, x, deck)); m.trim(tr(h, 0, q.spring - deck), Array.from({ length: 17 }, (_, j): P2 => [q.arch * Math.cos(j / 16 * Math.PI), q.arch * Math.sin(j / 16 * Math.PI)]), [[0, 0], [0, 0.07], [0.12, 0.1], [0.24, 0.16], [0.3, 0]], TRIM); m.fine(() => leaf(m, tr(h, 0, q.spring - deck + q.arch - 0.12, 0.06), 0.36, 0.7, 0.24, TRIM));
    block(m, h, -q.arch, q.arch, q.rail - deck - 0.16, q.rail - deck, zb, 0.06, TRIM); block(m, h, -q.arch, q.arch, 0, 0.14, zb, 0.06, TRIM); m.far(() => block(m, h, -q.arch, q.arch, 0.1, q.rail - deck - 0.1, zb, -0.1, STONE)); m.fine(() => { for (let j = 0; j < 7; j++) { const w = V((j - 3) * 0.45, 0, -0.14).applyMatrix4(h); m.loft(w.x, w.z, [[0.08, deck + 0.14], [0.15, deck + 0.32], [0.06, deck + 0.52], [0.11, q.rail - 0.16]], 6, TRIM, 0, true); } });
  }
  m.wall(back, slab(L, deck, f.top - 0.05).map(([x, y]): P2 => [x + c, y]), f.wins.map((w) => sash(m, back, w)), WALL); m.wall(g, [[0, deck], [L, deck], [L, f.top], [0, f.top]], arches, WALL);
  for (let i = 0; i <= q.n; i++) { const h = tr(g, Math.min(L - 0.42, Math.max(0.42, c + (i - q.n / 2) * q.pitch)), 0); block(m, h, -0.42, 0.42, deck, q.rail, 0, 0.24, TRIM); block(m, h, -0.34, 0.34, q.rail, q.spring - 0.7, 0, 0.14, TRIM); block(m, h, -0.5, 0.5, q.spring - 0.14, q.spring, 0, 0.3, TRIM); block(m, h, -0.36, 0.36, q.spring - 0.75, q.spring - 0.1, 0, 0.12, STONE); m.fine(() => { for (const s of [-0.18, 0.18]) leaf(m, tr(h, s, q.spring - 0.72, 0.13), 0.34, 0.5, 0.18, TRIM); for (const s of [-1, 1]) volute(m, tr(h, s * 0.34, q.spring - 0.3, 0.14), 0.15, 0.1, TRIM, 1.2, s); }); }
}

const CORNICE: Profile = [[0, 0], [0.06, 0.03], [0.1, 0.16], [0.3, 0.26], [0.34, 0.4], [1.3, 0.5], [1.32, 0.82], [1.45, 0.9], [1.62, 1.16], [1.66, 1.3], [-0.1, 1.36]];
function cornices(m: Mason): void {
  const slim: Profile = CORNICE.map(([d, h]) => [d * 0.42, h]), shallow: Profile = [[0, 0], [0.06, 0.03], [0.14, 0.2], [0.3, 0.3], [0.34, 0.5], [0.46, 0.74], [0.5, 1.1], [-0.1, 1.16]], z = FRONT, h = HALF + 0.1;
  // hlavní římsa: vpředu hluboká nad polosloupy, na bocích mělčí (společné nároží drží přesah střechy)
  m.course([[h - 0.05, z], [-h + 0.05, z]], CORNICE, Y.cornice, TRIM, false); run(m, [[-HALF, -8.7], [-HALF, z + 1.6]], slim, Y.cornice, TRIM); run(m, [[HALF - 0.2, z + 1.6], [HALF - 0.2, -8.7]], slim, Y.cornice, TRIM); for (const e of [-1, 1]) { const f = at(e * HALF, 0, z, e * Math.PI / 2); m.panel(f, e > 0 ? [[-1.66, Y.cornice + 0.5], [0, Y.cornice], [0, Y.eave], [-1.66, Y.eave]] : [[0, Y.cornice], [1.66, Y.cornice + 0.5], [1.66, Y.eave], [0, Y.eave]], 0, TRIM); m.box(e * (HALF + (e > 0 ? 0.14 : 0.36)), z + 1.38, 0.68, 0.5, Y.cornice + 0.62, Y.eave, TRIM); }
  run(m, [[68.7, -38.5], [68.7, -55.7], [52.2, -55.7], [52.2, -38.5], [68.7, -38.5]], slim, Y.cornice, TRIM); run(m, [[HALF - 0.2, -8.7], [HALF - 0.2, -38.5]], shallow, Y.loggia, TRIM); run(m, [[HALF, -8.7], [-HALF, -8.7]], shallow, Y.cornice, TRIM);
  m.fine(() => { const g = at(0, 0, z), n = 232; for (let i = 0; i < n; i++) { const x = (i + 0.5) / n * 2 * HALF - HALF; block(m, g, x - 0.13, x + 0.13, Y.cornice + 0.3, Y.cornice + 0.5, 0.34, 1.12, TRIM); } });
  run(m, [[-HALF - 0.65, z + 1.66], [HALF + 0.55, z + 1.66]], [[0, 0], [0.1, 0], [0.12, 0.1], [0, 0.12]], Y.eave - 0.1, COPPER); m.fine(() => { for (let i = 0; i < 276; i++) bud(m, at((i + 0.5) / 2 - 69, Y.eave - 0.02, z + 1.72), 0.16, 0.18, 0.08, COPPER); });
  for (const f of FACES) if (f.kind === 'court' && f.top < 20) m.trim(frame(f), [[f.len, f.top - 0.35], [0, f.top - 0.35]], [[0, 0], [0.05, 0.1], [0.25, 0.25], [0.35, 0.5], [0.6, 0]], TRIM);
}
function roofs(m: Mason): void {
  const v = (p: P3) => V(...p), rod = (a: P3, b: P3): void => m.rod(v(a), v(b), 0.13, TILES, 7); for (const q of ROOFS.map(up)) { m.tri(v(q[0]), v(q[1]), v(q[2]), TILES); if (q.length === 4) m.tri(v(q[0]), v(q[2]), v(q[3]), TILES); }
  // hřebenáče na hřebenech a nárožích: společné hrany dvou ploch nad okapem
  const seen = new Map<string, [P3, P3, number]>(); for (const q of ROOFS) q.forEach((a, i) => { const b = q[(i + 1) % q.length], k = [a, b].map((p) => p.map((n) => n.toFixed(1)).join()).sort().join('|'), o = seen.get(k); seen.set(k, [a, b, (o?.[2] ?? 0) + 1]); }); for (const [a, b, n] of seen.values()) if (n > 1 && Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.5) rod(a, b);
  for (const [x0, x1, z0, z1, y0, y1] of CHIMNEYS) { const x = (x0 + x1) / 2, z = (z0 + z1) / 2, plan: P2[] = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]; m.box(x, z, x1 - x0, z1 - z0, y0, y1 - 0.2, PLAIN); m.course(plan, [[0, 0], [0.06, 0.03], [0.14, 0.16], [0.16, 0.36], [0, 0.4]], y1 - 0.5, PLAIN); m.box(x, z, (x1 - x0) * 0.7, (z1 - z0) * 0.8, y1 - 0.3, y1, SHADE); }
  for (const e of EYES) { // volské oko: měděný záklenek přechází do krytiny, vpředu půlkruhové okno s paprsky
    const f = at(e.x, e.y - 0.1, e.z, e.yaw), n = 14, w = 1.55, h = 1, rim = (i: number, k: number, z: number): THREE.Vector3 => { const a = Math.PI * i / n; return V(-Math.cos(a) * w * k, Math.sin(a) ** 1.25 * h * k, z).applyMatrix4(f); };
    for (let i = 0; i < n; i++) { const back = (j: number): THREE.Vector3 => { const r = rim(j, 1, 0), a = Math.PI * j / n; return V(-Math.cos(a) * w * 1.25, Math.sin(a) ** 1.25 * h + 0.05, -0.15 - Math.sin(a) ** 1.25 * h * 1.2).applyMatrix4(f).lerp(r, 0); }; m.quad(rim(i, 1, 0.35), rim(i + 1, 1, 0.35), back(i + 1), back(i), COPPER); m.quad(rim(i + 1, 1, 0.35), rim(i, 1, 0.35), rim(i, 0.9, 0.3), rim(i + 1, 0.9, 0.3), COPPER); }
    const o = Array.from({ length: n + 1 }, (_, i): P2 => { const a = Math.PI * i / n; return [Math.cos(a) * w * 0.9, Math.sin(a) ** 1.25 * h * 0.9]; }); m.panel(f, o, 0.24, TRIM); m.panel(f, o.map(([x, y]): P2 => [x * 0.68, y * 0.72 + 0.06]), 0.27, GLASS); m.fine(() => { for (let i = 1; i < 6; i++) { const a = i / 6 * Math.PI; m.rod(V(0, 0.08, 0.29).applyMatrix4(f), V(Math.cos(a) * w * 0.6, 0.08 + Math.sin(a) * h * 0.62, 0.29).applyMatrix4(f), 0.025, TRIM, 4); } });
  }
  for (const x of POLES) { m.rod(V(x, 31.5, 0.55), V(x, POLE_TOP, 0.55), 0.075, IRON, 7, 0.045); m.ball(x, POLE_TOP + 0.08, 0.55, 0.13, IRON, 8); }
}

export function czernin(m: Mason, st: Statues): void {
  centerMason(m, CENTER);
  for (const f of FACES) {
    const g = frame(f), deep = f.y0 < 0 ? f.y0 === Y.garden && f.kind !== 'front' ? -Math.max(9, m.under) : -m.under : f.y0; if (f.kind === 'loggia') { loggia(m, st, f); continue; }
    const holes = f.wins.map((w) => sash(m, g, w, f.kind === 'court')); if (f.kind === 'front') holes.push(...portals(m, g));
    panes(m, g, f.len, deep, f.top, holes, f.kind === 'court' ? PLAIN : WALL); if (f.kind === 'front') front(m, f); else if (f.kind === 'tower') tower(m, f);
  }
  for (const f of MODERN_FACES) { const g = frame(f); panes(m, g, f.len, -m.under, f.top, f.wins.map((w) => sash(m, g, w, true)), MODERN); m.trim(g, [[f.len, f.top - 0.3], [0, f.top - 0.3]], [[0, 0], [0.03, 0.12], [0.3, 0.12], [0.33, 0]], MODERN); }
  for (const [x0, x1, z0, z1, h] of MODERN_BLOCKS) m.mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2), at((x0 + x1) / 2, h, (z0 + z1) / 2), FLAT);
  m.prism(PAVILION, 0, 19.1, PLAIN, false); m.panel(at(-42, 0, -35.75, Math.PI), [[-8, 18.5], [8, 18.5], [8, 19.6], [0, 25.2], [-8, 19.6]], 0, PLAIN); m.panel(at(60.6, 0, -38.4, Math.PI), [[-8.5, 18.9], [8.5, 18.9], [8.5, 20.1], [0, 23.1], [-8.5, 20.1]], 0, PLAIN);
  cornices(m); roofs(m);
}
