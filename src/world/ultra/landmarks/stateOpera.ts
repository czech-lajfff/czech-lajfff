// Státní opera v Ultra: bosované přízemí, korintský portik s kanelovanými sloupy, terasa s kuželkami a litinovými lampami,
// štít s reliéfem, génius a dvojspřeží lvů na atice. Rozměry sdílí s běžným modelem stateOperaPlan.ts. Reliéf a sousoší
// jsou složené z obecných postav sady `divadlo`; nápis na vlysu ani plakáty model nenese.
import * as THREE from 'three';
import { BACK, BLOCK, C, CHARIOTS, COLUMN, COLUMNS, FACES, FLY, FRONT, GABLE, GABLES, GENIUS, HALF, HALL_GABLE, LAMPS, PEDIMENT, PITCH, PORCH, REAR, ROOFS, STAGE_ROOF, STEPS, VENT, Y, up, type Face, type P3, type Win, type XZ } from '../../stateOperaPlan';
import { CLEAR as GLASS, GOLD, IRON, slab } from './gothic';
import { KIND, LAYER, at, ellipse, jambs, rect, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { BALUSTER, leaf, turned, volute } from './ornament';
import { V, block, bud, palace, scaled, tr } from './palace';
import { place, type Statues } from './statues';

const WALL: Stone = { color: '#cbc1b0', layer: LAYER.stucco, rough: 0.93, soot: 0.1 }, TRIM: Stone = { color: '#d4cbb9', layer: LAYER.stucco, rough: 0.92, soot: 0.16 }, RUSTIC: Stone = { color: '#b7ad9b', layer: LAYER.stucco, rough: 0.96, soot: 0.2 }, SHAFT: Stone = { color: '#a99b89', rough: 0.88, soot: 0.3 };
const RELIEF: Stone = { color: '#ece8dd', rough: 0.85, soot: 0.25 }, BRONZE: Stone = { color: '#45423c', rough: 0.55, metal: 0.45, soot: 0.3 }, ROOF: Stone = { color: '#a8aca1', rough: 0.55, metal: 0.25 }, RUST: Stone = { color: '#a5705c', rough: 0.7, metal: 0.1 }, WOOD: Stone = { color: '#4b2a24', layer: LAYER.wood, rough: 0.55 }, STEP: Stone = { color: '#b3ac9f', kind: KIND.granite, rough: 0.85 };
/** patina soklu od stříkající vody a prachu: řádky kvádrování zdola, výš už čistá omítka */
const SOILED: Stone[] = [['#8f877a', 0.42], ['#9c9384', 0.36], ['#a79d8d', 0.3], ['#afa595', 0.25]].map(([color, soot]) => ({ ...RUSTIC, color, soot }) as Stone);
const LOUVRE: Stone = { color: '#8f887b', rough: 0.6, metal: 0.2 }, BOX: Stone = { color: '#dacdae', kind: KIND.paint, rough: 0.8 }, SEAM: Stone = { color: '#b5a57f', kind: KIND.paint, rough: 0.85 }, SHADE: Stone = { color: '#26221e', kind: KIND.paint }, LIGHT: Stone = { color: '#e6dfc8', kind: KIND.paint, rough: 0.4 };
type M4 = THREE.Matrix4;
const P = palace({ rustic: RUSTIC, trim: TRIM }), frame = (f: Face): M4 => at(f.at[0], 0, f.at[1], f.yaw), turn = (f: M4, a: number): M4 => f.clone().multiply(new THREE.Matrix4().makeRotationZ(a));
/** římsa podél lomené čáry zleva doprava při pohledu zvenku */
const run = (m: Mason, line: XZ[], profile: Profile, y: number, s: Stone): void => m.course([...line].reverse(), profile, y, s, false);

/** hrubý tvar sochy pro pohled z dálky (sada `divadlo` nemá zjednodušené varianty) */
function rough(m: Mason, st: Statues, id: string, f: M4, s: Stone): void {
  const { min: a, max: b } = st.get(id)!, g = new THREE.CylinderGeometry(0.16, 0.5, 1, 6).scale((b.x - a.x) * 0.8, b.y - a.y, (b.z - a.z) * 0.8).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); m.mesh(g, f, s);
}
/** obrys otvoru v rámci s počátkem v prahu */
const opening = (w: Win): P2[] => (w.top === 'arch' ? roundArch(w.w, w.h - w.w / 2, 14) : w.top === 'oval' ? ellipse(0, w.h / 2, w.w / 2, w.h / 2, 22) : slab(w.w, 0, w.h));
const FRAME: Profile = [[0, 0], [0, 0.07], [0.1, 0.09], [0.15, 0.14], [0.2, 0.12], [0.22, 0]];

function sash(m: Mason, g: M4, w: Win): P2[] {
  const f = tr(g, w.x, w.y), o = opening(w), hs = w.top === 'arch' ? w.h - w.w / 2 : w.h, a = w.w / 2, deep = w.y < 5 ? 0.4 : 0.28;
  m.reveal(f, o, 0, -deep, TRIM); m.panel(f, o, -deep + 0.04, GLASS);
  const bar = (x0: number, x1: number, y0: number, y1: number, t = 0.06) => block(m, f, x0, x1, y0, y1, -deep + 0.04, -deep + 0.04 + t, WOOD);
  m.fine(() => {
    bar(-0.045, 0.045, 0, w.door ? hs : w.h - 0.03, 0.09); if (w.top !== 'oval') { bar(-a, -a + 0.08, 0, hs); bar(a - 0.08, a, 0, hs); bar(-a, a, 0, 0.1); bar(-a, a, (w.h > 1.8 ? hs * (w.top ? 1 : 0.66) : w.h) - 0.09, w.h > 1.8 ? hs * (w.top ? 1 : 0.66) + 0.05 : w.h, 0.1); }
    if (w.top === 'arch') m.trim(f, jambs(o), [[-0.09, -deep + 0.04], [-0.09, -deep + 0.1], [0, -deep + 0.1]], WOOD);
    if (w.door) { for (const e of [-1, 1]) { block(m, f, e * a / 2 - a / 2 + 0.06, e * a / 2 + a / 2 - 0.06, 0.1, 0.85, -deep + 0.04, -deep + 0.09, WOOD); m.trim(f, slab(a - 0.3, 0.22, 0.74).map(([x, y]): P2 => [x + e * a / 2, y]), [[0, -deep + 0.09], [0.03, -deep + 0.13], [0.07, -deep + 0.09]], WOOD, true); } bar(-a, a, hs * 0.62, hs * 0.62 + 0.1, 0.09); }
  });
  if (w.hood === 'rays') { // klenáky bosáže kolem oblouku
    const n = 9, r0 = a, r1 = a + 0.62; for (let i = 0; i < n; i++) { const t0 = Math.PI * (i + 0.04) / n, t1 = Math.PI * (i + 0.96) / n, k = i === (n - 1) / 2 ? 0.14 : 0, q: P2[] = [[r0 * Math.cos(t0), hs + r0 * Math.sin(t0)], [(r1 + k) * Math.cos(t0), hs + (r1 + k) * Math.sin(t0)], [(r1 + k) * Math.cos(t1), hs + (r1 + k) * Math.sin(t1)], [r0 * Math.cos(t1), hs + r0 * Math.sin(t1)]]; m.panel(f, q, 0.13 + k * 0.4, RUSTIC); m.reveal(f, q, 0, 0.13 + k * 0.4, RUSTIC); }
    if (!w.door) block(m, f, -a - 0.25, a + 0.25, -0.22, 0, 0, 0.18, TRIM);
  } else if (w.top === 'oval') {
    m.trim(f, o, [[0, 0], [0, 0.1], [0.08, 0.14], [0.16, 0.08], [0.2, 0]], TRIM, true);
    m.trim(f, slab(2, -0.35, 1.95), [[0, 0], [0, 0.05], [0.06, 0.08], [0.1, 0]], TRIM, true); block(m, f, -1.2, 1.2, 2.05, 2.25, 0, 0.26, TRIM); block(m, f, -0.95, 0.95, -0.62, -0.42, 0, 0.3, TRIM);
    m.fine(() => { // ouška rámu, konzolka pod poprsím a kartuš nad římsou
      for (const e of [-1, 1]) { volute(m, turn(tr(f, e * 1.02, 0.1, 0.04), e * 1.4), 0.2, 0.1, TRIM, 1.3, e); volute(m, tr(f, e * 0.62, -0.28, 0.05), 0.2, 0.12, TRIM, 1.3, e); volute(m, tr(f, e * 0.42, 2.45, 0.08), 0.22, 0.12, TRIM, 1.3, e); leaf(m, turn(tr(f, e * 0.75, 2.27, 0.06), -e * 1.1), 0.26, 0.6, 0.14, TRIM); for (let i = 0; i < 5; i++) bud(m, turn(tr(f, e * 1.03, 1.75 - i * 0.28, 0.03), Math.PI), 0.16, 0.3, 0.09, TRIM); }
      m.trim(tr(f, 0, 2.58, 0.08), ellipse(0, 0, 0.2, 0.27, 12), [[0, 0], [0.03, 0.09], [0.09, 0]], TRIM, true);
      const c = V(w.x, w.y + 0.02, 0.02).applyMatrix4(g); turned(m, c.x, c.z, c.y, [[0.17, 0], [0.17, 0.06], [0.1, 0.12], [0.1, 0.2], [0.26, 0.34], [0.25, 0.5], [0.1, 0.6], [0.09, 0.66], [0.14, 0.74], [0.15, 0.88], [0.09, 1], [0, 1.02]], RELIEF, 12);
    });
  } else {
    m.trim(f, w.top ? jambs(o) : o, FRAME, TRIM, !w.top); const t = w.h;
    if (w.hood === 'aedicule') {
      const y = t + 0.6, h = a + 0.72; for (const e of [-1, 1]) { const x = e * (a + 0.42); block(m, f, x - 0.2, x + 0.2, -0.05, 0.25, 0, 0.32, TRIM); const c = V(x, 0, 0.17).applyMatrix4(f); m.loft(c.x, c.z, [[0.15, w.y + 0.25], [0.155, w.y + 1.2], [0.125, w.y + y - 0.25], [0.2, w.y + y - 0.04]], 10, TRIM, 0, true); block(m, f, x - 0.2, x + 0.2, y - 0.06, y, 0, 0.36, TRIM); }
      block(m, f, -h, h, y, y + 0.26, 0, 0.38, TRIM); P.gable(m, tr(f, 0, y + 0.3, 0.06), 2 * h, 0.72, 0.42); block(m, f, -a - 0.65, a + 0.65, -0.2, -0.05, 0, 0.32, TRIM);
      m.fine(() => { bud(m, tr(f, 0, t + 0.06, 0.1), 0.34, 0.52, 0.16, TRIM); const n = Math.round(w.w / 0.24); for (let i = 0; i < n; i++) { const c = V((i + 0.5) / n * w.w - a, 0, 0.12).applyMatrix4(f); turned(m, c.x, c.z, w.y - 0.88, BALUSTER.map(([p, q]): P2 => [p * 0.5, q * 0.66]), TRIM, 7); } });
    } else if (w.hood === 'tri') { block(m, f, -a - 0.32, a + 0.32, t + 0.3, t + 0.42, 0, 0.26, TRIM); P.gable(m, tr(f, 0, t + 0.44, 0.04), w.w + 0.6, 0.45, 0.3); for (const e of [-1, 1]) block(m, f, e * (a + 0.2) - 0.09, e * (a + 0.2) + 0.09, t - 0.15, t + 0.3, 0, 0.2, TRIM); block(m, f, -a - 0.3, a + 0.3, -0.2, -0.02, 0, 0.2, TRIM); }
    else if (w.hood === 'flat') { m.trim(f, [[a + 0.35, t + 0.32], [-a - 0.35, t + 0.32]], [[0, 0], [0.03, 0.1], [0.12, 0.16], [0.16, 0.28], [0.22, 0.3], [0.26, 0]], TRIM); block(m, f, -a - 0.28, a + 0.28, -0.2, -0.02, 0, 0.2, TRIM); }
    else if (w.hood === 'frame') { block(m, f, -PITCH / 2 + 0.45, PITCH / 2 - 0.45, t + 0.42, t + 0.62, 0, 0.24, TRIM); m.fine(() => { volute(m, tr(f, 0, t + 0.22, 0.1), 0.2, 0.2, TRIM, 1.3); bud(m, tr(f, 0, t - 0.08, 0.12), 0.32, 0.5, 0.16, TRIM); for (const e of [-1, 1]) { m.trim(tr(f, e * (a + 0.28), t - 0.1, 0.02), ellipse(0, 0, 0.13, 0.13, 10), [[0, 0], [0.02, 0.06], [0.06, 0]], TRIM, true); } }); }
  }
  return shift(o, w.x, w.y);
}

/** bosované pásy mezi otvory; záklenek zužuje výřez podle výšky */
function bands(m: Mason, g: M4, len: number, wins: Win[], y0: number, y1: number, h0: number, d: number, s: Stone, grow: number): void {
  const n = Math.max(1, Math.round((y1 - y0) / h0)), h = (y1 - y0) / n;
  for (let i = 0; i < n; i++) {
    const a = y0 + i * h + 0.03, b = y0 + (i + 1) * h - 0.03, cuts = wins.filter((w) => w.y - 0.25 < b && w.y + w.h + grow > a).map((w): P2 => { const r = w.w / 2 + grow, t = a - (w.y + w.h - w.w / 2), half = w.top === 'arch' && t > 0 ? Math.sqrt(Math.max(0, r * r - t * t)) : w.w / 2 + (t > -0.4 ? grow : 0.02); return [w.x - half, w.x + half]; });
    let p = 0; for (const [c, e] of [...cuts, [len, len] as P2]) { if (c - p > 0.12) block(m, g, p, c, a, b, 0, d, s === RUSTIC ? SOILED[i] ?? s : s); p = Math.max(p, e); }
  }
}
/** girlanda zavěšená mezi body s kvítky */
function swag(m: Mason, g: M4, x0: number, x1: number, y: number, sag: number): void {
  const n = 9, p = (i: number): P2 => { const t = i / n; return [x0 + (x1 - x0) * t, y - sag * 4 * t * (1 - t)]; };
  for (let i = 0; i < n; i++) { const [a, b] = p(i), [c, d] = p(i + 1), r = 0.06 + 0.06 * Math.sin((i + 0.5) / n * Math.PI); m.rod(V(a, b, 0.08).applyMatrix4(g), V(c, d, 0.08).applyMatrix4(g), r, TRIM, 6); bud(m, turn(tr(g, (a + c) / 2, (b + d) / 2 - 0.1, 0.1), i % 2 ? 0.5 : -0.5), 0.17, 0.24, 0.1, TRIM); }
}

function side(m: Mason, f: Face): void {
  const g = frame(f), L = f.len, y0 = Math.max(f.y0, -m.under), holes = f.wins.map((w) => sash(m, g, w));
  if (f.id === 'back') holes.push(lunette(m, g, L / 2));
  m.wall(g, [[0, y0], [L, y0], [L, f.top], [0, f.top]], holes, WALL); if (f.y0 > 0) { louvres(m, g, L); return; }
  const low = f.wins.filter((w) => w.y < 5);
  if (f.kind === 'stage') { m.fine(() => { bands(m, g, L, f.wins.filter((w) => w.y < 9), 5.5, 9.4, 0.65, 0.025, WALL, 0.45); bands(m, g, L, f.wins.filter((w) => w.y > 9 && w.y < 13), 9.9, 12.9, 0.6, 0.025, WALL, 0.4); }); louvres(m, g, L); return; }
  bands(m, g, L, low, 0.55, Y.belt - 0.02, 0.5, 0.08, RUSTIC, 0.62); block(m, g, 0, L, y0, 0.5, 0, 0.16, SOILED[0]);
  if (f.kind === 'plain') { bands(m, g, L, [], 7.25, Y.frieze, 0.62, 0.035, WALL, 0); return; }
  if (f.kind === 'wing') {
    const x = f.wins[0].x, d = Math.min(2.25, x - 0.45, L - x - 0.45); m.fine(() => { for (const [a, b] of [[0, x - d - 0.5], [x + d + 0.5, L]]) if (b - a > 0.3) bands(m, tr(g, a, 0), b - a, [], 7.25, 14.1, 0.62, 0.035, WALL, 0); });
    for (const e of [-1, 1]) { P.pilaster(m, g, -(x + e * d), 7.12, 14.1, 0.72, 0.14); block(m, g, x + e * d - 0.45, x + e * d + 0.45, 6.55, 7.12, 0, 0.22, TRIM); }
    m.fine(() => { m.trim(g, slab(2 * d - 1.1, 13.05, 13.95).map(([a, b]): P2 => [a + x, b]), [[0, 0], [0.02, 0.05], [0.07, 0]], TRIM, true); swag(m, g, x - d + 0.7, x, 13.75, 0.4); swag(m, g, x, x + d - 0.7, 13.75, 0.4); });
    return;
  }
  if (f.kind === 'side') {
    for (let i = 0; i <= 8; i++) P.pilaster(m, g, -Math.min(L - 0.35, Math.max(0.35, 0.25 + i * 3.69)), 7.12, 14.1, 0.55, 0.12);
    m.fine(() => { for (const w of f.wins) if (w.y > 11) m.trim(g, slab(1.7, 11.75, 13.6).map(([a, b]): P2 => [a + w.x, b]), [[0, 0], [0.02, 0.04], [0.06, 0]], TRIM, true); }); m.trim(g, [[L, 11.35], [0, 11.35]], [[0, 0], [0.04, 0.08], [0.14, 0.12], [0.18, 0]], TRIM); return;
  }
  // průčelí za sloupy: pilastry za sloupy a pásy nad okny
  for (const x of COLUMNS) P.pilaster(m, g, -(x - C + HALF.risalit), COLUMN.base, COLUMN.top, 0.8, 0.16);
  m.fine(() => { for (const [a, b] of [[0, HALF.risalit - 8.2], [HALF.risalit + 8.2, L], [HALF.risalit - 5.1, HALF.risalit - 5.15], [HALF.risalit + 5.15, HALF.risalit + 5.1]]) if (b - a > 0.3) bands(m, tr(g, a, 0), b - a, [], 7.25, Y.frieze, 0.62, 0.035, WALL, 0); });
}
function louvres(m: Mason, g: M4, L: number): void {
  m.panel(g, [[0, Y.louvre], [L, Y.louvre], [L, Y.stage], [0, Y.stage]], 0.03, SHADE); m.far(() => block(m, g, 0, L, Y.louvre + 0.1, Y.stage, 0.03, 0.2, LOUVRE));
  m.fine(() => { for (let i = 0; i < 6; i++) { const y = Y.louvre + 0.08 + i * 0.21; m.quad(V(-0.1, y, 0.3).applyMatrix4(g), V(L + 0.1, y, 0.3).applyMatrix4(g), V(L + 0.06, y + 0.15, 0.12).applyMatrix4(g), V(-0.06, y + 0.15, 0.12).applyMatrix4(g), LOUVRE); m.quad(V(L + 0.1, y, 0.3).applyMatrix4(g), V(-0.1, y, 0.3).applyMatrix4(g), V(-0.06, y + 0.02, 0.12).applyMatrix4(g), V(L + 0.06, y + 0.02, 0.12).applyMatrix4(g), LOUVRE); } });
}
/** zadní osa jevištní budovy: půlkruhové okno mezi pilastry pod nízkým štítem */
function lunette(m: Mason, g: M4, c: number): P2[] {
  const a = BACK.arch, f = tr(g, c, a.y), o = roundArch(a.w, a.h - a.w / 2, 18), h = BACK.half; m.reveal(f, o, 0, -0.3, TRIM); m.panel(f, o, -0.26, GLASS); m.trim(f, jambs(o), [[0, 0], [0, 0.1], [0.14, 0.14], [0.3, 0.2], [0.34, 0]], TRIM); block(m, f, -a.w / 2 - 0.4, a.w / 2 + 0.4, -0.2, 0, 0, 0.22, TRIM);
  m.fine(() => { for (const x of [-0.45, 0.45]) block(m, f, x - 0.04, x + 0.04, 0, a.h - 0.2, -0.26, -0.18, WOOD); block(m, f, -a.w / 2, a.w / 2, 0, 0.08, -0.26, -0.18, WOOD); });
  for (const e of [-1, 1]) P.pilaster(m, g, -(c + e * 2.3), 5.6, 12.95, 0.72, 0.18); P.gable(m, tr(g, c, 13.3, 0.05), 2 * h + 0.6, BACK.apex - 13.3, 0.55); return shift(o, c, a.y);
}

const l = C - HALF.risalit, r = C + HALF.risalit, L = C - HALF.wing, R = C + HALF.wing;
/** vnější obrys od zadního levého nároží přes průčelí k zadnímu pravému */
const LEFT: XZ[] = [[-18.9, -15], [L, 15], [L, FRONT.wing], [l, FRONT.wing]], RIGHT: XZ[] = [[r, FRONT.wing], [R, FRONT.wing], [R, 15], [19.2, -15]];
/** konzolky pod římsou podél čáry */
function modillions(m: Mason, line: XZ[], y: number, d: number, pitch = 0.62): void {
  m.fine(() => { for (let i = 1; i < line.length; i++) { const [a, b] = [line[i - 1], line[i]], len = Math.hypot(b[0] - a[0], b[1] - a[1]), g = at(a[0], 0, a[1], Math.atan2(-(b[1] - a[1]), b[0] - a[0])), n = Math.round(len / pitch); if (len > 1) for (let j = 0; j < n; j++) { const x = (j + 0.5) / n * len; block(m, g, x - 0.11, x + 0.11, y, y + 0.2, 0.05, d, TRIM); } } });
}
const crownOf = (h: number, d: number): Profile => [[0, 0], [0.06, 0.02], [0.08, h * 0.2], [0.18, h * 0.26], [0.2, h * 0.52], [d * 0.86, h * 0.58], [d * 0.88, h * 0.78], [d, h * 0.94], [d, h], [-0.12, h + 0.02]];
function cornices(m: Mason): void {
  const belt: Profile = [[0, 0], [0.1, 0.02], [0.12, 0.16], [0.26, 0.24], [0.32, 0.42], [0.1, 0.5]], porch: XZ[] = [[C - 8.35, FRONT.risalit], [C - 8.35, FRONT.columns + 0.65], [C + 8.35, FRONT.columns + 0.65], [C + 8.35, FRONT.risalit]];
  run(m, [...LEFT, [l, FRONT.risalit], [porch[0][0], FRONT.risalit]], belt, Y.belt, TRIM); run(m, [[porch[3][0], FRONT.risalit], [r, FRONT.risalit], ...RIGHT], belt, Y.belt, TRIM);
  for (const q of [LEFT, RIGHT]) { run(m, q, [[0, 0], [0.08, 0], [0.1, 0.4], [0.02, 0.55]], 6.56, TRIM); run(m, q, crownOf(0.85, 0.6), Y.wing - 0.85, TRIM); modillions(m, q, Y.wing - 0.6, 0.45); }
  const main: XZ[][] = [[[l, 15.7], [l, FRONT.risalit], [porch[0][0], FRONT.risalit]], [[porch[3][0], FRONT.risalit], [r, FRONT.risalit], [r, 15.7]]];
  for (const q of main) { run(m, q, crownOf(0.95, 0.8), Y.cornice - 0.95, TRIM); modillions(m, q, Y.cornice - 0.68, 0.62); run(m, q, [[0, 0], [0.08, 0.02], [0.1, 0.22], [0.02, 0.3]], Y.frieze, TRIM); }
  const stage = REAR; run(m, stage, [[0, 0], [0.08, 0.03], [0.12, 0.14], [0.36, 0.24], [0.44, 0.42], [0, 0.48]], 16.1, TRIM); run(m, stage, [[0, 0], [0.06, 0.03], [0.18, 0.16], [0.2, 0.28], [0, 0.32]], 12.95, TRIM); run(m, stage, [[0, 0], [0.08, 0.04], [0.16, 0.24], [0, 0.34]], 5.1, TRIM);
}

function porch(m: Mason): void {
  const p = PORCH, w = 2 * p.half, z0 = FRONT.risalit, d = p.z - z0, deck = rect(C, z0 + d / 2, w, d);
  m.prism(rect(C, z0 + d / 2 + 0.1, w, d + 0.2), -m.under, p.floor, STEP); for (let i = 0; i < STEPS.n; i++) { const t = p.floor - (i + 1) * STEPS.rise, z = STEPS.z + (i + 0.5) * STEPS.tread; m.box(C, z, 2 * STEPS.half, STEPS.tread + 0.03, -m.under, t, STEP); }
  for (const e of [-1, 1]) m.box(C + e * (STEPS.half + 0.25), STEPS.z + 0.9, 0.55, 2.4, -m.under, p.floor + 0.12, SOILED[1]);
  const edge: XZ[] = [[C - p.half, z0], [C - p.half, p.z], [C + p.half, p.z], [C + p.half, z0]]; m.prism(deck, p.y0, p.y1, WALL, true, true);
  run(m, edge, [[0, 0], [0.05, 0.02], [0.05, 0.3], [0.1, 0.34], [0.1, 0.62], [0.18, 0.7], [0.36, 0.78], [0.42, 0.96], [0.4, 1.08], [0, 1.1]], p.y0, TRIM); m.fine(() => { for (let i = 0; i < 24; i++) for (let j = -1; j < 2; j++) block(m, at(C, 0, p.z), (i - 11.5) * 0.58 + j * 0.09 - 0.03, (i - 11.5) * 0.58 + j * 0.09 + 0.03, p.y0 + 0.36, p.y0 + 0.6, 0.1, 0.15, TRIM); });
  P.rail(m, [[C + p.half - 0.25, z0 + 0.3], [C + p.half - 0.25, p.z - 0.25], [C - p.half + 0.25, p.z - 0.25], [C - p.half + 0.25, z0 + 0.3]], p.y1, p.rail - p.y1, false, TRIM, 0.3);
  // pásované sloupy a nárožní pilíře
  const drums = 7, h = (p.y0 - 0.3 - p.floor - 0.45) / drums, band = (x: number, z: number, pier: boolean): void => {
    if (pier) { m.box(x, z, 0.92, 0.92, p.floor, p.floor + 0.4, SOILED[1]); for (let i = 0; i < drums; i++) { const y = p.floor + 0.42 + i * h; m.box(x, z, 0.8, 0.8, y, y + h - 0.05, RUSTIC); m.box(x, z, 0.72, 0.72, y + h - 0.06, y + h + 0.02, RUSTIC); } m.box(x, z, 0.92, 0.92, p.y0 - 0.3, p.y0 + 0.02, TRIM); return; }
    m.box(x, z, 0.86, 0.86, p.floor, p.floor + 0.2, SOILED[1]); m.loft(x, z, [[0.46, p.floor + 0.2], [0.47, p.floor + 0.32], [0.38, p.floor + 0.44]], 18, RUSTIC, 0, true); for (let i = 0; i < drums; i++) { const y = p.floor + 0.44 + i * h, q = p.r * (1 - i * 0.012); m.loft(x, z, [[q * 0.9, y], [q, y + 0.03], [q, y + h - 0.06], [q * 0.9, y + h - 0.03], [q * 0.9, y + h]], 18, RUSTIC); } m.loft(x, z, [[0.33, p.y0 - 0.32], [0.45, p.y0 - 0.16]], 18, TRIM, 0, true); m.box(x, z, 0.9, 0.9, p.y0 - 0.16, p.y0 + 0.02, TRIM);
  };
  for (const x of p.columns) band(x, p.line, false); for (const x of p.piers) { band(x, p.line, true); m.box(x, z0 + 0.3, 0.8, 0.6, p.floor, p.y0, RUSTIC); }
  // litinové lampy na terase a lucerny pod stropem portiku
  for (const [x, z] of LAMPS) {
    m.box(x, z, 0.62, 0.62, p.rail, p.rail + 0.14, TRIM); turned(m, x, z, p.rail + 0.14, [[0.26, 0], [0.24, 0.12], [0.13, 0.22], [0.17, 0.42], [0.2, 0.62], [0.09, 0.8], [0.07, 1.3], [0.11, 1.36], [0.06, 1.44], [0.05, 2.1], [0.12, 2.2], [0.15, 2.36]], IRON, 12); m.loft(x, z, [[0.15, p.rail + 2.5], [0.27, p.rail + 3.15]], 6, LIGHT); m.loft(x, z, [[0.33, p.rail + 3.15], [0.3, p.rail + 3.22], [0.12, p.rail + 3.5], [0.05, p.rail + 3.75], [0, p.rail + 3.9]], 6, IRON);
    m.fine(() => { for (let i = 0; i < 6; i++) { const a = (i + 0.5) * Math.PI / 3; m.rod(V(x + Math.sin(a) * 0.15, p.rail + 2.5, z + Math.cos(a) * 0.15), V(x + Math.sin(a) * 0.28, p.rail + 3.16, z + Math.cos(a) * 0.28), 0.018, IRON, 4); } for (let i = 0; i < 4; i++) { const g = at(x, p.rail + 0.35, z, i * Math.PI / 2); volute(m, tr(g, 0.36, 0, -0.03), 0.22, 0.06, IRON, 1.6, 1); } });
  }
  m.fine(() => { for (const i of [-1, 0, 1]) { const x = C + i * PITCH, z = z0 + d / 2; m.rod(V(x, p.y0, z), V(x, p.y0 - 0.75, z), 0.02, IRON, 5); m.loft(x, z, [[0.09, p.y0 - 1.45], [0.2, p.y0 - 1.05]], 6, LIGHT); m.loft(x, z, [[0.24, p.y0 - 1.05], [0.05, p.y0 - 0.75]], 6, IRON); } });
}

/** korintský portik: kanelované sloupy, kladí, štít s reliéfem a akroterii */
function portico(m: Mason, st: Statues): void {
  const q = PEDIMENT, z0 = FRONT.risalit, zc = FRONT.columns, face = zc + 0.55;
  for (const e of [-1, 1]) { const x = C + e * 6.65, w = 3.4, d = zc + 0.75 - z0, pl: XZ[] = [[x - w / 2, z0], [x - w / 2, z0 + d], [x + w / 2, z0 + d], [x + w / 2, z0]]; m.prism(rect(x, z0 + d / 2, w, d), -m.under, COLUMN.base, WALL); run(m, pl, [[0, 0], [0.1, 0.02], [0.12, 0.16], [0.26, 0.24], [0.32, 0.42], [0.1, 0.5]], Y.belt, TRIM); run(m, pl, [[0, 0], [0.04, 0.02], [0.14, 0.12], [0.16, 0.22], [0, 0.26]], COLUMN.base - 0.26, TRIM);
    for (const [a, len] of [[at(x - w / 2, 0, z0 + d, 0), w], [at(x + w / 2, 0, z0 + d, Math.PI / 2), d], [at(x - w / 2, 0, z0, -Math.PI / 2), d]] as [M4, number][]) bands(m, a, len, [], 0.55, Y.belt - 0.02, 0.5, 0.08, RUSTIC, 0), block(m, a, 0, len, -m.under, 0.5, 0, 0.16, SOILED[0]); }
  for (const x of COLUMNS) P.column(m, x, zc, COLUMN.base, COLUMN.base + 0.32, COLUMN.top, COLUMN.r, 0, SHAFT, 20);
  const plan: XZ[] = [[C - q.body, z0], [C - q.body, face], [C + q.body, face], [C + q.body, z0]]; m.prism(rect(C, (z0 + face) / 2, 2 * q.body, face - z0), Y.frieze, q.y, WALL, true, true);
  run(m, plan, [[0, 0], [0.04, 0.01], [0.04, 0.16], [0.08, 0.18], [0.08, 0.34], [0.16, 0.42], [0.02, 0.46]], Y.frieze, TRIM); run(m, plan, crownOf(0.8, 0.62), q.y - 0.8, TRIM); modillions(m, plan, q.y - 0.58, 0.46, 0.5);
  const g = at(C, 0, face), z1 = 0.66, a = q.apex, h = q.half, back = q.back - face, W = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(g);
  m.panel(g, [[-h, q.y], [h, q.y], [0, a]], 0, WALL); m.trim(g, [[h + 0.12, q.y + 0.02], [0, a + 0.02], [-h - 0.12, q.y + 0.02]], [[-0.42, 0], [-0.38, 0.12], [-0.28, 0.16], [-0.24, 0.44], [-0.1, 0.5], [0, z1], [0.05, z1], [0.06, 0]], TRIM);
  for (const e of [-1, 1]) { const p = [W(0, a + 0.09, z1), W(e * (h + 0.14), q.y + 0.08, z1), W(e * (h + 0.14), q.y + 0.08, back), W(0, a + 0.09, back)]; if (e > 0) m.quad(p[3], p[0], p[1], p[2], ROOF); else m.quad(p[0], p[3], p[2], p[1], ROOF); }
  for (const e of [-1, 1]) for (let i = 0; i < 9; i++) { const t = (i + 0.6) / 9.4, c = at(C + e * h * (1 - t), q.y + (a - q.y) * t + 0.08, face + z1 - 0.12); m.far(() => m.box(C + e * h * (1 - t), face + z1 - 0.12, 0.3, 0.12, q.y + (a - q.y) * t, q.y + (a - q.y) * t + 0.4, BRONZE)); m.fine(() => { leaf(m, c, 0.36, 0.44, 0.06, BRONZE); for (const k of [-1, 1]) volute(m, tr(c, k * 0.13, 0.08, 0), 0.1, 0.06, BRONZE, 1.2, k); }); }
  // reliéf: okřídlený kůň uprostřed, postavy se snižují k cípům
  const fig = (id: string, x: number, k: number, yaw: number, lean = 0, dy = 0): void => { const f = turn(at(C + x, q.y + 0.08 + dy, face + 0.16), lean).multiply(new THREE.Matrix4().makeScale(k, k, k * 0.55)).multiply(at(0, 0, 0, yaw)); m.fine(() => place(m, st, id, f, RELIEF)); m.far(() => rough(m, st, id, f, RELIEF)); };
  block(m, g, -7.2, 7.2, q.y, q.y + 0.1, 0, 0.3, RELIEF); fig('kun-a', -0.75, 0.92, 0, 0.08); fig('apollon', 0.55, 1.2, -0.4); fig('genius', -2.05, 1.05, 0.5); fig('sedici-zena', 1.75, 1.35, 0.5); fig('sedici-muz', 2.85, 1.2, -0.7); fig('sedici-zena', -3.25, 1.2, 0.8); fig('sedici-muz', -4.35, 0.98, -0.6); fig('sedici-zena', 4, 0.98, 0.9);
  for (const e of [-1, 1]) { fig('muza-svitek', e * 6.1, 0.92, 0, e * 1.36, 0.16); fig(e > 0 ? 'sedici-muz' : 'sedici-zena', e * 5.05, 0.75, -e * 0.8); }
  m.fine(() => { for (let i = 0; i < 6; i++) leaf(m, at(C - 0.95, q.y + 1.5, face + 0.14).multiply(new THREE.Matrix4().makeRotationZ(0.5 + i * 0.16)), 0.26, 1.15 - i * 0.1, 0.08, RELIEF); const k = at(C + 1.05, q.y + 1.15, face + 0.42); for (const e of [-1, 1]) { volute(m, tr(k, e * 0.14, 0.32, 0), 0.12, 0.04, GOLD, 1.2, e); m.rod(V(e * 0.07, 0, 0).applyMatrix4(k), V(e * 0.2, 0.32, 0).applyMatrix4(k), 0.03, GOLD, 5); } m.rod(V(-0.2, 0.36, 0).applyMatrix4(k), V(0.2, 0.36, 0).applyMatrix4(k), 0.025, GOLD, 5); });
}

/** lev v kroku: trup, hříva, hlava, tlapy a ocas */
function lion(m: Mason, f: M4): void {
  const ball = (x: number, y: number, z: number, r: number, sx = 1, sy = 1, sz = 1): void => m.mesh(new THREE.SphereGeometry(1, 14, 10), f.clone().multiply(at(x, y, z)).multiply(new THREE.Matrix4().makeScale(r * sx, r * sy, r * sz)), BRONZE, true), rod = (a: P3, b: P3, r: number, t = r): void => m.rod(V(...a).applyMatrix4(f), V(...b).applyMatrix4(f), r, BRONZE, 8, t);
  ball(0, 0.92, 0, 0.34, 0.86, 1, 2.1); ball(0, 1, 0.55, 0.42, 0.9, 1.05, 1); ball(0, 0.94, -0.55, 0.36, 0.95, 1.05, 1.05); ball(0, 1.24, 0.72, 0.36, 1, 1.12, 0.9); ball(0, 1.36, 1, 0.21, 0.95, 1, 1.1); ball(0, 1.27, 1.22, 0.115, 1, 0.8, 1.25); ball(0, 1.17, 1.16, 0.08, 1, 0.7, 1.2); for (const e of [-1, 1]) ball(e * 0.17, 1.55, 0.92, 0.065);
  m.fine(() => { for (const [n, r, z, w, h] of [[11, 0.2, 0.98, 0.17, 0.34], [12, 0.3, 0.78, 0.22, 0.42], [10, 0.34, 0.5, 0.24, 0.42]] as const) for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; leaf(m, f.clone().multiply(at(Math.sin(a) * r, 1.32 - (0.98 - z) * 0.35 + Math.cos(a) * r, z)).multiply(new THREE.Matrix4().makeRotationZ(-a)).multiply(new THREE.Matrix4().makeRotationX(-0.75)), w, h, 0.1, BRONZE); } });
  for (const [x, z, s] of [[-0.2, 0.62, 0.22], [0.2, 0.62, -0.12], [-0.2, -0.62, -0.18], [0.2, -0.62, 0.2]]) { rod([x, 0.9, z], [x, 0.45, z + s * 0.5], 0.15, 0.09); rod([x, 0.45, z + s * 0.5], [x, 0.06, z + s], 0.09, 0.08); ball(x, 0.07, z + s + 0.07, 0.11, 1, 0.65, 1.35); }
  rod([0, 1, -0.9], [0.1, 0.75, -1.25], 0.05); rod([0.1, 0.75, -1.25], [0.16, 0.95, -1.5], 0.04); ball(0.16, 0.98, -1.53, 0.09);
}
function chariot(m: Mason, st: Statues, x: number, z: number, e: number): void {
  const b = BLOCK, y = b.top, plan = rect(x, z, b.w, b.d); m.prism(plan, Y.cornice, y, WALL); m.course(plan, [[0, 0], [0.05, 0.02], [0.12, 0.14], [0.14, 0.24], [0, 0.28]], y - 0.28, TRIM); m.course(plan, [[0, 0], [0.12, 0], [0.12, 0.2], [0, 0.3]], Y.cornice, TRIM); m.box(x, z, 2.2, 4.3, y, y + 0.28, BRONZE);
  const o = at(x, y + 0.28, z), n = 12, rim = (i: number, r: number, h: number): THREE.Vector3 => { const t = Math.PI * i / n; return V(-Math.cos(t) * r, h, -0.75 + Math.sin(t) * r * 1.15).applyMatrix4(o); };
  // korba s půlkruhovou přední stěnou, kola a oj
  for (let i = 0; i < n; i++) { const h = (j: number) => 1.25 + 0.35 * Math.sin(Math.PI * j / n); m.quad(rim(i, 0.6, 0.55), rim(i + 1, 0.6, 0.55), rim(i + 1, 0.68, h(i + 1)), rim(i, 0.68, h(i)), BRONZE); m.quad(rim(i + 1, 0.57, 0.55), rim(i, 0.57, 0.55), rim(i, 0.65, h(i)), rim(i + 1, 0.65, h(i + 1)), BRONZE); m.rod(rim(i, 0.67, h(i)), rim(i + 1, 0.67, h(i + 1)), 0.04, BRONZE, 6); }
  m.box(x, z - 0.8, 1.3, 1.1, y + 0.76, y + 0.88, BRONZE);
  for (const s of [-1, 1]) { const c = V(s * 0.8, 0.62, -0.85).applyMatrix4(o), p = (j: number, q: number): THREE.Vector3 => c.clone().add(V(0, Math.sin(j / 18 * Math.PI * 2) * q, Math.cos(j / 18 * Math.PI * 2) * q)); for (let i = 0; i < 18; i++) { m.rod(p(i, 0.56), p(i + 1, 0.56), 0.06, BRONZE, 6); if (i % 3 === 0) m.rod(c, p(i, 0.54), 0.045, BRONZE, 5); } m.rod(c.clone().add(V(-0.12, 0, 0)), c.clone().add(V(0.12, 0, 0)), 0.1, GOLD, 8); }
  m.rod(V(0, 0.65, -0.1).applyMatrix4(o), V(0, 0.95, 1.4).applyMatrix4(o), 0.05, BRONZE, 6); for (const s of [-1, 1]) lion(m, o.clone().multiply(at(s * 0.42, 0, 0.95, -s * 0.08)));
  const id = e > 0 ? 'muza-lyra' : 'apollon', f = scaled(o.clone().multiply(at(0, 0.6, -0.85)), 1.42); m.fine(() => place(m, st, id, f, BRONZE)); m.far(() => rough(m, st, id, f, BRONZE));
  // vlající plášť za postavou a zlacená berla
  const k = 14, veil = (i: number, q: number): THREE.Vector3 => { const t = Math.PI * (-0.12 + 1.24 * i / k); return V(Math.cos(t) * (0.62 + q), 2.15 + Math.sin(t) * (0.95 + q), -1.15 - 0.3 * Math.sin(t)).applyMatrix4(o); }; for (let i = 0; i < k; i++) { m.quad(veil(i, 0), veil(i, 0.3), veil(i + 1, 0.3), veil(i + 1, 0), BRONZE); m.quad(veil(i + 1, 0), veil(i + 1, 0.3), veil(i, 0.3), veil(i, 0), BRONZE); m.rod(veil(i, 0.3), veil(i + 1, 0.3), 0.06, BRONZE, 6); }
  m.fine(() => { m.rod(V(e * 0.72, 0.9, -0.7).applyMatrix4(o), V(e * 0.95, 3.4, -0.6).applyMatrix4(o), 0.035, GOLD, 6); volute(m, o.clone().multiply(at(e * 0.86, 3.5, -0.6)), 0.17, 0.06, GOLD, 1.1, e); });
}
function crown(m: Mason, st: Statues): void {
  const line: XZ[] = [[l + 0.15, 15.7], [l + 0.15, FRONT.risalit - 0.4], [r - 0.15, FRONT.risalit - 0.4], [r - 0.15, 15.7]]; run(m, line, [[0, 0], [0.08, 0.02], [0.08, 0.2], [0, 0.26], [0, 1.25], [0.05, 1.28], [0.16, 1.42], [0.18, 1.56], [0, 1.6], [-0.4, 1.6]], Y.cornice, TRIM);
  m.box(C, 25.4, r - l + 1.4, 1.7, Y.cornice - 0.1, Y.cornice - 0.01, TRIM);
  CHARIOTS.forEach(([x, z], i) => chariot(m, st, x, z, i ? 1 : -1));
  const g = GENIUS, k = 1.85, f = scaled(at(g.x, g.y, g.z, 0.15), k); m.box(g.x, g.z, 1.5, 1.5, 20, g.y - 0.2, WALL); m.course(rect(g.x, g.z, 1.5, 1.5), [[0, 0], [0.06, 0.02], [0.14, 0.12], [0.14, 0.2], [0, 0.22]], g.y - 0.22, TRIM); m.box(g.x, g.z, 1.15, 1.15, g.y - 0.05, g.y + 0.02, BRONZE);
  m.fine(() => place(m, st, 'genius', f, BRONZE)); m.far(() => rough(m, st, 'genius', f, BRONZE)); m.fine(() => { m.rod(V(g.x + 0.35, g.y + 2.75, g.z + 0.45), V(g.x + 1.15, g.y + 3.85, g.z + 0.65), 0.03, GOLD, 6, 0.09); m.rod(V(g.x + 0.35, g.y + 2.2, g.z + 0.3), V(g.x + 0.4, g.y + 2.8, g.z + 0.45), 0.08, BRONZE, 6); });
}

function roofs(m: Mason): void {
  const v = (p: P3) => V(...p), draw = (list: P3[][], s: Stone): void => { for (const q of list.map(up)) { m.tri(v(q[0]), v(q[1]), v(q[2]), s); m.tri(v(q[0]), v(q[2]), v(q[3]), s); } }; draw(ROOFS, ROOF); draw(STAGE_ROOF, RUST);
  // stojaté drážky plechu
  m.fine(() => { for (const q of ROOFS) { const a = v(q[0]), b = v(q[1]), c = v(q[2]), d = v(q[3]), flat = Math.abs(a.y - b.y) > Math.abs(b.y - c.y), [p0, p1, r0, r1] = flat ? [a, d, b, c] : [a, b, d, c], n = Math.round(p0.distanceTo(p1) / 0.75); for (let i = 1; i < n; i++) m.rod(p0.clone().lerp(p1, i / n).add(V(0, 0.02, 0)), r0.clone().lerp(r1, i / n).add(V(0, 0.02, 0)), 0.025, ROOF, 4); } });
  // hřebenové akroterie nad okapem křídel
  const spikes = (a: XZ, b: XZ): void => { const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.round(len / 0.95), yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]); m.fine(() => { for (let i = 0; i <= n; i++) leaf(m, at(a[0] + (b[0] - a[0]) * i / n, Y.wing + 0.02, a[1] + (b[1] - a[1]) * i / n, yaw), 0.26, 0.36, 0.05, BRONZE); m.rod(V(a[0], Y.wing + 0.05, a[1]), V(b[0], Y.wing + 0.05, b[1]), 0.06, BRONZE, 5); }); }, z = FRONT.wing + 0.5; spikes([L - 0.4, z], [l, z]); spikes([r, z], [R + 0.4, z]);
  for (const g of GABLES) { // boční štíty s reliéfem
    const f = at(g.x, 0, GABLE.z, g.e * Math.PI / 2), h = GABLE.half; m.panel(f, [[-h, Y.wing], [h, Y.wing], [0, GABLE.apex]], 0.05, WALL); m.trim(f, [[h + 0.2, Y.wing], [0, GABLE.apex], [-h - 0.2, Y.wing]], [[-0.3, 0.05], [-0.26, 0.16], [-0.16, 0.4], [0, 0.6], [0.05, 0.6], [0.06, 0]], TRIM);
    m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(f, e * 0.55, 15.55, 0.06), 0.36, 0.16, RELIEF, 1.4, e); leaf(m, turn(tr(f, e * 0.7, 15.35, 0.06), -e * 1.35), 0.42, 1.5, 0.16, RELIEF); volute(m, tr(f, e * 1.7, 15.42, 0.06), 0.2, 0.1, RELIEF, 1.2, -e); } bud(m, tr(f, 0, 15.2, 0.06), 0.6, 1.1, 0.24, RELIEF); leaf(m, tr(f, 0, GABLE.apex + 0.05, 0.4), 0.6, 0.8, 0.1, BRONZE); });
  }
  const b = at(C, 0, 15.7, Math.PI); m.panel(b, [[-HALF.risalit, 14.5], [HALF.risalit, 14.5], [HALF.risalit, Y.attic], [0, 21.6], [-HALF.risalit, Y.attic]], 0, WALL); m.panel(at(0, 0, 15.72), HALL_GABLE, 0, WALL); m.panel(at(C, 0, FRONT.risalit - 0.45), [[-HALF.risalit, Y.attic - 0.1], [HALF.risalit, Y.attic - 0.1], [0, 21.6]], 0, WALL);
  // provaziště: plechový plášť se spárami, vlnitý lem a žebřík
  const y = FLY, cx = (y.x0 + y.x1) / 2, cz = (y.z0 + y.z1) / 2, w = y.x1 - y.x0, d = y.z1 - y.z0; m.box(cx, cz, w, d, 14, Y.tower, BOX);
  for (const [f, len] of [[at(cx, 0, y.z1), w], [at(cx, 0, y.z0, Math.PI), w], [at(y.x1, 0, cz, Math.PI / 2), d], [at(y.x0, 0, cz, -Math.PI / 2), d]] as [M4, number][]) { block(m, f, -len / 2 - 0.12, len / 2 + 0.12, y.parapet, Y.tower + 0.05, 0, 0.14, TRIM); m.fine(() => { for (let h = 22; h < y.parapet; h += 1.2) block(m, f, -len / 2, len / 2, h, h + 0.025, 0, 0.012, SEAM); for (let i = 1; i < Math.round(len / 3); i++) { const x = i / Math.round(len / 3) * len - len / 2; block(m, f, x - 0.012, x + 0.012, 20.5, y.parapet, 0, 0.012, SEAM); } const n = Math.round(len / 0.3); for (let i = 0; i < n; i++) { const x = (i + 0.5) / n * len - len / 2; block(m, f, x - 0.07, x + 0.07, y.parapet + 0.05, Y.tower, 0.14, 0.18, TRIM); } }); }
  m.fine(() => { const z = y.z0 - 0.35; for (const x of [8.7, 9.3]) m.rod(V(x, 21, z), V(x, Y.tower + 0.9, z), 0.03, LOUVRE, 5); for (let h = 21.3; h < Y.tower + 0.8; h += 0.32) m.rod(V(8.7, h, z), V(9.3, h, z), 0.018, LOUVRE, 4); for (let h = 23; h < Y.tower; h += 1.1) for (const [a, c] of [[8.65, -0.7], [9.35, -0.7]]) m.rod(V(a, h, z), V(9 + (a - 9) * 0.5, h, z + c), 0.018, LOUVRE, 4); });
  const u = VENT, q = rect(u.x, u.z, u.w, u.d); m.prism(q, u.y0 - 2, u.y1, WALL, false); m.course(q, [[0, 0], [0.08, 0.04], [0.25, 0.2], [0.28, 0.32], [0, 0.36]], u.y1 - 0.3, TRIM); m.loft(u.x, u.z, [[u.w * 0.76, u.y1 + 0.05], [0.4, u.top - 0.4], [0, u.top]], 4, ROOF, Math.PI / 4);
  m.fine(() => { for (let i = 0; i < 4; i++) { const f = at(u.x, 0, u.z, i * Math.PI / 2).multiply(at(0, 0, (i % 2 ? u.w : u.d) / 2)); m.panel(f, slab(2, 21.3, 23.3), 0.02, SHADE); for (let j = 0; j < 8; j++) block(m, f, -1, 1, 21.35 + j * 0.24, 21.5 + j * 0.24, 0.02, 0.08, LOUVRE); } });
}

export function stateOpera(m: Mason, st: Statues): void {
  for (const f of FACES) side(m, f);
  cornices(m); porch(m); portico(m, st); crown(m, st); roofs(m);
}
