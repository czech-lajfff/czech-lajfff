// Kostel sv. Františka z Assisi v Ultra: pásová bosáž průčelí, výklenky se sochami, římsa přerušená velkým oknem, prohnutá nároží,
// tambur s dvojicemi růžových sloupů, žebrovaná měděná báň a lucerna. Rozměry sdílí s běžným modelem (krizovniciPlan.ts).
// Sochy, reliéfy metop a kartuše jsou obecné, nejde o kopie konkrétních děl.
import * as THREE from 'three';
import {
  ANGELS, BACK_ROOF, BODY, BREAK, CAP, CORNER, CORNICE_END, DOME, DOOR, DRUM_WINDOW, FLANK, FOUNTAINS, FRONT, GREAT, GRILLE, HALF, LANTERN, NICHE, PAIR, PANEL,
  PILASTERS, RELIEF, SIDE, SIDE_BAY, SIDE_WINDOWS, SMALL, STAIR, STONE_WALLS, Y, COLUMN_R, mainRoof, shell, type P3, type XZ,
} from '../../krizovniciPlan';
import { COPPER, GLASS, GOLD, IRON, slab } from './gothic';
import { KIND, LAYER, at, jambs, ngon, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf, star, volute } from './ornament';
import { V, block, bud, scaled, tr } from './palace';
import { place, type Statues } from './statues';

const STONE: Stone = { color: '#a68f68', rough: 0.9, soot: 0.36 }, RUST: Stone = { color: '#ad966d', rough: 0.9, soot: 0.4 }, TRIM: Stone = { color: '#b09a74', rough: 0.88, soot: 0.4 }, FOOT: Stone = { color: '#a08a66', rough: 0.9, soot: 0.46 };
const FIGURE: Stone = { color: '#b7a78a', rough: 0.86, soot: 0.36 }, DARK: Stone = { color: '#4e473e', rough: 0.78, soot: 0.5 }, PLASTER: Stone = { color: '#e2d6bd', layer: LAYER.stucco, rough: 0.94, soot: 0.16 };
const CREAM: Stone = { color: '#ebe1cf', layer: LAYER.stucco, rough: 0.93, soot: 0.1 }, PINK: Stone = { color: '#d9906f', layer: LAYER.stucco, rough: 0.9, soot: 0.12 }, LILAC: Stone = { color: '#c4babb', layer: LAYER.stucco, rough: 0.92, soot: 0.12 }, GREY: Stone = { color: '#a9a19b', rough: 0.88, soot: 0.24 };
const ROOF: Stone = { ...COPPER, color: '#7fae9a' }, SHELL: Stone = { ...COPPER, color: '#86b79c' }, SEAM: Stone = { ...COPPER, color: '#5f8d7a' }, WHITE: Stone = { color: '#dfe3e4', kind: KIND.paint, rough: 0.5 };
const RED: Stone = { color: '#7a1f2c', kind: KIND.paint, rough: 0.6 }, MARBLE: Stone = { color: '#a7604d', rough: 0.7, soot: 0.24 }, SILVER: Stone = { color: '#b9b6b0', kind: KIND.paint, metal: 0.7, rough: 0.35 }, CROSS: Stone = { color: '#a3262c', kind: KIND.paint, rough: 0.6 }, SHADE: Stone = { color: '#5d5242', rough: 0.95, soot: 0.5, ao: 0.6 };
type M4 = THREE.Matrix4;
type Box = [number, number, number, number];
const F = at(0, 0, FRONT);
/** rámec stěny i: x od jejího levého rohu (zvenku), z ven */
const frame = (a: XZ, b: XZ): { m: M4; len: number } => ({ m: at(a[0], 0, a[1], Math.atan2(-(b[1] - a[1]), b[0] - a[0])), len: Math.hypot(b[0] - a[0], b[1] - a[1]) });
const seg = (w: number, h: number, rise: number, n = 8): P2[] => (rise ? roundArch(w, h - rise, n, rise / (w / 2)) : [[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]]);
const figure = (m: Mason, st: Statues, id: string, f: M4, s: Stone): void => { m.fine(() => place(m, st, id, f, s)); m.far(() => place(m, st, `${id}~`, f, s)); };
const LIP: Profile = [[0, 0], [0, 0.05], [0.05, 0.08], [0.13, 0.08], [0.16, 0.12], [0.2, 0.1], [0.21, 0]];

/** pásová bosáž: kvádry s hlubokou ložnou spárou, vynechá obdélníky `skip` [x0, x1, y0, y1] */
function rustic(m: Mason, f: M4, x0: number, x1: number, y0: number, y1: number, skip: Box[], s = RUST): void {
  const n = Math.round((y1 - y0) / 0.375), h = (y1 - y0) / n, q = 0.022;
  for (let i = 0; i < n; i++) {
    const a = y0 + i * h + q, b = y0 + (i + 1) * h - q; let runs: P2[] = [[x0, x1]];
    for (const [u0, u1, v0, v1] of skip) if (v0 < b - 0.02 && v1 > a + 0.02) runs = runs.flatMap(([l, r]): P2[] => (u1 <= l || u0 >= r ? [[l, r]] : [[l, u0], [u1, r]] as P2[])).filter(([l, r]) => r - l > 0.06);
    for (const [l, r] of runs) { const k = Math.max(1, Math.round((r - l) / 1.35)), w = (r - l) / k, o = k > 1 && i % 2 ? w / 2 : 0; for (let j = 0; j <= (o ? k : k - 1); j++) { const u = Math.max(l, l + j * w - o), v = Math.min(r, l + (j + 1) * w - o); if (v - u > 0.05) block(m, f, u + (j ? 0.006 : 0), v - 0.006, a, b, 0, 0.045, s); } }
  }
}

/** výklenek se sochou, archivoltou a podokenní římsou; vrací obrys otvoru */
function niche(m: Mason, st: Statues, f: M4, x: number, id: string, turn = 0): P2[] {
  const g = tr(f, x, NICHE.y), o = roundArch(NICHE.w, NICHE.h - NICHE.w / 2, 12), k = (NICHE.h - 0.42) / (st.get(id)!.max.y - st.get(id)!.min.y);
  m.reveal(g, o, 0, -0.55, STONE, 0.1); m.panel(g, o, -0.54, SHADE);
  for (const e of [-1, 1]) { block(m, tr(g, e * (NICHE.w / 2 + 0.13), 0), -0.13, 0.13, -0.02, NICHE.h - NICHE.w / 2 - 0.1, 0, 0.09, TRIM); block(m, tr(g, e * (NICHE.w / 2 + 0.14), 0), -0.17, 0.17, NICHE.h - NICHE.w / 2 - 0.1, NICHE.h - NICHE.w / 2 + 0.04, 0, 0.14, TRIM); }
  m.trim(g, o.slice(2), [[0, 0], [0, 0.08], [0.09, 0.08], [0.1, 0.13], [0.24, 0.13], [0.26, 0]], TRIM);
  block(m, g, -0.92, 0.92, -0.16, 0, 0, 0.3, TRIM); block(m, g, -0.82, 0.82, -0.26, -0.16, 0, 0.2, TRIM);
  block(m, g, -0.36, 0.36, 0, 0.12, -0.5, 0.08, FIGURE);
  figure(m, st, id, tr(g, 0, 0.12, -0.17).multiply(at(0, 0, 0, turn)).multiply(new THREE.Matrix4().makeScale(k, k, k)), FIGURE);
  return shift(o, x, NICHE.y);
}
/** kované okno s hladkou šambránou */
function grille(m: Mason, f: M4, x: number, y: number, w: number, h: number, step: number): P2[] {
  const g = tr(f, x, y), o = seg(w, h, 0); m.reveal(g, o, 0.05, -0.4, TRIM); m.panel(g, o, -0.38, GLASS); m.trim(g, o, [[0, 0], [0, 0.07], [0.16, 0.07], [0.18, 0]], TRIM, true);
  m.fine(() => {
    const p = (a: number, b: number) => V(a, b, -0.06).applyMatrix4(g);
    for (const e of [-1, 1]) for (let c = -h; c < w + h; c += step) { // dvě řady šikmých prutů oříznuté otvorem
      const a = Math.max(0, c - h), b = Math.min(w, c); if (b - a < 0.03) continue; const u = (v: number) => e * (v - w / 2); m.rod(p(u(a), c - a), p(u(b), c - b), 0.012, IRON, 4);
    }
  });
  return shift(o, x, y);
}
/** rámovaný reliéf: vázy, plameny a listy v obecné podobě */
function relief(m: Mason, f: M4, x: number, y: number, w: number, h: number, kind: number): void {
  const g = tr(f, x, y); block(m, g, -w / 2, w / 2, 0, h, 0, 0.06, TRIM); m.trim(g, [[w / 2, 0], [w / 2, h], [-w / 2, h], [-w / 2, 0]], [[0, 0], [0, 0.1], [0.1, 0.1], [0.12, 0]], TRIM);
  m.fine(() => { block(m, g, -w * 0.2, w * 0.2, h * 0.12, h * 0.3, 0.06, 0.16, TRIM); for (let i = 0; i < 7; i++) { const a = (i - 3) * 0.42; leaf(m, tr(g, Math.sin(a) * w * 0.12, h * 0.3, 0.08).multiply(new THREE.Matrix4().makeRotationZ(-a)), w * 0.2, h * (0.5 - 0.05 * Math.abs(i - 3)), 0.06, FIGURE); } if (kind) star(m, tr(g, 0, h * 0.62, 0.12), 0.12, FIGURE, 8, 0.5); });
}

/** trojúhelníkové pole mezi okny a římsou, šikmé římsy štítu a jeho hrana */
function pediment(m: Mason): void {
  const w = HALF + 1.05, e = Y.cornice - 0.03, path: P2[] = [[w, e], [0, Y.apex - 0.06], [-w, e]];
  m.trim(F, path, [[-0.98, 0], [-0.98, 0.07], [-0.84, 0.1], [-0.84, 0.17], [-0.6, 0.18], [-0.56, 0.32], [-0.5, 0.36], [-0.47, 0.84], [-0.2, 0.84], [-0.16, 0.92], [0.02, 1.02], [0.06, 1.05], [0.06, 1.0]], TRIM);
  m.trim(F, path, [[0.06, 1.06], [0.08, 1.06], [0.1, -0.3]], ROOF);
  const l = Math.hypot(w, Y.apex - 0.06 - e), a = Math.atan2(Y.apex - 0.06 - e, w);
  for (const s of [-1, 1]) {
    const g = F.clone().multiply(new THREE.Matrix4().makeRotationZ(-s * a).setPosition(0, Y.apex - 0.06, 0)), n = Math.round((l - 0.9) / 0.23);
    for (let i = 0; i < n; i++) { const x = s * (0.55 + (i + 0.5) * (l - 1.3) / n); block(m, g, x - 0.07, x + 0.07, -0.82, -0.61, 0.16, 0.3, TRIM); }
    m.fine(() => { for (let i = 0; i < 9; i++) { const x = s * (0.75 + i * (l - 1.9) / 8); for (const [u, v] of [[-0.3, 0.3]] as const) { const p = (q: number, z: number) => V(x + q, -0.478, z).applyMatrix4(g); m.quad(p(u, 0.44), p(v, 0.44), p(v, 0.76), p(u, 0.76), SHADE); m.ball(...V(x, -0.5, 0.6).applyMatrix4(g).toArray() as P3, 0.08, TRIM, 6); } } });
  }
  // hřeben za vrcholem štítu a podstavec prostředního anděla
  const B = at(0, 0, FRONT - 0.45, Math.PI); m.panel(B, [[-2.2, Y.attic - 0.2], [2.2, Y.attic - 0.2], [0, Y.apex + 0.02]], 0, STONE);
  m.quad(V(-2.2, Y.attic - 0.2, FRONT), V(0, Y.apex + 0.03, FRONT), V(0, Y.apex + 0.03, FRONT - 0.45), V(-2.2, Y.attic - 0.2, FRONT - 0.45), ROOF); m.quad(V(0, Y.apex + 0.03, FRONT), V(2.2, Y.attic - 0.2, FRONT), V(2.2, Y.attic - 0.2, FRONT - 0.45), V(0, Y.apex + 0.03, FRONT - 0.45), ROOF);
}

function portal(m: Mason): P2[] {
  const g = tr(F, 0, Y.door), o = seg(DOOR.w, DOOR.h, DOOR.rise, 12), hs = DOOR.h - DOOR.rise, top = (x: number) => hs + DOOR.rise * Math.sqrt(Math.max(0, 1 - x * x));
  m.reveal(g, o, 0.12, -0.36, TRIM); m.panel(g, o, -0.34, RED); m.trim(g, jambs(o), [[0, 0.1], [0, 0.16], [0.06, 0.19], [0.18, 0.19], [0.22, 0.24], [0.27, 0.22], [0.28, 0]], TRIM);
  // kování: vodorovný a svislý pás, kosočtvercová mříž s nýty
  block(m, g, -1, 1, 2.42, 2.49, -0.34, -0.29, SILVER); block(m, g, -0.035, 0.035, 0.02, DOOR.h - 0.03, -0.34, -0.27, SILVER);
  m.fine(() => {
    const z = -0.33, k = 1.25, step = 0.4;
    for (const e of [-1, 1]) for (let c = -1.2 - k; c < DOOR.h + k; c += step * k) { let p: P2 | null = null, q: P2 | null = null; for (let i = 0; i <= 60; i++) { const x = -0.98 + i * 1.96 / 60, y = c + e * k * x; if (y > 0.03 && y < top(x) - 0.02) { p ??= [x, y]; q = [x, y]; } } if (p && q && q[0] - p[0] > 0.08) m.rod(V(...p, z).applyMatrix4(g), V(...q, z).applyMatrix4(g), 0.018, SILVER, 4); }
    for (let i = 0; i < 20; i++) for (let j = -2; j <= 2; j++) { const x = j * step + (i % 2 ? step / 2 : 0) - step / 4, y = 0.12 + i * step * k / 2 * 0.75; if (Math.abs(x) < 0.93 && y < top(x) - 0.1) bud(m, tr(g, x, y - 0.05, z), 0.07, 0.1, 0.03, SILVER); }
  });
  for (const e of [-1, 1]) {
    const p = tr(g, e * 1.42, 0); block(m, p, -0.21, 0.21, -0.02, 0.3, 0, 0.32, MARBLE); block(m, p, -0.18, 0.18, 0.3, 3.05, 0, 0.2, TRIM); block(m, p, -0.1, 0.1, 0.45, 2.92, 0.2, 0.235, STONE);
    // konzola s volutou a akantem
    const c = tr(p, 0, 3.05); block(m, c, -0.17, 0.17, 0, 0.98, 0, 0.26, MARBLE); block(m, c, -0.22, 0.22, 0.98, 1.08, 0, 0.46, MARBLE);
    m.fine(() => { for (const q of [-1, 1]) { volute(m, tr(c, q * 0.17, 0.74).multiply(at(0, 0, 0, q * Math.PI / 2)), 0.23, 0.06, MARBLE, 1.6, q); volute(m, tr(c, q * 0.17, 0.12).multiply(at(0, 0, 0, q * Math.PI / 2)), 0.12, 0.06, MARBLE, 1.4, -q); } for (let i = 0; i < 4; i++) block(m, c, -0.13 + i * 0.075, -0.09 + i * 0.075, 0.15, 0.95, 0.26, 0.32, MARBLE); leaf(m, tr(c, 0, 0.02, 0.26), 0.3, 0.5, 0.12, MARBLE); });
    block(m, p, -0.2, 0.2, 4.13, 4.45, 0, 0.3, MARBLE);
  }
  block(m, g, -1.24, 1.24, DOOR.h + 0.33, 4.45, 0, 0.14, TRIM);
  // tři klenáky s křížem
  for (const [i, s] of [[-1, MARBLE], [0, TRIM], [1, MARBLE]] as const) { const a = 0.17, b = 0.24; m.plate(tr(g, 0, 0), [[(i - 0.5) * 2 * a, DOOR.h - 0.05], [(i + 0.5) * 2 * a, DOOR.h - 0.05], [(i + 0.5) * 2 * b, 4.45], [(i - 0.5) * 2 * b, 4.45]], [], 0.1, i ? 0.2 : 0.26, s); }
  m.fine(() => { const c = tr(g, 0, 4.14, 0.27); for (let i = 0; i < 4; i++) m.panel(c.clone().multiply(new THREE.Matrix4().makeRotationZ(i * Math.PI / 2)), [[-0.015, 0.01], [0.015, 0.01], [0.06, 0.15], [0, 0.12], [-0.06, 0.15]], 0, CROSS); star(m, tr(c, 0, -0.22), 0.07, CROSS, 6, 0.45); });
  // římsa a segmentový fronton se zalomením
  const cor: Profile = [[0, 0], [0.08, 0.04], [0.1, 0.14], [0.36, 0.2], [0.36, 0.32], [0.46, 0.42], [0.46, 0.48], [0, 0.52]], y = Y.door + 4.45, z = FRONT;
  m.course([[1.72, z], [1.72, z + 0.3], [1.1, z + 0.3], [1.1, z + 0.18], [-1.1, z + 0.18], [-1.1, z + 0.3], [-1.72, z + 0.3], [-1.72, z]], cor, y, TRIM, false);
  const arc: P2[] = Array.from({ length: 17 }, (_, i) => { const a = (i / 16 - 0.5) * 1.62; return [2.18 * -Math.sin(a) / Math.sin(0.81), y + 0.42 + 0.98 * (Math.cos(a) - Math.cos(0.81)) / (1 - Math.cos(0.81))]; });
  m.panel(tr(F, 0, 0, 0.24), [[-2.1, y + 0.48], [2.1, y + 0.48], ...arc], 0, MARBLE); block(m, tr(F, 0, y + 0.46, 0.24), -0.22, 0.22, 0, 0.42, 0, 0.06, TRIM);
  m.trim(F, arc, [[-0.44, 0.2], [-0.42, 0.34], [-0.32, 0.38], [-0.28, 0.62], [-0.14, 0.64], [-0.04, 0.76], [0, 0.76], [0.02, 0]], TRIM);
  return shift(o, 0, Y.door);
}

/** velké okno s uchatou šambránou, které přerušuje římsu */
function great(m: Mason): P2[] {
  const g = tr(F, 0, GREAT.y), o = seg(GREAT.w, GREAT.h, GREAT.rise, 10), a = GREAT.w / 2, h = GREAT.h, z = 0.24;
  m.reveal(g, o, z, -0.5, TRIM); m.panel(g, o, -0.48, GLASS);
  m.plate(g, [[-a - 0.42, 0], [a + 0.42, 0], [a + 0.42, h - 0.65], [a + 0.56, h - 0.65], [a + 0.56, h + 0.32], [a + 0.1, h + 0.5], [0, h + 0.56], [-a - 0.1, h + 0.5], [-a - 0.56, h + 0.32], [-a - 0.56, h - 0.65], [-a - 0.42, h - 0.65]], [o], 0, z, TRIM);
  for (const e of [-1, 1]) block(m, g, e > 0 ? a + 0.41 : -a - 0.42, e > 0 ? a + 0.42 : -a - 0.41, 0, h - 0.65, 0, z, TRIM);
  m.trim(g, jambs(o), [[0.05, z], [0.05, z + 0.06], [0.15, z + 0.08], [0.17, z]], TRIM); m.trim(g, [[a + 0.62, h - 0.5], [a + 0.62, h + 0.36], [a + 0.1, h + 0.55], [-a - 0.1, h + 0.55], [-a - 0.62, h + 0.36], [-a - 0.62, h - 0.5]], [[0, 0], [0, 0.34], [0.1, 0.4], [0.13, 0]], TRIM);
  block(m, g, -a - 0.62, a + 0.62, -0.2, 0, 0, 0.42, TRIM); for (const e of [-1, 1]) block(m, g, e * (a + 0.12) - 0.3, e * (a + 0.12) + 0.3, -0.5, -0.2, 0, 0.3, TRIM);
  m.fine(() => { for (const x of [-a / 3, a / 3]) block(m, g, x - 0.03, x + 0.03, 0, h - 0.05, -0.48, -0.42, IRON); for (let i = 1; i < 5; i++) block(m, g, -a, a, i * h / 5 - 0.03, i * h / 5 + 0.03, -0.48, -0.42, IRON); });
  return shift(o, 0, GREAT.y);
}

/** kámen průčelí a prohnutých nároží */
function front(m: Mason, st: Statues): void {
  const holes: P2[][] = [portal(m), great(m), niche(m, st, F, 0, 'josef')], skip: Box[] = [[-2.25, 2.25, 0, 6.8], [-0.95, 0.95, NICHE.y - 0.28, NICHE.y + NICHE.h + 0.32], [-0.62, 0.62, RELIEF.y - 0.14, RELIEF.y + RELIEF.h + 0.14]];
  relief(m, F, 0, RELIEF.y, RELIEF.w, RELIEF.h, 0);
  rustic(m, F, -2.6, 2.6, Y.base, 12.62, skip);
  // bosáž kolem velkého okna se zužuje do štítu
  for (const e of [-1, 1]) for (let i = 0; i < 12; i++) { const y = Y.frieze - 0.02 + i * 0.36, a = i * 0.36 > 2.4 ? 1.72 : 1.5, b = y < 17 ? 2.55 : 2.55 - (y - 17) * 1.9; if (b - a > 0.12 && y + 0.33 < 18.1) block(m, F, e > 0 ? a : -b, e > 0 ? b : -a, y, y + 0.33, 0, 0.045, RUST); }
  for (const [i, e] of [-1, 1].entries()) {
    const x = e * SIDE_BAY; holes.push(niche(m, st, F, x, i ? 'salvator' : 'biskup'), grille(m, F, x, GRILLE.y, GRILLE.w, GRILLE.h, 0.24), grille(m, F, x, SMALL.y, SMALL.w, SMALL.h, 0.16));
    block(m, F, x - PANEL.w / 2, x + PANEL.w / 2, PANEL.y, PANEL.y + PANEL.h, 0, 0.08, STONE);
    rustic(m, F, x - 1.06, x + 1.17 - (e > 0 ? 0 : 0.11), Y.plinth, 12.75, [[x - 0.95, x + 0.95, NICHE.y - 0.28, NICHE.y + NICHE.h + 0.32], [x - 0.68, x + 0.68, GRILLE.y - 0.2, GRILLE.y + GRILLE.h + 0.2], [x - 0.48, x + 0.48, SMALL.y - 0.22, SMALL.y + SMALL.h + 0.22], [x - 0.52, x + 0.52, PANEL.y - 0.02, PANEL.y + PANEL.h + 0.02]]);
    m.trim(tr(F, x, 0), [[0.85, 1.75], [0.85, 3.65], [-0.85, 3.65], [-0.85, 1.75]], [[0, 0.1], [0, 0.13], [0.05, 0.13], [0.05, 0.1]], FOOT, true);
    for (const [a, b, d] of PILASTERS) pilaster(m, F, e > 0 ? a : -b, e > 0 ? b : -a, d);
    block(m, F, e > 0 ? 2.62 : -HALF, e > 0 ? HALF : -2.62, Y.base, 3.72, 0, 0.1, FOOT);
  }
  m.wall(F, [[-HALF, -m.under], [HALF, -m.under], [HALF, Y.attic], [2.2, Y.attic], [0, Y.apex], [-2.2, Y.attic], [-HALF, Y.attic]], holes, STONE);
  // sokl a jeho římsa, architráv; přerušené portálem a oknem
  for (const e of [-1, 1]) { const z = FRONT, q = (list: P2[]) => (e > 0 ? list : list.map(([x, y]): P2 => [-x, y]).reverse()), run: P2[] = [[2.62, z], ...CORNER, [SIDE, 12.6]];
    m.course(q(run.map(([x, y]): P2 => [x, y]).reverse()), [[0, -m.under], [0.26, -m.under], [0.26, Y.base - 0.16], [0.18, Y.base], [0.1, Y.base + 0.02]], 0, FOOT, false);
    m.course(q([...run].reverse()), [[0.1, 3.7], [0.2, 3.76], [0.24, 3.94], [0.1, Y.plinth], [0, Y.plinth]], 0, TRIM, false);
  }
  for (const side of [0, 1]) for (let i = 0; i < 5; i++) {
    const j = side ? 6 + i : i, { m: f, len } = frame(BODY[j], BODY[j + 1]), c = tr(f, len / 2, 0), pier = i === 0 || i === 4, hole: P2[][] = [];
    if (pier) { pilaster(m, f, 0.02, len - 0.02, 0.14); }
    else if (i === 2) {
      hole.push(niche(m, st, c, 0, side ? 'kniha' : 'svetice')); relief(m, c, 0, RELIEF.y, 0.9, 1.1, 1);
      block(m, c, -0.5, 0.5, PANEL.y, PANEL.y + PANEL.h, 0, 0.08, STONE); m.trim(c, slab(1, GRILLE.y, GRILLE.y + GRILLE.h), [[0, 0], [0, 0.07], [0.16, 0.07], [0.18, 0]], TRIM, true);
      rustic(m, c, -len / 2, len / 2, Y.plinth, 12.75, [[-len, len, NICHE.y - 0.28, NICHE.y + NICHE.h + 0.32], [-0.68, 0.68, GRILLE.y - 0.2, GRILLE.y + GRILLE.h + 0.2], [-0.58, 0.58, RELIEF.y - 0.14, RELIEF.y + 1.24], [-0.52, 0.52, PANEL.y - 0.02, PANEL.y + PANEL.h + 0.02]]);
    } else rustic(m, f, 0, len, Y.plinth, 12.75, []);
    m.wall(f, [[0, -m.under], [len, -m.under], [len, Y.attic], [0, Y.attic]], hole, STONE);
    if (pier) { block(m, f, 0.02, len - 0.02, 16.75, 19.3, 0, 0.1, STONE); block(m, f, 0.22, len - 0.22, 17.15, 18.95, 0.1, 0.14, TRIM); }
    else if (i === 2) { rustic(m, c, -len / 2, len / 2, 16.9, 19.25, [[-0.5, 0.5, 17.25, 18.95]]); block(m, c, -0.5, 0.5, 17.25, 18.95, 0, 0.07, TRIM); } else rustic(m, f, 0, len, 16.9, 19.25, []);
  }
  // atika nad štítem: pilastry a bosáž, kterou nezakrývá šikmá římsa
  for (const e of [-1, 1]) {
    const lie = (y: number) => (Y.apex - y) / (Y.apex - Y.cornice) * (HALF + 1.05); for (const [a, b] of [[7.15, HALF], [3.7, 4.92]] as const) block(m, F, e > 0 ? a : -b, e > 0 ? b : -a, 17, 19.3, 0, 0.1, STONE);
    for (let i = 0; i < 6; i++) { const y = 16.95 + i * 0.385; for (const [a, b] of [[4.92, 7.15], [2.4, 3.7]]) { const l = Math.max(a, lie(y) - 0.4); if (b - l > 0.1) block(m, F, e > 0 ? l : -b, e > 0 ? b : -l, y, y + 0.34, 0, 0.045, RUST); } }
  }
}
/** toskánský pilastr: vysoký sokl, dřík, krk s růžicemi a hlavice */
function pilaster(m: Mason, f: M4, x0: number, x1: number, d: number): void {
  const k = 0.07, w = x1 - x0; block(m, f, x0 - k, x1 + k, Y.base, Y.plinth - 0.02, 0, d + 0.11, FOOT); block(m, f, x0 - k, x1 + k, Y.plinth - 0.02, Y.socle - 0.1, 0, d + 0.09, STONE); block(m, f, x0 - 0.04, x1 + 0.04, Y.socle - 0.1, Y.socle, 0, d + 0.05, STONE);
  block(m, f, x0, x1, Y.socle, Y.neck, 0, d, STONE); block(m, f, x0 - 0.03, x1 + 0.03, Y.neck - 0.12, Y.neck - 0.04, 0, d + 0.04, TRIM); block(m, f, x0, x1, Y.neck, Y.neck + 0.26, 0, d + 0.01, TRIM);
  for (const [y, h, o] of [[0.26, 0.12, 0.08], [0.38, 0.17, 0.17], [0.55, 0.15, 0.24]]) block(m, f, x0 - o, x1 + o, Y.neck + y, Y.neck + y + h, 0, d + o, TRIM);
  if (w > 0.8) { m.trim(tr(f, (x0 + x1) / 2, 0, d + 0.11), slab(w - 0.36, 1.75, 3.45), [[0, 0], [0, 0.03], [0.05, 0.03], [0.05, 0]], FOOT, true); m.fine(() => { for (const e of [-0.3, 0, 0.3]) star(m, tr(f, (x0 + x1) / 2 + e * w, Y.neck + 0.13, d + 0.02), 0.09, TRIM, 8, 0.5); }); }
}

/** hlavní římsa s triglyfy, zubořezem a kazetami podhledu; po bocích pokračuje, u velkého okna se zalamuje do zdi */
function entablature(m: Mason): void {
  const cor: Profile = [[0, 0], [0.09, 0.03], [0.09, 0.1], [0.14, 0.13], [0.14, 0.4], [0.3, 0.43], [0.33, 0.55], [0.86, 0.58], [0.86, 0.96], [0.91, 1], [0.95, 1.2], [1.04, 1.4], [1.05, 1.52]];
  for (const e of [1, -1]) {
    const out: P2[] = [[BREAK, FRONT - 0.2], [BREAK, FRONT], ...CORNER, [SIDE, e > 0 ? CORNICE_END.right : CORNICE_END.left], [SIDE - 0.2, e > 0 ? CORNICE_END.right : CORNICE_END.left]], path = e > 0 ? [...out].reverse() : out.map(([x, z]): P2 => [-x, z]);
    m.course(path, cor, Y.bed, TRIM, false); m.course(path, [[1.05, 1.52], [1.07, 1.54], [1.07, 1.57], [0, 1.78]], Y.bed, ROOF, false);
    const long = path.slice(1, -1); m.course(long, [[0, 0], [0.06, 0], [0.06, 0.2], [0.1, 0.22], [0.1, 0.4], [0.17, 0.43], [0.17, 0.5], [0, 0.5]], Y.capital, TRIM, false);
    for (let i = 1; i < long.length; i++) {
      const { m: f, len } = frame(long[i], long[i - 1]), n = Math.round(len / 0.24), wide = len > 3, stone = wide ? 5 : 1;
      for (let k = 0; k < n; k++) { const x = (k + 0.5) * len / n; block(m, f, x - 0.075, x + 0.075, Y.bed + 0.15, Y.bed + 0.38, 0.14, 0.29, TRIM); }
      if (wide && Math.abs(long[i][1] - long[i - 1][1]) > 5) continue;
      for (let k = 0; k < stone; k++) { const x = wide ? (k + 0.5) * len / stone : len / 2, t = i % 2 === 0 || wide; m.fine(() => { if (t && len > 0.8) { for (const q of [-0.2, 0, 0.2]) block(m, f, x + q - 0.075, x + q + 0.075, Y.frieze + 0.04, Y.bed, 0, 0.06, TRIM); block(m, f, x - 0.3, x + 0.3, Y.frieze - 0.17, Y.frieze - 0.09, 0.1, 0.2, TRIM); } else for (const a of [-0.7, 0, 0.7]) leaf(m, tr(f, x, Y.frieze + 0.12, 0.01).multiply(new THREE.Matrix4().makeRotationZ(a)), 0.26, 0.55, 0.06, TRIM); if (wide && k) { const c = x - len / stone / 2; for (const a of [-0.8, 0, 0.8]) leaf(m, tr(f, c, Y.frieze + 0.12, 0.01).multiply(new THREE.Matrix4().makeRotationZ(a)), 0.24, 0.55, 0.06, TRIM); } }); }
      m.fine(() => { const q = Math.max(1, Math.round(len / 0.95)); for (let k = 0; k < q; k++) { const x = (k + 0.5) * len / q, p = (a: number, z: number) => V(x + a, Y.bed + 0.572 + (z - 0.33) * 0.05, z).applyMatrix4(f); m.quad(p(-0.26, 0.42), p(0.26, 0.42), p(0.26, 0.8), p(-0.26, 0.8), SHADE); m.ball(...V(x, Y.bed + 0.56, 0.61).applyMatrix4(f).toArray() as P3, 0.08, TRIM, 6); } });
    }
  }
  m.course(BODY.map(([x, z]): P2 => [x, z]), [[0, 0], [0.05, 0.02], [0.06, 0.1], [0.15, 0.16], [0.18, 0.28], [0.18, 0.34]], Y.attic - 0.35, TRIM);
  m.course(BODY.map(([x, z]): P2 => [x, z]), [[0.18, 0.34], [0.21, 0.35], [0.21, 0.39], [-0.42, 0.42], [-0.42, -0.2]], Y.attic - 0.35, ROOF);
}

/** omítané boky a závěr; na začátku a na konci boku kamenný pilíř */
function sides(m: Mason): void {
  for (let i = STONE_WALLS; i < BODY.length; i++) {
    const a = BODY[i], b = BODY[(i + 1) % BODY.length], { m: f, len } = frame(a, b), long = Math.abs(a[0]) === SIDE && a[0] === b[0], holes: P2[][] = [];
    if (long) {
      const near = a[1] > b[1]; for (const w of SIDE_WINDOWS) {
        const x = near ? a[1] - w.z : w.z - a[1], g = tr(f, x, w.y), o = seg(w.w, w.h, w.rise, 10); holes.push(shift(o, x, w.y)); m.reveal(g, o, 0, -0.45, PLASTER); m.panel(g, o, -0.43, GLASS); m.trim(g, o, LIP, w.h > 2 ? TRIM : PLASTER, true); if (w.h > 2) block(m, g, -w.w / 2 - 0.35, w.w / 2 + 0.35, -0.38, -0.2, 0, 0.26, TRIM);
        m.fine(() => { const nx = w.h > 2 ? 4 : 3, ny = w.h > 2 ? 7 : 2; for (let k = 1; k < nx; k++) block(m, g, -w.w / 2 + k * w.w / nx - 0.018, -w.w / 2 + k * w.w / nx + 0.018, 0, w.h - w.rise * 0.6, -0.43, -0.38, IRON); for (let k = 1; k < ny; k++) block(m, g, -w.w / 2, w.w / 2, k * w.h / ny - 0.018, k * w.h / ny + 0.018, -0.43, -0.38, IRON); });
      }
      const [p0, p1] = near ? [0, 1.15] : [len - 1.15, len]; block(m, f, p0, p1, -m.under, Y.bed, 0, 0.06, STONE); block(m, f, p0, p1, Y.cornice + 0.2, Y.attic - 0.3, 0, 0.06, STONE);
      const [q0, q1] = near ? [len - 1.3, len] : [0, 1.3]; for (let k = 0; k < 7; k++) block(m, f, q0, q1, Y.cornice - 0.1 + k * 0.45, Y.cornice + 0.31 + k * 0.45, 0, 0.05, STONE);
    }
    m.wall(f, [[0, -m.under], [len, -m.under], [len, Y.attic], [0, Y.attic]], holes, PLASTER);
    if (i < BODY.length) block(m, f, 0, len, -m.under, 0.9, 0, 0.09, FOOT);
  }
}

function roofs(m: Mason): void {
  const v = (p: P3) => V(...p), r = mainRoof(64); for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; m.quad(v(a.low), v(b.low), v(b.high), v(a.high), ROOF); m.fine(() => m.rod(v(a.low), v(a.high), 0.022, SEAM, 4)); }
  for (const p of BACK_ROOF) { if (p.length === 3) m.tri(v(p[0]), v(p[1]), v(p[2]), ROOF); else m.quad(v(p[0]), v(p[1]), v(p[2]), v(p[3]), ROOF); m.rod(v(p[1]), v(p[2]), 0.05, SEAM, 5); }
  // ploché světlíky za nárožími atiky
  for (const e of [-1, 1]) m.mesh(new THREE.SphereGeometry(1, 24, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.Matrix4().makeScale(1.7, 0.42, 1.7).setPosition(e * 7.1, 19.95, 13.1), WHITE, true);
}

/** rámec na oválu: úhel od hlavní osy a poloměr v násobku r; x podél pláště, z ven */
const S = at(0, 0, DOME.z).multiply(new THREE.Matrix4().makeScale(1, 1, DOME.k));
const oval = (a: number, q: number, y = 0): THREE.Vector3 => V(Math.sin(a) * q * DOME.r, y, DOME.z + Math.cos(a) * q * DOME.r * DOME.k);
const upon = (a: number, q: number, y = 0): M4 => { const p = oval(a, q, y); return at(p.x, p.y, p.z, Math.atan2(Math.sin(a) * DOME.k, Math.cos(a))); };
const lathe = (m: Mason, p: P2[], n: number, s: Stone): void => { const run = [0]; for (let i = 1; i < p.length; i++) run.push(run[i - 1] + Math.hypot((p[i][0] - p[i - 1][0]) * DOME.r, p[i][1] - p[i - 1][1])); m.mesh(new THREE.LatheGeometry(p.map(([r, y]) => new THREE.Vector2(r * DOME.r, y)), n), S, s, true, (i) => [Math.floor(i / p.length) / n * Math.PI * 2 * DOME.r, run[i % p.length]]); };

function drum(m: Mason): void {
  const D = DOME, W = D.wall, half = 0.19, o = seg(DRUM_WINDOW.w, DRUM_WINDOW.h, DRUM_WINDOW.rise, 10), plan: P2[] = [];
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, b = a + Math.PI / 8, P = (d: number, y: number) => oval(a + d, W, y), l = P(-half, 0), r = P(half, 0), { m: f, len } = frame([l.x, l.z], [r.x, r.z]), g = tr(f, len / 2, DRUM_WINDOW.y);
    m.wall(f, [[0, D.foot - 1.6], [len, D.foot - 1.6], [len, D.bed], [0, D.bed]], [shift(o, len / 2, DRUM_WINDOW.y)], CREAM);
    for (const [d0, d1] of [[half, 0.3], [0.3, 0.4854], [0.4854, 0.5954]]) m.quad(P(d0, D.foot - 1.6), P(d1, D.foot - 1.6), P(d1, D.bed), P(d0, D.bed), CREAM);
    m.reveal(g, o, 0, -0.45, CREAM, 0.06); m.panel(g, o, -0.43, GLASS); m.trim(g, jambs(o), [[0, 0], [0, 0.08], [0.07, 0.1], [0.3, 0.1], [0.34, 0.15], [0.4, 0.13], [0.41, 0]], CREAM); block(m, g, -1.45, 1.45, -0.2, 0, 0, 0.3, CREAM);
    m.fine(() => { for (const x of [-0.33, 0.33]) block(m, g, x - 0.022, x + 0.022, 0, DRUM_WINDOW.h - 0.06, -0.43, -0.37, IRON); for (let k = 1; k < 6; k++) block(m, g, -1, 1, k * 0.66 - 0.022, k * 0.66 + 0.022, -0.43, -0.37, IRON); m.trim(g, [[1.32, 3.1], [1.32, 3.7], [0.9, 4.12], [0, 4.32], [-0.9, 4.12], [-1.32, 3.7], [-1.32, 3.1]], [[0, 0], [0, 0.1], [0.06, 0.1], [0.06, 0]], CREAM); });
    // dvojice sloupů na společném podstavci, po stranách pilastry
    const p = upon(b, W); block(m, p, -1.62, 1.62, D.foot - 1.2, D.base - 0.25, -0.2, 0.22, LILAC); block(m, p, -1.08, 1.08, D.foot - 1.2, D.base - 0.25, 0, 0.66, PINK); block(m, p, -1.7, 1.7, D.base - 0.25, D.column, -0.2, 0.3, LILAC); block(m, p, -1.16, 1.16, D.base - 0.25, D.column, 0, 0.75, PINK);
    for (const e of [-1, 1]) {
      const c = oval(b + e * PAIR, W + 0.04), q = upon(b + e * PAIR, W + 0.04), R = COLUMN_R, f2 = upon(b + e * FLANK, W);
      m.loft(c.x, c.z, [[R * 1.28, D.column], [R * 1.3, D.column + 0.12], [R * 1.1, D.column + 0.2], [R * 1.14, D.column + 0.28], [R, D.column + 0.36], [R, D.column + 1.4], [R * 0.95, D.column + 2.8], [R * 0.87, D.neck]], 16, PINK, 0, true);
      m.loft(c.x, c.z, [[R * 0.87, D.neck], [R * 1.0, D.neck + 0.06], [R * 0.9, D.neck + 0.1], [R * 1.12, D.neck + 0.3]], 16, GREY, 0, true); block(m, q, -0.4, 0.4, D.neck + 0.33, D.capital, -0.4, 0.4, GREY); block(m, q, -0.36, 0.36, D.neck + 0.2, D.neck + 0.33, -0.3, 0.32, GREY);
      m.fine(() => { for (const s of [-1, 1]) { volute(m, tr(q, s * 0.33, D.neck + 0.17, 0.26), 0.17, 0.1, GREY, 1.8, s); m.rod(V(s * 0.33, D.neck + 0.17, -0.3).applyMatrix4(q), V(s * 0.33, D.neck + 0.17, 0.27).applyMatrix4(q), 0.12, GREY, 8); } bud(m, tr(q, 0, D.neck + 0.1, 0.3), 0.22, 0.2, 0.08, GREY); });
      block(m, f2, -0.27, 0.27, D.column, D.neck + 0.05, -0.1, 0.16, LILAC); block(m, f2, -0.33, 0.33, D.column, D.column + 0.25, -0.1, 0.23, LILAC); block(m, f2, -0.36, 0.36, D.neck + 0.3, D.capital, -0.1, 0.27, GREY); m.fine(() => { for (const s of [-1, 1]) volute(m, tr(f2, s * 0.25, D.neck + 0.17, 0.16), 0.14, 0.08, GREY, 1.6, s); });
    }
    block(m, p, -0.3, 0.3, D.column, D.capital, -0.1, 0.12, LILAC); m.fine(() => { const c = tr(p, 0, D.neck + 0.22, 0.13); block(m, c, -0.03, 0.03, -0.22, 0.22, 0, 0.05, CROSS); block(m, c, -0.14, 0.14, -0.01, 0.06, 0, 0.05, CROSS); });
    for (const [d, q] of [[-0.12, W], [0, W], [0.12, W], [0.172, W], [0.172, W + 0.022], [0.248, W + 0.022], [0.248, W + 0.083], [0.5374, W + 0.083], [0.5374, W + 0.022], [0.6134, W + 0.022], [0.6134, W]] as const) { const c = oval(a + d, q); plan.push([c.x, c.z]); }
  }
  m.course(plan, [[0, 0], [0.04, 0], [0.04, 0.16], [0.08, 0.18], [0.1, 0.28], [0, 0.3]], D.capital, PINK); m.prism(plan, D.capital, D.eave - 0.55, CREAM, false, true);
  m.course(plan, [[0, 0], [0.05, 0.03], [0.08, 0.14], [0.13, 0.18], [0.3, 0.2], [0.3, 0.36], [0.35, 0.42], [0.42, 0.58], [0.42, 0.66]], D.eave - 0.66, PINK); m.course(plan, [[0.42, 0.66], [0.45, 0.67], [0.45, 0.71], [-0.35, 0.95]], D.eave - 0.66, SEAM);
}

function dome(m: Mason): void {
  const D = DOME, n = 22, hs = Array.from({ length: n + 1 }, (_, i) => D.spring - 0.12 + (D.top - D.spring + 0.12) * Math.sin(i / n * Math.PI / 2)), at2 = (a: number, h: number, o: number) => oval(a, shell(h) + o / D.r, h);
  lathe(m, hs.map((h): P2 => [shell(h), h]), 64, SHELL); lathe(m, [[shell(D.spring) + 0.02, D.spring - 0.2], [shell(D.spring) + 0.022, D.spring + 0.12], [shell(D.spring) + 0.002, D.spring + 0.2]], 64, SEAM);
  for (let i = 0; i < 8; i++) for (const t of [-0.105, 0, 0.105]) for (let j = 0; j < n; j++) {
    const b = (i + 0.5) * Math.PI / 4 + t, w = 0.034, a = hs[j], c = hs[j + 1], up = (d: number, h: number, o: number) => at2(b + d, h, o);
    m.quad(up(-w, a, 0.1), up(w, a, 0.1), up(w, c, 0.1), up(-w, c, 0.1), SHELL); m.quad(up(w, a, 0.1), up(w * 1.5, a, -0.01), up(w * 1.5, c, -0.01), up(w, c, 0.1), SHELL); m.quad(up(-w * 1.5, a, -0.01), up(-w, a, 0.1), up(-w, c, 0.1), up(-w * 1.5, c, -0.01), SHELL);
  }
  // spáry plechů
  m.fine(() => {
    for (let k = 1; k < 15; k++) { const h = D.spring + (D.top - D.spring) * Math.sin(k / 15 * Math.PI / 2) * 0.99; for (let i = 0; i < 64; i++) { const a = i / 64 * Math.PI * 2, b = (i + 1) / 64 * Math.PI * 2; m.quad(at2(a, h, 0.012), at2(b, h, 0.012), at2(b, h + 0.035, 0.012), at2(a, h + 0.035, 0.012), SEAM); } }
    for (let i = 0; i < 8; i++) for (let k = -3; k <= 3; k++) for (let j = 0; j < n - 3; j++) { const a = i * Math.PI / 4 + k * 0.066, w = 0.0022; m.quad(at2(a - w, hs[j], 0.02), at2(a + w, hs[j], 0.02), at2(a + w, hs[j + 1], 0.02), at2(a - w, hs[j + 1], 0.02), SEAM); }
  });
  // lucerna
  const L = LANTERN, R = L.r * D.r, oct = ngon(0, 0, L.r * D.r, 8, Math.PI / 8).map(([x, z]): P2 => [x, D.z + z * D.k]), o = roundArch(0.66, 1.78, 10);
  lathe(m, [[0.3, L.foot], [0.29, L.foot + 0.16], [0.24, L.foot + 0.3], [L.r * 0.9, L.foot + 0.32]], 48, SEAM);
  for (let i = 0; i < 8; i++) {
    const a = oct[i], b = oct[(i + 1) % 8], { m: f, len } = frame(a, b), g = tr(f, len / 2, L.sill); m.wall(f, [[0, L.foot], [len, L.foot], [len, L.eave - 0.3], [0, L.eave - 0.3]], [shift(o, len / 2, L.sill)], CREAM); m.reveal(g, o, 0, -0.25, CREAM); m.panel(g, o, -0.24, GLASS); m.trim(g, jambs(o), [[0, 0], [0, 0.05], [0.1, 0.05], [0.11, 0]], CREAM);
    const q = at(a[0], 0, a[1], Math.atan2(a[0], a[1] - D.z)); block(m, q, -0.17, 0.17, L.foot, L.wall, -0.1, 0.1, PINK); block(m, q, -0.22, 0.22, L.foot, L.sill - 0.05, -0.1, 0.15, PINK); block(m, q, -0.23, 0.23, L.wall - 0.28, L.wall, -0.1, 0.18, GREY); m.fine(() => { for (const e of [-1, 1]) volute(m, tr(q, e * 0.15, L.wall - 0.16, 0.12), 0.1, 0.06, GREY, 1.4, e); for (const x of [0]) block(m, g, x - 0.012, x + 0.012, 0, 2.05, -0.24, -0.2, IRON); for (let k = 1; k < 5; k++) block(m, g, -0.33, 0.33, k * 0.4, k * 0.4 + 0.02, -0.24, -0.2, IRON); });
  }
  m.course(oct, [[0, 0], [0.12, 0.02], [0.14, 0.14], [0.24, 0.2], [0.26, 0.32], [0.38, 0.4], [0.4, 0.46], [0.1, 0.52]], L.wall - 0.04, PINK); m.course(oct, [[0, 0], [0.06, 0], [0.08, 0.1], [0, 0.12]], L.sill - 0.18, PINK);
  lathe(m, [...CAP.slice(0, 2), [0.246, 41.8], ...CAP.slice(2, 4), [0.147, 42.72], ...CAP.slice(4)], 32, SHELL); for (let i = 0; i < 8; i++) for (let j = 1; j < CAP.length; j++) { const a = (i + 0.5) * Math.PI / 4; m.rod(oval(a, CAP[j - 1][0], CAP[j - 1][1]), oval(a, CAP[j][0], CAP[j][1]), 0.045, SHELL, 5); }
  // kovaný svazek, makovice a dvojitý kříž
  const z = D.z; m.rod(V(0, L.cap - 0.1, z), V(0, L.top - 0.1, z), 0.045, IRON, 8); m.fine(() => { for (let i = 0; i < 6; i++) { const f = at(0, 0, z, i * Math.PI / 3); volute(m, tr(f, 0.16, L.cap + 0.18), 0.16, 0.03, IRON, 1.4, 1); volute(m, tr(f, 0.12, L.cap + 0.52), 0.12, 0.03, IRON, 1.4, 1); } });
  m.ball(0, L.ball, z, 0.26, GOLD, 20); m.rod(V(0, L.ball + 0.2, z), V(0, L.top, z), 0.035, GOLD, 6); for (const [y, w] of [[45.0, 0.36], [45.32, 0.24]]) { m.rod(V(-w, y, z), V(w, y, z), 0.03, GOLD, 6); for (const e of [-1, 1]) m.ball(e * w, y, z, 0.055, GOLD, 8); } m.ball(0, L.top, z, 0.055, GOLD, 8); void R;
}

/** schodiště na skutečné dlažbě, zábradlí a kamenné kašny s kartuší */
function forecourt(m: Mason): void {
  const street = m.ground(0, FRONT + STAIR.depth), rise = Y.door - street, tread = (STAIR.depth - STAIR.landing) / (STAIR.n - 1);
  for (let i = 0; i < STAIR.n; i++) { const d = STAIR.depth - i * tread, h = STAIR.half + (STAIR.n - 1 - i) * 0.24, y = street + rise * (i + 1) / STAIR.n; block(m, F, -h, h, -m.under, y - 0.045, 0, d - 0.035, FOOT); block(m, F, -h, h, y - 0.045, y, 0, d, STONE); }
  for (const e of [-1, 1]) {
    const p = (x: number, y: number, z: number) => V(e * x, y, FRONT + z); m.rod(p(3.05, Y.door + 0.95, 0.3), p(3.75, street + 0.85, STAIR.depth + 0.1), 0.022, IRON, 6); for (const [x, y, z] of [[3.05, Y.door, 0.3], [3.4, Y.door - 0.4, 1.7], [3.75, street, STAIR.depth + 0.1]] as const) m.rod(p(x, y - 0.1, z), p(x, y + (z > 3 ? 0.85 : z > 1 ? 0.92 : 0.95), z), 0.02, IRON, 6);
    const g0 = m.ground(e * FOUNTAINS.x, FRONT + 0.6), f = tr(F, e * FOUNTAINS.x, g0, 0.26), w = FOUNTAINS.w / 2, d = FOUNTAINS.d, H = FOUNTAINS.h;
    block(m, f, -w, w, -1, 0.22, 0, d, FOOT); block(m, f, -w * 0.8, w * 0.8, 0.22, H - 0.42, 0, d * 0.72, FOOT); block(m, f, -w * 0.98, w * 0.98, H - 0.42, H - 0.3, 0, d * 0.9, TRIM); block(m, f, -w * 1.06, w * 1.06, H - 0.3, H - 0.2, 0, d, TRIM); m.plate(f, [[-w * 0.6, H - 0.2], [w * 0.6, H - 0.2], [w * 0.42, H - 0.02], [0, H + 0.1], [-w * 0.42, H - 0.02]], [], 0, d * 0.7, TRIM);
    m.trim(tr(f, 0, 0.95, d * 0.72), roundArch(0.62, 0.1, 10), [[0, 0], [0, 0.05], [0.07, 0.07], [0.1, 0]], TRIM, true); m.fine(() => { for (const q of [-1, 1]) { volute(m, tr(f, q * w * 0.86, 0.5, d * 0.35), 0.2, 0.2, TRIM, 1.5, q); volute(m, tr(f, q * w * 0.86, H - 0.62, d * 0.35), 0.15, 0.2, TRIM, 1.5, q); leaf(m, tr(f, q * 0.42, 0.75, d * 0.72), 0.18, 0.5, 0.08, TRIM); } leaf(m, tr(f, 0, 1.42, d * 0.72), 0.3, 0.32, 0.1, TRIM); });
  }
}

export function krizovnici(m: Mason, st: Statues): void {
  front(m, st); pediment(m); entablature(m); sides(m); roofs(m); drum(m); dome(m); forecourt(m);
  for (const [i, [x, z, yaw]] of ANGELS.entries()) {
    const y = i === 2 ? Y.apex + 0.75 : Y.attic + 0.4, q = at(x, 0, z, yaw), id = 'andel';
    block(m, q, -0.45, 0.45, Y.attic - 0.1, y - 0.42, -0.42, 0.42, FOOT); m.quad(V(-0.45, y - 0.42, -0.42).applyMatrix4(q), V(0.45, y - 0.42, -0.42).applyMatrix4(q), V(0.45, Y.attic - 0.1, -0.42).applyMatrix4(q), V(-0.45, Y.attic - 0.1, -0.42).applyMatrix4(q), FOOT); block(m, q, -0.52, 0.52, y - 0.42, y - 0.32, -0.5, 0.5, FOOT); block(m, q, -0.4, 0.4, y - 0.32, y, -0.38, 0.38, DARK);
    const k = 2.35 / (st.get(id)!.max.y - st.get(id)!.min.y); figure(m, st, id, scaled(at(x, y, z, yaw + [0.35, -0.25, 0.1, 0.3, -0.35][i]), k), DARK);
    if (i === 2) { const p = (a: number, b: number) => V(0.42 + a, y + b, z + 0.42); m.rod(p(-0.12, 0.1), p(0.42, 2.75), 0.085, DARK, 6); m.rod(p(0.0, 2.1), p(0.66, 1.98), 0.08, DARK, 6); }
  }
}
