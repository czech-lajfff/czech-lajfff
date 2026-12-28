// Schwarzenberský palác v Ultra (Agostino Galli 1545–1567): sgrafitová psaníčka, fabion s lunetami, stupňovité štíty,
// arkády nádvoří a vstupní zeď s vázami. Rozměry sdílí s běžným modelem schwarzenbergPlan.ts; rostlinná výzdoba sgrafit
// je obecná (spirálové úponky), figurální pole ani nápisy model nekopíruje.
import * as THREE from 'three';
import { centerMason } from '../../modelCenter';
import { CENTER, ATTIC, BLOCK, CELLAR, CHIMNEYS, COURT, COVE, DOOR, DORMERS, GABLES, GATE, LINK, LODGE, LUNETTE, ROOF, STABLE, STABLE_ROOF, TERRACE, WALLS, Y, blockBase, blocks, courtFloor, coveAt, coveMesh, gableHalf, gablePilasters, rowsClear, type Gable, type P3, type Wall, type XZ } from '../../schwarzenbergPlan';
import { GLASS, IRON, slab } from './gothic';
import { KIND, LAYER, at, jambs, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { turned, volute } from './ornament';
import { V, block, tr, wallFrame } from './palace';

const LIGHT: Stone = { color: '#d5cdbc', layer: LAYER.stucco, rough: 0.94, soot: 0.08 }, DARK: Stone = { color: '#6d6459', kind: KIND.paint, rough: 0.95 }, LINE: Stone = { color: '#82796c', kind: KIND.paint, rough: 0.95 }, VINE: Stone = { color: '#d5cdbc', kind: KIND.paint, rough: 0.95 };
const ENV_DARK: Stone = { color: '#877d6f', kind: KIND.paint, rough: 0.95 }, ENV_TOP: Stone = { color: '#aba190', kind: KIND.paint, rough: 0.95 }, ENV_LINE: Stone = { color: '#978d7e', kind: KIND.paint, rough: 0.95 };
const FIELD: Stone = { color: '#736a5e', layer: LAYER.stucco, rough: 0.95 }, STONE: Stone = { color: '#b3a07f', soot: 0.16 }, PLINTH: Stone = { color: '#a49379', soot: 0.3 }, VASE: Stone = { color: '#5a5145', soot: 0.5 }, GABLE: Stone = { color: '#ab9e8e', layer: LAYER.stucco, soot: 0.12 }, CORNICE: Stone = { color: '#b9ac9a', soot: 0.24 };
const SLATE: Stone = { color: '#6a6e74', layer: LAYER.slate, rough: 0.7 }, LEAD: Stone = { color: '#6b7075', rough: 0.55, metal: 0.35 }, WOOD: Stone = { color: '#6e4329', layer: LAYER.wood, rough: 0.6 }, DOORS: Stone = { color: '#7b4a2a', layer: LAYER.wood, rough: 0.62 }, SHADE: Stone = { color: '#1d1916', kind: KIND.paint };
const OCHRE: Stone = { color: '#cbb994', layer: LAYER.stucco, soot: 0.14 }, TILES: Stone = { color: '#b9583a', layer: LAYER.tile, rough: 0.86 }, PAVING: Stone = { color: '#b3aca0', kind: KIND.ashlar, rough: 0.9 };
type M4 = THREE.Matrix4;
const HOOD: Profile = [[0, 0], [0.03, 0.1], [0.12, 0.24], [0.19, 0.28], [0.23, 0.05], [0.23, 0]], LISTEL: Profile = [[0, 0], [0, 0.05], [0.08, 0.06], [0.11, 0]];
const EPS = 0.018;

/** převod bodu výzdoby [x, y] na povrch */
type Map2 = (x: number, y: number) => THREE.Vector3;
const flatMap = (f: M4, z = EPS): Map2 => (x, y) => V(x, y, z).applyMatrix4(f);
function ribbon(m: Mason, map: Map2, pts: P2[], w: number, s: Stone): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1], l = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / l * w / 2, ny = (bx - ax) / l * w / 2;
    m.quad(map(ax - nx, ay - ny), map(bx - nx, by - ny), map(bx + nx, by + ny), map(ax + nx, ay + ny), s);
  }
}
/** úponek: spirála s lístky, `d` směr točení */
function tendril(m: Mason, map: Map2, x: number, y: number, r: number, d: number, s: Stone, turn = 0): void {
  const n = 12, pts: P2[] = Array.from({ length: n + 1 }, (_, i) => { const t = i / n, a = turn + d * t * Math.PI * 2.9, q = r * (1 - 0.82 * t); return [x + Math.cos(a) * q, y + Math.sin(a) * q]; });
  ribbon(m, map, pts, r * 0.17, s);
  const leaf = (a: P2, b: P2, w: number) => { const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l * w, ny = (b[0] - a[0]) / l * w; m.quad(map(...a), map(mx - nx, my - ny), map(...b), map(mx + nx, my + ny), s); };
  for (const i of [1, 3, 5]) { const [px, py] = pts[i], a = turn + d * i / n * Math.PI * 2.9 + d * 0.75; leaf([px, py], [px + Math.cos(a) * r * 0.5, py + Math.sin(a) * r * 0.5], r * 0.13); }
  leaf([x - r * 0.16, y], [x + r * 0.16, y], r * 0.15);
}
/** pole s úponky v obdélníku; `inside` ořízne spirály mimo tvar */
function vines(m: Mason, map: Map2, x0: number, x1: number, y0: number, y1: number, s: Stone, inside: (x: number, y: number, r: number) => boolean = () => true, cell = 0.8): void {
  const rows = Math.max(1, Math.round((y1 - y0) / cell)), h = (y1 - y0) / rows, n = Math.max(1, Math.round((x1 - x0) / h)), w = (x1 - x0) / n, r = Math.min(w, h) * 0.46;
  for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) { const x = x0 + (i + 0.5) * w, y = y0 + (j + 0.5) * h; if (inside(x, y, r)) tendril(m, map, x, y, r, (i + j) % 2 ? 1 : -1, s, (i + j) % 2 ? Math.PI : 0); }
}
/** vlys: střídavé spirály mezi dvěma linkami */
function frieze(m: Mason, f: M4, x0: number, x1: number, y0: number, y1: number, z = EPS): void {
  m.panel(f, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], z, FIELD);
  m.fine(() => { const map = flatMap(f, z + EPS), g = 0.07; vines(m, map, x0 + 0.05, x1 - 0.05, y0 + g, y1 - g, VINE); for (const y of [y0 + 0.02, y1 - 0.055]) ribbon(m, map, [[x0, y + 0.02], [x1, y + 0.02]], 0.035, VINE); });
}

/** psaníčko: jemná linka rámu, tlumená spodní a světlejší horní plocha a lehký motiv v pravém trojúhelníku */
function envelopes(m: Mason, f: M4, len: number, y0: number, y1: number, clear: number[][], s0 = 0): void {
  const map = flatMap(f), rows = Math.max(1, Math.round((y1 - y0) / BLOCK.h)), h = (y1 - y0) / rows, list = blocks(len, y0, y1, clear);
  const tri = (a: P2, b: P2, c: P2, s: Stone) => m.tri(map(...a), map(...b), map(...c), s);
  for (const [s, e, y] of list) {
    const x0 = -s0 - e + 0.08, x1 = -s0 - s - 0.08;
    tri([x0, y + 0.08], [x1, y + 0.08], [(x0 + x1) * 0.5, y + h * 0.5], ENV_DARK);
  }
  m.fine(() => {
    for (const [s, e, y] of list) {
      const a = -s0 - e + 0.035, b = -s0 - s - 0.035, lo = y + 0.035, hi = y + h - 0.035, t = 0.026;
      for (const [p, q, r, v] of [[a, b, lo, lo + t], [a, b, hi - t, hi], [a, a + t, lo, hi], [b - t, b, lo, hi]])
        m.quad(map(p, r), map(q, r), map(q, v), map(p, v), ENV_LINE);
      const x0 = -s0 - e + 0.08, x1 = -s0 - s - 0.08, cx = (x0 + x1) * 0.5, cy = y + h * 0.5, loIn = y + 0.08, hiIn = y + h - 0.08;
      const rw = x1 - cx, hh = hiIn - cy;
      tri([x0, hiIn], [cx, cy], [x1, hiIn], ENV_TOP);
      tri([cx + rw * 0.08, cy], [x1 - rw * 0.06, cy - 0.014], [x1 - rw * 0.06, cy + 0.014], ENV_LINE);
      tri([cx + rw * 0.34, cy + 0.006], [cx + rw * 0.72, cy + hh * 0.4], [cx + rw * 0.56, cy + hh * 0.42], ENV_LINE);
      tri([cx + rw * 0.34, cy - 0.006], [cx + rw * 0.56, cy - hh * 0.42], [cx + rw * 0.72, cy - hh * 0.4], ENV_LINE);
    }
  });
}

/** okno s kamennou šambránou, sdružené se středním sloupkem; vrátí otvory do stěny */
function window_(m: Mason, g: M4, s: number, y: number, w: number, h: number, pair: boolean, hood: boolean, bars = false): P2[][] {
  const f = tr(g, -s, y), W = pair ? 2 * w + 0.36 : w, lights = pair ? [-(w / 2 + 0.18), w / 2 + 0.18] : [0], face = slab(W + 0.44, -0.22, h + 0.22), holes = lights.map((x) => slab(w, 0, h).map(([a, b]): P2 => [a + x, b]));
  m.wall(f, face, holes, STONE, 0.07); m.reveal(f, face, 0, 0.07, STONE);
  for (const [i, o] of holes.entries()) {
    const c = tr(f, lights[i], 0); m.reveal(f, o, 0.07, -0.28, STONE); m.panel(f, o, -0.26, GLASS);
    m.fine(() => {
      m.trim(f, o, [[0, 0.07], [0, 0.11], [0.06, 0.11], [0.09, 0.07]], STONE, true);
      const bar = (a: number, b: number, y0: number, y1: number, t = 0.07) => block(m, c, a, b, y0, y1, -0.26, -0.26 + t, WOOD); bar(-w / 2, -w / 2 + 0.07, 0, h); bar(w / 2 - 0.07, w / 2, 0, h); bar(-w / 2, w / 2, 0, 0.08); bar(-w / 2, w / 2, h - 0.08, h); bar(-0.035, 0.035, 0, h);
      const t = h > 2 ? h * 0.62 : h * 0.5; bar(-w / 2, w / 2, t - 0.05, t + 0.05, h > 2 ? 0.1 : 0.05); if (h > 2) bar(-w / 2, w / 2, t / 2 - 0.02, t / 2 + 0.02, 0.05);
      if (bars) { for (let k = 1; k < 5; k++) { const x = -w / 2 + k / 5 * w; m.rod(V(x, 0, -0.06).applyMatrix4(c), V(x, h, -0.06).applyMatrix4(c), 0.015, IRON, 4); } for (let k = 1; k < 7; k++) m.rod(V(-w / 2, k / 7 * h, -0.06).applyMatrix4(c), V(w / 2, k / 7 * h, -0.06).applyMatrix4(c), 0.013, IRON, 4); }
    });
  }
  if (hood) { block(m, f, -W / 2 - 0.22, W / 2 + 0.22, h + 0.22, h + 0.36, 0, 0.09, STONE); m.trim(f, [[W / 2 + 0.36, h + 0.36], [-W / 2 - 0.36, h + 0.36]], HOOD, STONE); m.trim(f, [[W / 2 + 0.3, -0.24], [-W / 2 - 0.3, -0.24]], [[0, 0], [0.03, 0.13], [0.09, 0.13], [0.11, 0]], STONE); }
  return [shift(slab(W + 0.42, -0.21, h + 0.21), -s, y)];
}

/** fabion s vaničkami lunet, lemy oblouků, úponky v cviklech a okapový žlab */
function cornice(m: Mason, g: M4, w: Wall, L: number): void {
  const q = coveMesh(L, w.lunettes, w.ends, 14, 6), P = ([s, y, d]: P3) => V(-s, y, d).applyMatrix4(g), lun = w.lunettes, { half, rise } = LUNETTE;
  for (const c of q.cove) m.quad(P(c[0]), P(c[1]), P(c[2]), P(c[3]), FIELD, null, [1, 0.7, 0.7, 1]); for (const c of q.vault) m.quad(P(c[0]), P(c[1]), P(c[2]), P(c[3]), FIELD, null, [0.8, 0.6, 0.6, 0.8]);
  const x = (s: number, d: number): number => (s <= 0.02 ? s - w.ends[0] * d : s >= L - 0.02 ? s + w.ends[1] * d : s), on: Map2 = (a, y) => { const d = coveAt(Math.min(Y.top, y)); return V(a, y - EPS * 1.4 * Math.min(1, d), d + EPS * 1.2).applyMatrix4(g); };
  for (const c of lun) { const o: P2[] = Array.from({ length: 15 }, (_, i) => { const a = Math.PI * i / 14; return [-c + half * Math.cos(a), Y.cove + rise * Math.sin(a)]; }); const open = w.rows.some((r) => r.y > 14 && r.s.includes(c)), chord = Math.PI * 0.127; m.panel(g, open ? Array.from({ length: 13 }, (_, i): P2 => { const a = chord + (Math.PI - 2 * chord) * i / 12; return [-c + half * Math.cos(a), Y.cove + rise * Math.sin(a)]; }) : o, EPS, FIELD); m.fine(() => { vines(m, flatMap(g, 2 * EPS), -c - 1.2, -c + 1.2, Y.cove + 0.95, Y.cove + rise - 0.1, VINE, (vx, vy, r) => (Math.abs(vx + c) + r) ** 2 / half ** 2 + ((vy + r - Y.cove) / rise) ** 2 < 1.05, 0.5); ribbon(m, flatMap(g, 2 * EPS), o.map(([a, b]): P2 => [-c + (a + c) * 0.95, Y.cove + (b - Y.cove) * 0.95]), 0.05, VINE); }); }
  m.fine(() => {
    // světlé lemy kolem oblouků na ploše fabionu, úponky mezi nimi
    for (const c of lun) for (const [k, t] of [[1.05, 0.09], [1.15, 0.035]] as const) ribbon(m, on, Array.from({ length: 17 }, (_, i): P2 => { const a = Math.PI * i / 16; return [-c + half * k * Math.cos(a), Math.min(Y.top - 0.02, Y.cove + rise * k * Math.sin(a))]; }).filter(([a]) => a < 0 && a > -L), t, VINE);
    vines(m, on, -L + 0.1, -0.1, Y.cove + 0.12, Y.top - 0.25, VINE, (vx, vy, r) => lun.every((c) => ((vx + c) / (half * 1.15 + r * 0.7)) ** 2 + ((vy - Y.cove) / (rise * 1.1 + r * 0.7)) ** 2 > 1), 0.62);
    ribbon(m, on, [[-x(L, 1.3), Y.top - 0.1], [-x(0, 1.3), Y.top - 0.1]], 0.05, VINE);
  });
  const e = (i: number, d: number): number => (i ? -L - w.ends[1] * d : w.ends[0] * d), Q = (i: number, y: number, d: number) => V(e(i, d), y, d).applyMatrix4(g);
  for (const [y0, d0, y1, d1, s] of [[Y.top, COVE.d, Y.top + 0.14, COVE.d + 0.1, LIGHT], [Y.top + 0.14, COVE.d + 0.1, Y.eaves - 0.1, COVE.lip, LEAD], [Y.eaves - 0.1, COVE.lip, Y.eaves + 0.03, COVE.lip - 0.02, LEAD]] as const) m.quad(Q(1, y0, d0), Q(0, y0, d0), Q(0, y1, d1), Q(1, y1, d1), s);
}

function side(m: Mason, w: Wall): void {
  const { f, m: g } = wallFrame(w.a, w.b), L = f.len, low = w.batter ? Y.batter : -m.under, holes: P2[][] = [];
  for (const r of w.rows) for (const s of r.s) holes.push(...window_(m, g, s, r.y, r.w, r.h, !!r.pair, !!r.hood, r.bars));
  for (const a of w.arches ?? []) {
    const c = tr(g, -a.s, 0.3), o = roundArch(a.w, a.top - a.w / 2 - 0.3, 14), W = a.w / 2; holes.push(shift(o, -a.s, 0.3)); m.reveal(c, o, 0, -0.55, STONE); m.panel(c, o, -0.52, GLASS);
    m.trim(c, jambs(o).slice(1, -2), a.w > 4 ? LISTEL : [[0, 0], [0, 0.07], [0.12, 0.08], [0.2, 0.12], [0.26, 0]], CORNICE);
    for (const e of [-1, 1]) block(m, c, e * (W + 0.12) - 0.2, e * (W + 0.12) + 0.2, a.top - W - 0.42, a.top - W - 0.24, -0.1, 0.13, CORNICE);
    m.fine(() => { for (const x of a.w > 4 ? [-1.5, -0.5, 0.5, 1.5] : [-0.6, 0.6]) block(m, c, x - 0.03, x + 0.03, 0, a.top - 0.35 - Math.abs(x) * 0.3, -0.52, -0.42, IRON); block(m, c, -W, W, a.top - W - 0.35, a.top - W - 0.27, -0.52, -0.42, IRON); });
    // klenáky velkého oblouku průjezdu
    if (a.w > 4) m.fine(() => { for (let i = 0; i < 13; i++) { const t = Math.PI * (i + 0.5) / 13, p = (r: number, q: number): P2 => [Math.cos(t + q) * r, a.top - W - 0.3 + Math.sin(t + q) * r]; const map = flatMap(c), q = Math.PI / 26 * 0.75; m.tri(map(...p(W + 0.35, -q)), map(...p(W + 1.15, -q)), map(...p(W + 0.8, q)), DARK); } });
  }
  if (w.id === 'front') { // vchod do galerie
    const d = DOOR, c = tr(g, -d.s, d.y), o = slab(d.w, 0, d.h); holes.push(shift(slab(d.w + 0.66, -0.3, d.h + 1.3), -d.s, d.y)); m.wall(c, slab(d.w + 0.7, -0.4, d.h + 1.32), [slab(d.w, -0.39, d.h)], STONE, 0.1); m.reveal(c, slab(d.w + 0.7, -0.4, d.h + 1.32), 0, 0.1, STONE); m.reveal(c, slab(d.w, -0.39, d.h), 0.1, -0.35, STONE); m.panel(c, slab(d.w, -0.39, d.h), -0.33, DOORS);
    m.trim(c, [[d.w / 2 + 0.7, d.h + 1.32], [-d.w / 2 - 0.7, d.h + 1.32]], [[0, 0], [0.04, 0.14], [0.14, 0.32], [0.22, 0.38], [0.27, 0]], STONE); m.trim(c, slab(1.7, d.h + 0.32, d.h + 1.05), LISTEL, STONE, true); block(m, c, -d.w / 2 - 0.3, d.w / 2 + 0.3, -0.6, 0, 0, 0.45, PLINTH);
    m.fine(() => { m.trim(c, jambs(o), [[0, 0.1], [0, 0.15], [0.1, 0.15], [0.14, 0.1]], STONE); block(m, c, -0.04, 0.04, 0, d.h, -0.33, -0.22, DOORS); for (const e of [-1, 1]) for (let i = 0; i < 4; i++) { const p = tr(c, e * d.w / 4, 0.2 + i * 0.74, -0.33), D: P2[] = [[-0.3, 0.32], [0, 0], [0.3, 0.32], [0, 0.64]]; m.trim(p, D, [[0, 0], [0, 0.05], [0.06, 0.05], [0.09, 0]], DOORS, true); } });
  }
  // horní okraj stěny obíhá lunety, okna druhého patra jsou celá uvnitř obrysu
  const crown: P2[] = [...w.lunettes].sort((a, b) => a - b).flatMap((c) => Array.from({ length: 15 }, (_, i): P2 => { const a = Math.PI * i / 14; return [-c + LUNETTE.half * Math.cos(a), Y.cove + LUNETTE.rise * Math.sin(a)]; }));
  m.wall(g, [[-L, low], [0, low], [0, Y.cove], ...crown, [-L, Y.cove]], holes, LIGHT);
  const frz = [...w.lunettes].sort((a, b) => a - b); let s0 = 0; for (const c of [...frz, L + LUNETTE.half]) { const s1 = c - LUNETTE.half - 0.05; if (s1 - s0 > 0.35) frieze(m, g, -s1, -s0, Y.frieze, Y.cove - 0.03); s0 = c + LUNETTE.half + 0.05; }
  envelopes(m, g, L, blockBase(w), Y.frieze, rowsClear(w)); cornice(m, g, w, L);
  if (w.strip !== undefined) { block(m, g, -w.strip - 0.4, -w.strip + 0.4, 0, Y.cove, 0, 0.08, LIGHT); envelopes(m, tr(g, -w.strip + 0.4, 0, 0.08), 0.8, 0.8, Y.frieze, []); }
  if (w.arches) { // kladí arkády s vlysem a pilastry s ornamentem
    const l = w.id === 'court' ? 18.6 : L; frieze(m, g, -l, 0, Y.arcade + 0.2, Y.string - 0.2, 0.05); block(m, g, -l, 0, Y.arcade, Y.arcade + 0.2, 0, 0.09, CORNICE); m.trim(g, [[0, Y.string - 0.2], [-l, Y.string - 0.2]], [[0, 0], [0.03, 0.12], [0.12, 0.26], [0.2, 0.32], [0.24, 0]], CORNICE);
    const small = w.arches.filter((a) => a.w < 4); small.slice(1).forEach((a, i) => { const s = (a.s + small[i].s) / 2; block(m, g, -s - 0.32, -s + 0.32, 0.4, Y.arcade, 0, 0.1, LIGHT); block(m, g, -s - 0.42, -s + 0.42, -0.2, 0.55, 0, 0.16, PLINTH); m.trim(g, slab(0.46, 1.5, Y.arcade - 0.25).map(([x, y]): P2 => [x - s, y]), [[0, 0.1], [0, 0.13], [0.04, 0.13], [0.05, 0.1]], CORNICE, true); m.fine(() => vines(m, flatMap(tr(g, -s, 0, 0.1)), -0.2, 0.2, 1.6, Y.arcade - 0.35, FIELD)); });
  } else if (!w.batter) { let a = 0; for (const c of w.id === 'front' ? [DOOR.s - 1.25, L] : [L]) { block(m, g, -c, -a, low, Y.plinth - 0.25, 0, 0.12, PLINTH); m.trim(g, [[-a, Y.plinth - 0.25], [-c, Y.plinth - 0.25]], [[0, 0.12], [0.06, 0.16], [0.14, 0.1], [0.18, 0]], PLINTH); a = DOOR.s + 1.25; } }
  if (w.batter) batter(m, g, w, L);
}

/** šikmá pata: oblá římsa, světlé kvádry v tmavých linkách a okénka v bosovaném rámu */
function batter(m: Mason, g: M4, w: Wall, L: number): void {
  const b = 1.35, y0 = -11.5, H = Y.batter - y0, c = w.id === 'south' ? [1, 1] : [0, 1], z = (y: number) => (Y.batter - y) / H * b, P = (x: number, y: number, e = 0) => V(x, y, z(y) + e).applyMatrix4(g);
  m.quad(V(-L - c[1] * b, y0, b).applyMatrix4(g), V(c[0] * b, y0, b).applyMatrix4(g), P(0, Y.batter), P(-L, Y.batter), LIGHT);
  m.trim(g, [[0.1, Y.batter - 0.12], [-L - 0.1, Y.batter - 0.12]], [[0, 0], [0.02, 0.16], [0.1, 0.24], [0.2, 0.16], [0.26, 0]], LEAD);
  const clear = w.id === 'south' ? CELLAR.map(([s, y]) => [s - 1.5, s + 1.5, y - 0.4, y + 1.75]) : [];
  m.fine(() => { for (const [s, e, y] of blocks(L, -10.4, Y.batter - 0.2, clear)) { const map: Map2 = (x, yy) => P(x, yy, EPS), a = -e + 0.05, d = -s - 0.05, lo = y + 0.05, hi = y + 0.6; for (const k of [0, 0.09]) for (const [p, q, r, v] of [[a, d, lo, lo + 0.03], [a, d, hi - 0.03, hi], [a, a + 0.03, lo, hi], [d - 0.03, d, lo, hi]] as const) { const sx = k * ((p + q) / 2 < (a + d) / 2 - 0.1 ? 1 : (p + q) / 2 > (a + d) / 2 + 0.1 ? -1 : 0), sy = k * ((r + v) / 2 < (lo + hi) / 2 - 0.1 ? 1 : (r + v) / 2 > (lo + hi) / 2 + 0.1 ? -1 : 0), ix = q - p > 0.1 ? k : 0, iy = v - r > 0.1 ? k : 0; m.quad(map(p + sx + ix, r + sy + iy), map(q + sx - ix, r + sy + iy), map(q + sx - ix, v + sy - iy), map(p + sx + ix, v + sy - iy), LINE); } } });
  if (w.id === 'south') for (const [s, y] of CELLAR) {
    const f = tr(g, -s, y, z(y + 0.6) + 0.26), face = slab(2.75, -0.32, 1.62), o = [-0.56, 0.56].map((x) => slab(0.72, 0, 1.25).map(([a, h]): P2 => [a + x, h])); m.wall(f, face, o, STONE, 0); m.reveal(f, face, -0.5, 0, STONE);
    for (const h of o) { m.reveal(f, h, 0, -0.14, STONE); m.panel(f, h, -0.13, SHADE); }
    m.fine(() => { for (const e of [-1, 1]) for (let i = 0; i < 4; i++) block(m, f, e * 1.15 - 0.2, e * 1.15 + 0.2, -0.28 + i * 0.48, 0.12 + i * 0.48, 0, 0.09, STONE); for (const x of [-0.56, 0.56]) { for (let i = 1; i < 4; i++) { const a = x - 0.36 + i * 0.18; m.rod(V(a, 0, -0.05).applyMatrix4(f), V(a, 1.25, -0.05).applyMatrix4(f), 0.018, IRON, 4); } for (let i = 1; i < 4; i++) m.rod(V(x - 0.36, i * 0.31, -0.1).applyMatrix4(f), V(x + 0.36, i * 0.31, -0.1).applyMatrix4(f), 0.016, IRON, 4); } });
  }
}

const VASE_SHAPE: P2[] = [[0.3, 0], [0.3, 0.1], [0.2, 0.16], [0.13, 0.3], [0.15, 0.36], [0.3, 0.52], [0.34, 0.6], [0.24, 0.66], [0.2, 0.74], [0.3, 0.8], [0.3, 0.86], [0.12, 0.92], [0.06, 1], [0, 1.02]];
const urn = (m: Mason, f: M4, x: number, y: number, z: number, h: number): void => { const p = V(x, y, z).applyMatrix4(f); m.box(p.x, p.z, 0.62 * h, 0.62 * h, y - 0.02, y + 0.14 * h, VASE); turned(m, p.x, p.z, y + 0.14 * h, VASE_SHAPE.map(([r, t]): P2 => [r * h, t * h * 0.86]), VASE, 12); };

function gable(m: Mason, g: Gable): void {
  const { f: F, m: w } = wallFrame(g.a, g.b), f = tr(w, -F.len / 2, 0), T = 0.9, half = gableHalf(g, 9), out: P2[] = [...half, ...[...half].reverse().map(([x, y]): P2 => [-x, y])], holes: P2[][] = g.windows.map((x) => shift(slab(0.75, 0, 0.75), x, g.y + 1.05));
  m.plate(f, out, holes, -T, 0, GABLE, true); m.reveal(f, out, -T, 0, GABLE);
  for (const o of holes) { m.trim(f, o, [[0, 0], [0, 0.09], [0.2, 0.09], [0.22, 0]], STONE, true); m.panel(f, o, -0.3, GLASS); }
  g.tiers.forEach((q, i) => {
    const y0 = i ? g.tiers[i - 1].y1 : g.y, h = q.half, d = q.y1 - q.y0, pil = gablePilasters(g, i), prof: Profile = [[0, 0], [0.06, 0.04], [0.08, d * 0.3], [0.2, d * 0.45], [0.24, d * 0.62], [0.38, d * 0.72], [0.42, d * 0.94], [0, d]];
    const c = [V(-h, 0, 0), V(h, 0, 0), V(h, 0, -T), V(-h, 0, -T)].map((p): XZ => { p.applyMatrix4(f); return [p.x, p.z]; }); m.course(c, prof, q.y0, CORNICE); m.course(c, [[0, 0], [0.04, 0.03], [0.1, 0.12], [0, 0.18]], q.y0 - 0.62, CORNICE);
    m.fine(() => { const n = Math.round(2 * h / 0.3); for (let j = 0; j < n; j++) { const x = -h + (j + 0.5) / n * 2 * h; block(m, f, x - 0.07, x + 0.07, q.y0 + d * 0.32, q.y0 + d * 0.5, 0.05, 0.22, CORNICE); } });
    frieze(m, f, -h + 0.05, h - 0.05, q.y0 - 0.42, q.y0 - 0.02);
    const xs = [...new Set(pil.flatMap((x) => [-x, x]))].sort((a, b) => a - b);
    for (const x of xs) { block(m, f, x - 0.26, x + 0.26, y0, q.y0 - 0.62, 0, 0.09, GABLE); block(m, f, x - 0.34, x + 0.34, y0, y0 + 0.2, 0, 0.15, CORNICE); block(m, f, x - 0.32, x + 0.32, q.y0 - 0.78, q.y0 - 0.62, 0, 0.14, CORNICE); block(m, f, x - 0.28, x + 0.28, q.y0 - 0.44, q.y0, 0, 0.07, GABLE); m.fine(() => vines(m, flatMap(tr(f, x, 0, 0.09)), -0.17, 0.17, y0 + 0.3, q.y0 - 0.85, FIELD)); }
    xs.slice(1).forEach((x, j) => { const a = xs[j] + 0.36, b = x - 0.36; if (b - a < 0.4 || g.windows.some((v) => i === 0 && v + 0.6 > a && v - 0.6 < b)) return; m.panel(f, [[a, y0 + 0.28], [b, y0 + 0.28], [b, q.y0 - 0.74], [a, q.y0 - 0.74]], EPS, FIELD); m.trim(f, slab(b - a, y0 + 0.28, q.y0 - 0.74).map(([u, v]): P2 => [u + (a + b) / 2, v]), LISTEL, CORNICE, true); m.fine(() => vines(m, flatMap(f, 2 * EPS), a + 0.08, b - 0.08, y0 + 0.36, q.y0 - 0.82, VINE)); });
    if (i < 2) { const n = g.tiers[i + 1].half, a = (n + h - 0.85) / 2; m.fine(() => { for (const e of [-1, 1]) { tendril(m, flatMap(f, EPS), e * (n + 0.42), q.y1 + 0.62, 0.34, e, FIELD); tendril(m, flatMap(f, EPS), e * a, q.y1 + 0.38, 0.24, -e, FIELD); volute(m, tr(f, e * (h - 1.05), q.y1 + 0.34, 0), 0.26, 0.08, CORNICE, 1.3, e); } }); }
    for (const e of [-1, 1]) urn(m, f, e * (h - 0.3), q.y1, -T / 2, g.vase);
  });
  // plechové krytí volut a nástavec
  for (let i = 1; i + 1 < out.length; i++) { const [a, b] = [out[i], out[i + 1]]; if (Math.abs(a[0] - b[0]) < 0.02 || Math.abs(a[1] - b[1]) < 1e-4) continue; const P = ([x, y]: P2, z: number) => V(x, y + 0.04, z).applyMatrix4(f); m.quad(P(a, 0.09), P(a, -T - 0.09), P(b, -T - 0.09), P(b, 0.09), LEAD); if (a[1] !== b[1]) m.quad(P(b, 0.09), P(a, 0.09), P([a[0], a[1] - 0.1], 0.09), P([b[0], b[1] - 0.1], 0.09), CORNICE); }
  const y = g.tiers[2].y1;
  if (g.box) { const c = [V(-0.75, 0, 0), V(0.75, 0, 0), V(0.75, 0, -T), V(-0.75, 0, -T)].map((p): XZ => { p.applyMatrix4(f); return [p.x, p.z]; }); m.course(c, [[0, 0], [0.12, 0.05], [0.2, 0.2], [0.42, 0.3], [0.46, 0.5], [0, 0.56]], g.top - 0.62, CORNICE); frieze(m, f, -0.6, 0.6, y + 0.45, g.top - 0.75); }
  else { m.fine(() => tendril(m, flatMap(f), 0, y + 0.45, 0.3, 1, FIELD)); if (g.vase < 1) urn(m, f, 0, g.top, -T / 2, 0.8); }
}

function dormer(m: Mason, [x, z, y, yaw]: (typeof DORMERS)[number]): void {
  const f = at(x, y, z, yaw), w = 0.62, hole = Array.from({ length: 14 }, (_, i): P2 => { const a = i / 14 * Math.PI * 2; return [Math.cos(a) * 0.33, 0.3 + Math.sin(a) * 0.4]; });
  m.wall(f, slab(2 * w, -0.65, 1.05), [hole], LEAD); m.reveal(f, hole, 0, -0.2, LEAD); m.panel(f, hole, -0.18, GLASS); m.trim(f, hole, [[0, 0], [0, 0.07], [0.09, 0.07], [0.12, 0]], LEAD, true);
  block(m, f, -w, w, -0.65, 1.05, -2.6, -0.001, LEAD); block(m, f, -w - 0.2, w + 0.2, 1.05, 1.16, -2.6, 0.2, LEAD);
  const P = (a: number, b: number, c: number) => V(a, b, c).applyMatrix4(f), t = P(0, 1.85, -0.6), r = P(0, 1.85, -2.6), e = w + 0.24; m.tri(P(-e, 1.14, 0.24), P(e, 1.14, 0.24), t, SLATE); m.quad(P(e, 1.14, 0.24), P(e, 1.14, -2.6), r, t, SLATE); m.quad(P(-e, 1.14, -2.6), P(-e, 1.14, 0.24), t, r, SLATE); m.rod(t, P(0, 2.45, -0.6), 0.035, LEAD, 5, 0.01); m.ball(t.x, t.y + 0.28, t.z, 0.09, LEAD, 8);
}

function roofs(m: Mason): void {
  const v = ([x, y, z]: P3) => V(x, y, z), plane = (q: P3[], s: Stone = SLATE) => { m.tri(v(q[0]), v(q[1]), v(q[2]), s); if (q.length === 4) m.tri(v(q[0]), v(q[2]), v(q[3]), s); };
  for (const q of ROOF) plane(q);
  for (const [a, b] of [[[-13.3, 25.8, 8.5], [32.2, 25.8, 8.7]], [[8.3, 25.8, 8.5], [10.35, 25.8, -26.9]], [[-27.7, 17.1, -26.8], [-27.7, 17.1, -20.2]], [[-27.7, 14.1, -20.2], [-27.7, 14.1, -3.5]]] as [P3, P3][]) m.rod(v(a), v(b), 0.1, LEAD, 6);
  m.fine(() => { // sněhové zachytávače nad okapem a střešní okna
    for (const [a, b, n] of [[[34, 18.2, 17.6], [-15, 18.2, 17.4], 80], [[0.8, 18.2, -1.6], [0.8, 18.2, -28.4], 44]] as [P3, P3, number][]) for (let i = 0; i <= n; i++) { const p = v(a).lerp(v(b), i / n); m.box(p.x, p.z, 0.1, 0.1, p.y - 0.12, p.y + 0.12, LEAD); }
  });
  for (const [x, z, y, w, d] of CHIMNEYS) {
    const c: XZ[] = [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]]; m.box(x, z, w, d, y - 5, y - 0.45, GABLE); m.course(c, [[0, 0], [0.05, 0.04], [0.1, 0.18], [0.24, 0.3], [0.28, 0.5], [0, 0.52]], y - 0.52, CORNICE); m.course(c, [[0, 0], [0.05, 0.02], [0.05, 0.12], [0, 0.14]], y - 1.5, CORNICE); m.box(x, z, w * 0.7, d * 0.7, y - 0.02, y + 0.03, SHADE);
    m.fine(() => c.forEach((a, i) => { const { f, m: g } = wallFrame(a, c[(i + 1) % 4]); vines(m, flatMap(g), -f.len + 0.1, -0.1, y - 1.35, y - 0.6, FIELD); }));
  }
}

/** průběžná atika s pilastry a krátkými cimbuřími nad východním nádvořím */
function attic(m: Mason): void {
  const { f, m: g } = wallFrame(ATTIC.a, ATTIC.b), L = f.len, { y0, y1, merlons: n } = ATTIC; block(m, g, -L, 0, y0, y1, -0.8, 0, GABLE); m.quad(V(-L, y0, -0.8).applyMatrix4(g), V(-L, y1, -0.8).applyMatrix4(g), V(0, y1, -0.8).applyMatrix4(g), V(0, y0, -0.8).applyMatrix4(g), GABLE);
  m.trim(g, [[0, y1 - 0.3], [-L, y1 - 0.3]], [[0, 0], [0.05, 0.05], [0.12, 0.16], [0.26, 0.24], [0.36, 0.28], [0.4, 0]], CORNICE);
  for (let i = 0; i <= n; i++) block(m, g, -Math.min(L, i / n * L + 0.22), -Math.max(0, i / n * L - 0.22), y0, y1 - 0.3, 0, 0.09, GABLE);
  for (let i = 0; i < n; i++) { const c = -(i + 0.5) / n * L, w = L / n / 2 - 0.35; m.panel(g, [[c - w, y0 + 0.5], [c + w, y0 + 0.5], [c + w, y1 - 0.42], [c - w, y1 - 0.42]], EPS, FIELD); m.fine(() => vines(m, flatMap(g, 2 * EPS), c - w + 0.05, c + w - 0.05, y0 + 0.55, y1 - 0.45, VINE)); block(m, g, c - 0.6, c + 0.6, y1 + 0.1, y1 + 0.55, -0.75, 0.05, GABLE); block(m, g, c - 0.7, c + 0.7, y1 + 0.55, y1 + 0.68, -0.85, 0.15, CORNICE); }
}

function stable(m: Mason): void {
  const s = STABLE, l = LINK, low = -m.under, [e0, e1] = s.eaves, r0 = s.ridge[0], v = (x: number, y: number, z: number) => V(x, y, z);
  const wall = (a: XZ, b: XZ, y1: number, wins: [number, number, number, number, boolean?][], bands: [number, number][], extra: P2[][] = [], clear: number[][] = []): M4 => {
    const { f, m: g } = wallFrame(a, b), holes = [...extra]; for (const [c, y, h, w, bars] of wins) holes.push(...window_(m, g, c, y, w, h, false, false, bars)); m.wall(g, [[-f.len, low], [0, low], [0, y1], [-f.len, y1]], holes, LIGHT);
    for (const [p, q] of bands) envelopes(m, g, f.len, p, q, [...wins.map(([c, y, h, w]) => [c - w / 2 - 0.24, c + w / 2 + 0.24, y - 0.22, y + h + 0.22]), ...clear]); return g;
  };
  const door = (g: M4, c: number, y: number, w: number, h: number): P2[] => { const f = tr(g, -c, y), o = slab(w, 0, h); m.reveal(f, o, 0, -0.25, STONE); m.panel(f, o, -0.23, DOORS); m.trim(f, jambs(o), [[0, 0], [0, 0.07], [0.2, 0.07], [0.22, 0]], STONE); return shift(o, -c, y); };
  // průčelí do náměstí
  const nf = wallFrame([s.x0, s.z0], [s.x1, s.z0]).m, N = wall([s.x0, s.z0], [s.x1, s.z0], 10.4, [[2.6, 6.9, 2.1, 1.15], [5.5, 6.9, 2.1, 1.1], [8.6, 6.9, 2.1, 1.1], [2.6, 1.9, 1.6, 1.4, true]], [[1.6, 4.9], [5.1, 9.35]], [door(nf, 7.2, 1.1, 1.4, 2.4)], [[6.2, 8.2, 0, 3.8]]);
  frieze(m, N, -11, 0, 9.4, 10.15); m.trim(N, [[0, 10.15], [-11, 10.15]], [[0, 0], [0.04, 0.06], [0.14, 0.2], [0.24, 0.34], [0.32, 0.36], [0.36, 0]], CORNICE); m.trim(N, [[0, 4.95], [-11, 4.95]], LISTEL, CORNICE); block(m, N, -6.3, 0, low, 1.4, 0, 0.1, PLINTH); block(m, N, -11, -8.1, low, 1.4, 0, 0.1, PLINTH);
  // do nádvoří, na západ a k terase
  const yard: [number, number, number, number][] = [3, 6.5, 10, 13.5, 17, 20.5, 24].map((a) => [a, 7, 1.5, 0.95]), ground: [number, number, number, number, boolean][] = [5, 12, 18.5].map((a) => [a, 2.6, 1.2, 1, true]), eg = wallFrame([s.x1, s.z0], [s.x1, l.z0]).m;
  const E = wall([s.x1, s.z0], [s.x1, l.z0], e1 + 0.33, [...yard, ...ground], [[1.5, 5.15], [6.05, e1 - 0.1]], [door(eg, 23.6, 0.9, 1.1, 2.4), door(eg, 25.6, 0.9, 1.1, 2.4)], [[22.7, 26.5, 0, 3.7]]), EL = l.z0 - s.z0;
  { const { m: g } = wallFrame([s.x1, s.z0], [s.x1, s.step]); m.wall(g, slab(7.2, e1 + 0.33, e0 + 0.33).map(([x, y]): P2 => [x - 3.6, y]), [], LIGHT); }
  const W = wallFrame([s.x0, s.z1], [s.x0, s.z0]); m.wall(W.m, [[-W.f.len, low], [0, low], [0, 9.4], [-23.4, 9.4], [-23.4, e0], [-W.f.len, e0]], [], LIGHT);
  const C = wall([s.x1, l.z0], [l.x1, l.z0], l.eaves + 0.22, [], [[6.05, l.eaves - 0.1]]), T = wall([l.x1, l.z1], [s.x0, l.z1], l.eaves + 0.22, [2, 5.5, 9, 12.5, 16].map((a) => [a, 7, 1.3, 1.1]), [[2.4, l.eaves - 0.1]]); void T;
  for (const [g, L] of [[E, EL], [C, 9]] as const) { frieze(m, g, -L, 0, Y.arcade + 0.1, Y.string - 0.25, 0.03); m.trim(g, [[0, Y.string - 0.25], [-L, Y.string - 0.25]], [[0, 0], [0.03, 0.1], [0.12, 0.2], [0.2, 0.26], [0.24, 0]], CORNICE); }
  block(m, E, -22.6, 0, low, 1.35, 0, 0.1, PLINTH); m.trim(E, [[0, e1 - 0.12], [-EL, e1 - 0.12]], [[0, 0], [0.1, 0.1], [0.2, 0.3], [0, 0.3]], LEAD); m.trim(C, [[0, l.eaves - 0.12], [-9, l.eaves - 0.12]], [[0, 0], [0.1, 0.1], [0.3, 0.26], [0, 0.3]], LEAD);
  // kašna v edikule, slepé oblouky po stranách
  for (const c of [1.6, 7.4]) { const f = tr(C, -c, 0.5), o = roundArch(2.2, 2.7, 12); m.panel(f, o, EPS, { ...LIGHT, color: '#d3c3a4' }); m.trim(f, jambs(o).slice(1, -2), [[0, 0], [0, 0.07], [0.12, 0.09], [0.22, 0.12], [0.26, 0]], CORNICE); m.fine(() => vines(m, flatMap(f, 2 * EPS), -0.7, 0.7, 2.75, 3.4, FIELD)); }
  door(C, 7.4, 0.55, 1, 2.1); { const f = tr(C, -4.5, 0.55); block(m, f, -1.3, 1.3, 0, 3.6, 0, 0.12, STONE); for (const e of [-1, 1]) { block(m, f, e * 1.15 - 0.22, e * 1.15 + 0.22, 0, 3.5, 0.12, 0.3, STONE); block(m, f, e * 1.15 - 0.3, e * 1.15 + 0.3, 3.3, 3.6, 0.12, 0.38, STONE); } block(m, f, -1.6, 1.6, 3.6, 3.85, 0, 0.45, STONE); m.panel(f, [[-1.6, 3.85], [1.6, 3.85], [0, 4.55]], 0.2, STONE); m.trim(f, [[1.75, 3.85], [0, 4.62], [-1.75, 3.85]], [[0, 0.1], [0.02, 0.48], [0.12, 0.5], [0.16, 0]], STONE); block(m, f, -1.1, 1.1, 0, 0.75, 0.12, 1, STONE); block(m, f, -0.92, 0.92, 0.75, 0.752, 0.25, 0.86, { color: '#4d5a58', kind: KIND.paint, rough: 0.2 }); m.trim(tr(f, 0, 0, 0.12), [...jambs(roundArch(1.4, 2.1, 10)).slice(1, -2)], LISTEL, STONE); }
  // střechy
  for (const q of STABLE_ROOF) { const [a, b, c, d] = q.map(([x, y, z]) => v(x, y, z)); m.tri(a, b, c, SLATE); if (d) m.tri(a, c, d, SLATE); }
  m.tri(v(s.x0, e0, s.step), v(s.x1, e0, s.step), v(s.rx, r0, s.step), GABLE); m.quad(v(s.x0, e1 - 0.2, s.step), v(s.x1, e1 - 0.2, s.step), v(s.x1, e0 + 0.33, s.step), v(s.x0, e0, s.step), GABLE);
  m.wall(wallFrame([s.x0, l.z1], [s.x0, -1]).m, [[-6.8, low], [0, low], [0, l.eaves + 0.2], [-l.z1 + l.rz, l.ridge], [-5.6, l.eaves]], [], LIGHT, 0.02);
  m.quad(v(l.x1, l.eaves, l.z0 - 0.3), v(s.x1, l.eaves, l.z0 - 0.3), v(s.rx, l.ridge, l.rz), v(l.x1, l.ridge, l.rz), SLATE); m.quad(v(s.x0, l.eaves, l.z1 + 0.3), v(l.x1, l.eaves, l.z1 + 0.3), v(l.x1, l.ridge, l.rz), v(s.x0, l.ridge, l.rz), SLATE);
}

/** vstupní zeď s kovanou bránou; ornament polí a lunety mají i rub do nádvoří */
function entry(m: Mason): void {
  const G = GATE, { f, m: g } = wallFrame(G.a, G.b), L = f.len, low = -m.under, b = wallFrame([G.b[0], G.b[1] + G.t], [G.a[0], G.a[1] + G.t]).m, hs = G.h - G.w / 2, arc = (c: number): P2[] => [[-G.w / 2, low + 0.01], [G.w / 2, low + 0.01], ...roundArch(G.w, hs, 14).slice(2)].map(([x, y]): P2 => [x + c, y]);
  for (const [w, s, front] of [[g, G.s, true], [b, L - G.s, false]] as const) {
    const wins = front ? [14.7, 21.6] : [], hole = arc(-s), c = tr(w, -s, 0), top = G.band + 0.35, e0 = G.w / 2 + 0.9;
    m.wall(w, [[-L, low], [0, low], [0, G.top], [-L, G.top]], [hole, ...wins.flatMap((a) => window_(m, w, a, 1.8, 0.75, 0.95, false, false, true))], LIGHT);
    envelopes(m, w, L, 1.2, G.band - 0.05, [[s - e0 - 0.05, s + e0 + 0.05, 0, 9], ...wins.map((a) => [a - 0.65, a + 0.65, 1.5, 3])]);
    // kamenný portál
    const face: P2[] = [[-e0, low], [e0, low], [e0, top], [-e0, top]]; m.wall(c, face, [arc(0)], STONE, 0.14); m.reveal(c, face, 0, 0.14, STONE); m.trim(tr(c, 0, 0, 0.14), jambs(roundArch(G.w, hs, 14)).slice(1, -2), [[0, 0], [0, 0.05], [0.24, 0.07], [0.3, 0]], STONE);
    for (const e of [-1, 1]) block(m, c, e * (G.w / 2 + 0.18) - 0.24, e * (G.w / 2 + 0.18) + 0.24, hs - 0.1, hs + 0.1, 0.1, 0.24, STONE); m.trim(c, [[e0 + 0.12, top], [-e0 - 0.12, top]], HOOD, STONE); block(m, c, -0.24, 0.24, G.h - 0.1, top, 0.14, 0.34, STONE);
    block(m, w, -L, -s - e0, low, 0.95, 0, 0.1, PLINTH); block(m, w, -s + e0, 0, low, 0.95, 0, 0.1, PLINTH);
    for (const [p, q] of [[-L, -s - e0], [-s + e0, 0]]) m.trim(w, [[q, G.band - 0.02], [p, G.band - 0.02]], [[0, 0], [0.03, 0.1], [0.12, 0.14], [0.16, 0]], CORNICE);
    G.bounds.forEach((a, i) => {
      const n = G.bounds[i + 1], sx = (t: number) => (front ? -t : t - L), x = Math.max(-L + 0.24, Math.min(-0.24, sx(a)));
      block(m, w, x - 0.2, x + 0.2, G.band + 0.12, G.top - 0.3, 0, 0.1, LIGHT); block(m, w, x - 0.27, x + 0.27, G.top - 0.46, G.top - 0.3, 0, 0.16, CORNICE); if (n === undefined) return;
      const c0 = Math.min(sx(a), sx(n)) + 0.32, c1 = Math.max(sx(a), sx(n)) - 0.32; m.panel(w, [[c0, G.band + 0.25], [c1, G.band + 0.25], [c1, G.top - 0.4], [c0, G.top - 0.4]], EPS, FIELD); m.trim(w, slab(c1 - c0, G.band + 0.25, G.top - 0.4).map(([u, y]): P2 => [u + (c0 + c1) / 2, y]), LISTEL, CORNICE, true); m.fine(() => vines(m, flatMap(w, 2 * EPS), c0 + 0.1, c1 - 0.1, G.band + 0.32, G.top - 0.47, VINE));
    });
    m.trim(w, [[0, G.top - 0.28], [-L, G.top - 0.28]], [[0, 0], [0.04, 0.06], [0.12, 0.18], [0.24, 0.3], [0.32, 0.33], [0.4, 0]], CORNICE);
  }
  m.reveal(g, arc(-G.s), 0.14, -G.t - 0.14, STONE);
  const P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(g); m.quad(P(-L, G.top + 0.1, 0.32), P(0, G.top + 0.1, 0.32), P(0, G.top + 0.28, -G.t / 2), P(-L, G.top + 0.28, -G.t / 2), TILES); m.quad(P(0, G.top + 0.1, -G.t - 0.32), P(-L, G.top + 0.1, -G.t - 0.32), P(-L, G.top + 0.28, -G.t / 2), P(0, G.top + 0.28, -G.t / 2), TILES);
  G.bounds.forEach((a, i) => {
    const n = G.bounds[i + 1], big = i === 5 || i === 6; urn(m, g, -Math.max(0.4, Math.min(L - 0.4, a)), G.top + 0.2, -G.t / 2, big ? 1.6 : 0.85); if (n === undefined) return;
    const w = (n - a) * 0.4, h = G.crest - G.top + (i === 5 ? 0.7 : 0) - 0.15, c = tr(g, -(a + n) / 2, G.top + 0.15), o: P2[] = []; for (let j = 0; j <= 14; j++) { const t = 1 - j / 7, u = Math.abs(t); o.push([w * t, h * (u > 0.55 ? 0.35 * ((1 - u) / 0.45) ** 1.6 : 0.35 + 0.65 * Math.sqrt(1 - (u / 0.55) ** 2))]); }
    m.plate(c, o, [], -G.t / 2 - 0.18, -G.t / 2 + 0.18, GABLE, true); m.trim(tr(c, 0, 0, -G.t / 2), o, [[-0.02, 0.18], [0, 0.26], [0.08, 0.28], [0.09, -0.28], [0, -0.26], [-0.02, -0.18]], CORNICE); m.fine(() => { tendril(m, flatMap(c, -G.t / 2 + 0.2), 0, h * 0.5, Math.min(0.32, h * 0.32), 1, FIELD); for (const e of [-1, 1]) tendril(m, flatMap(c, -G.t / 2 + 0.2), e * w * 0.5, h * 0.24, 0.15, e, FIELD); });
  });
  // otevřená křídla mříže a kované pole v oblouku
  m.fine(() => { const c = tr(g, -G.s, 0.2, -0.45), r = G.w / 2, rod = (a: P2, d: P2, t = 0.022) => m.rod(V(a[0], a[1], 0).applyMatrix4(c), V(d[0], d[1], 0).applyMatrix4(c), t, IRON, 4), y = hs - 0.2; rod([-r, y], [r, y], 0.035); for (let i = 1; i < 8; i++) { const a = Math.PI * i / 8; rod([0, y], [Math.cos(a) * r, y + Math.sin(a) * r]); tendril(m, (u, q) => V(u, q, 0.02).applyMatrix4(c), Math.cos(a) * r * 0.66, y + Math.sin(a) * r * 0.66, 0.17, i % 2 ? 1 : -1, IRON); }
    for (const e of [-1, 1]) { const q = tr(c, e * r, 0).multiply(new THREE.Matrix4().makeRotationY(e * 1.35)), R = (x0: number, y0: number, x1: number, y1: number, t = 0.02) => m.rod(V(x0, y0, 0).applyMatrix4(q), V(x1, y1, 0).applyMatrix4(q), t, IRON, 4); for (let i = 0; i <= 7; i++) R(-e * i * r / 7, 0.05, -e * i * r / 7, y - 0.05); for (const h of [0.15, 1.1, y - 0.1]) R(0, h, -e * r, h, 0.03); } });
}

function outworks(m: Mason): void {
  const t = TERRACE, low = -m.under - 7.5, { f, m: g } = wallFrame([t.x1, t.z1], [t.x0, t.z1]), L = f.len, holes: P2[][] = [], v = (x: number, y: number, z: number) => V(x, y, z);
  for (let i = 0; i < t.bays; i++) { const c = tr(g, -(i + 0.5) / t.bays * L, -6), o = roundArch(2.1, 4.5, 12); holes.push(shift(o, -(i + 0.5) / t.bays * L, -6)); m.reveal(c, o, 0, -0.35, OCHRE); m.panel(c, o, -0.34, OCHRE); m.trim(c, jambs(o).slice(1, -2), LISTEL, OCHRE); }
  m.wall(g, [[-L, low], [0, low], [0, t.parapet], [-L, t.parapet]], holes, OCHRE); m.trim(g, [[0, 0.5], [-L, 0.5]], [[0, 0], [0.04, 0.1], [0.14, 0.2], [0.22, 0]], OCHRE); m.trim(g, [[0, t.parapet - 0.1], [-L, t.parapet - 0.1]], [[0, 0], [0.04, 0.1], [0.12, 0.12], [0.14, 0]], STONE);
  const w = wallFrame([t.x0, t.z1], [t.x0, t.z0]); m.wall(w.m, [[-w.f.len, low], [0, low], [0, t.parapet], [-w.f.len, t.parapet]], [], OCHRE); block(m, g, -L, 0, t.y, t.parapet, -0.5, -0.001, OCHRE); m.quad(v(t.x0, t.y, t.z1 - 0.5), v(t.x1, t.y, t.z1 - 0.5), v(t.x1, t.y, t.z0), v(t.x0, t.y, t.z0), PAVING); { const z = t.z1 - 0.5; m.quad(v(t.x1, t.y, z), v(t.x0, t.y, z), v(t.x0, t.parapet, z), v(t.x1, t.parapet, z), OCHRE); }
  // vstupní budova: okrová zeď s pilastry, vpadlými poli a taškovou korunou
  const { p, top, wall, bays } = LODGE, n = wallFrame(p[0], p[1]), N = n.f.len; p.forEach((a, i) => { if (i === 4) return; const e = wallFrame(a, p[(i + 1) % p.length]); m.wall(e.m, [[-e.f.len, -m.under - 4], [0, -m.under - 4], [0, i ? top : wall], [-e.f.len, i ? top : wall]], [], OCHRE); });
  m.mesh(new THREE.ShapeGeometry(new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2).translate(0, top, 0), null, PAVING);
  for (let i = 0; i <= bays; i++) { const c = tr(n.m, -Math.min(N - 0.42, Math.max(0.42, i / bays * N)), 0); block(m, c, -0.33, 0.33, 0.55, wall - 0.75, 0, 0.12, OCHRE); block(m, c, -0.42, 0.42, wall - 0.9, wall - 0.72, 0, 0.2, OCHRE); if (i < bays) m.trim(tr(n.m, -(i + 0.5) / bays * N, 0), slab(N / bays - 1.2, 0.95, wall - 1.1), [[0, 0], [0, 0.05], [0.12, 0.05], [0.14, 0]], OCHRE, true); }
  block(m, n.m, -N, 0, -m.under, 0.55, 0, 0.16, OCHRE); m.trim(n.m, [[0, wall - 0.5], [-N, wall - 0.5]], [[0, 0], [0.04, 0.08], [0.18, 0.12], [0.3, 0.26], [0.42, 0.32], [0.5, 0]], OCHRE);
  const P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(n.m); m.quad(P(-N, wall, 0.4), P(0, wall, 0.4), P(0, wall + 0.42, -0.3), P(-N, wall + 0.42, -0.3), TILES); m.quad(P(0, wall, -0.95), P(-N, wall, -0.95), P(-N, wall + 0.42, -0.3), P(0, wall + 0.42, -0.3), TILES); m.quad(P(0, top, -0.8), P(-N, top, -0.8), P(-N, wall, -0.8), P(0, wall, -0.8), OCHRE); m.rod(P(-N, wall + 0.42, -0.3), P(0, wall + 0.42, -0.3), 0.1, TILES, 6);
}

export function schwarzenberg(m: Mason): void {
  centerMason(m, CENTER);
  for (const w of WALLS) side(m, w);
  roofs(m); attic(m); for (const g of GABLES) gable(m, g); for (const d of DORMERS) dormer(m, d);
  stable(m); entry(m); outworks(m);
  const g = new THREE.ShapeGeometry(new THREE.Shape(COURT.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2), p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) p.setY(i, courtFloor(p.getX(i))); m.mesh(g, null, PAVING);
}
