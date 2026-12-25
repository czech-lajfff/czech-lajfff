// Kostel sv. Petra a Pavla na Vyšehradě podrobně: průčelí se dvěma věžemi z tmavých pískovcových kvádrů, portály s odstupňovaným
// ostěním, okno s růžicí, štít se sochami, prolamované helmice s kraby, omítnuté lodě se závěrem a měděný sanktusník.
// Rozměry sdílí s běžným modelem (vysehradPlan.ts). Sochy štítu jsou obecné postavy ze sady `vysehrad`.
import * as THREE from 'three';
import {
  AISLES, AISLE_WINDOWS, ANNEX, ANNEX_Y, AXIS, DORMERS, DORMER_Y, EAVES, FLECHE, FRONT, GABLE, HX, HZ, NAVE, NICHES, NORTH_WINDOWS, OPEN, SPLAY, STAIR, STEPS, TOWERS_Z, TOWER_X, WALLS, Y, roofY, type Lancet, type XZ,
} from '../../vysehradPlan';
import { COPPER, GLASS, GOLD, SLATE, corbels, faces, gargoyle, lantern, shield, slab, window } from './gothic';
import { KIND, LAYER, at, ellipse, foil, gothicArch, gothicTop, jambs, ngon, offset, rect, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf, star } from './ornament';
import { V, block, scaled, tr } from './palace';
import { place, type Statues } from './statues';

const STONE: Stone = { color: '#625e56', kind: KIND.ashlar, soot: 0.42 }, TRIM: Stone = { color: '#897f6e', soot: 0.32 }, DARK: Stone = { color: '#47443e', soot: 0.55 }, FIGURE: Stone = { color: '#5f5a50', soot: 0.5 };
const PLASTER: Stone = { color: '#d2c29c', layer: LAYER.stucco, soot: 0.06 }, DRESS: Stone = { color: '#a89a80', soot: 0.2 }, ROOF: Stone = { ...SLATE, color: '#54575c' }, GREEN: Stone = { ...COPPER, color: '#5a7a68' };
const LOUVRE: Stone = { color: '#8a7663', layer: LAYER.wood, kind: KIND.louvre, rough: 0.8 }, WOOD: Stone = { color: '#8d7a68', layer: LAYER.wood, rough: 0.8 }, DOOR: Stone = { color: '#6d4a45', layer: LAYER.wood, rough: 0.7 }, BLUE: Stone = { color: '#5b7f95', kind: KIND.paint, rough: 0.5 }, OCHRE: Stone = { color: '#c49a56', kind: KIND.paint, rough: 0.5 };
const STRING: Profile = [[0, -0.22], [0.08, -0.16], [0.13, -0.02], [0.2, 0.02], [0.2, 0.08], [0, 0.26]], HOOD: Profile = [[-0.02, 0], [-0.02, 0.08], [0.08, 0.14], [0.14, 0.06], [0.2, 0.08], [0.24, 0]], ROLL: Profile = [[-0.09, 0], [-0.1, 0.07], [-0.02, 0.13], [0.06, 0.08], [0.08, 0]];
const arch = (l: { w: number; h: number }, seg = 8): P2[] => gothicArch(l.w, l.h - gothicTop(l.w, 0.95), 0.95, seg);
/** rozšířený obrys otvoru s vodorovným prahem ve výšce `y` */
const wider = (p: P2[], d: number, y: number): P2[] => offset(p, d).map(([a, b]) => [a, Math.max(b, y)] as P2);
/** rámec stěny a → b s lícem ven (obrysy plánu), počátek uprostřed */
const between = ([ax, az]: XZ, [bx, bz]: XZ): { m: THREE.Matrix4; w: number } => ({ m: at((ax + bx) / 2, 0, (az + bz) / 2, Math.atan2(-(bz - az), bx - ax)), w: Math.hypot(bx - ax, bz - az) });

export function vysehradChurch(m: Mason, st: Statues): void {
  for (const z of TOWERS_Z) tower(m, z);
  front(m, st);
  nave(m);
  AISLES.forEach((a, i) => aisle(m, a, i ? NORTH_WINDOWS : AISLE_WINDOWS));
  for (const a of ANNEX) annex(m, a);
  fleche(m);
}

/** opěrák před stěnou `f` s osou x: stupně se šikmými krycími deskami */
function buttress(m: Mason, f: THREE.Matrix4, x: number, y0: number, steps: readonly [number, number, number][], s: Stone, cap: Stone): void {
  for (const [y, out, w] of steps) {
    const h = w / 2, drop = out * 0.55, P = (a: number, b: number, c: number) => V(x + a, b, c).applyMatrix4(f), foot = y - drop;
    block(m, f, x - h, x + h, y0, foot, 0, out, s);
    for (const e of [-1, 1]) { const q = [P(e * h, foot, 0), P(e * h, foot, out), P(e * h, y, 0)]; if (e > 0) m.tri(q[1], q[0], q[2], s); else m.tri(q[0], q[1], q[2], s); }
    // krycí deska přesahuje čelo i boky okapničkou
    const o = h + 0.09, z = out + 0.13, d = foot - 0.13;
    m.quad(P(-o, d + 0.12, z), P(o, d + 0.12, z), P(o, y + 0.1, 0), P(-o, y + 0.1, 0), cap);
    m.quad(P(-o, d, z - 0.05), P(o, d, z - 0.05), P(o, d + 0.12, z), P(-o, d + 0.12, z), cap);
    for (const e of [-1, 1]) { const q = [P(e * o, d, z - 0.05), P(e * o, y - 0.02, 0), P(e * o, y + 0.1, 0), P(e * o, d + 0.12, z)]; if (e > 0) m.quad(q[0], q[1], q[2], q[3], cap); else m.quad(q[3], q[2], q[1], q[0], cap); }
    y0 = y - 0.75;
  }
}

/** slepý výklenek: ostění a dno; vrátí otvor do stěny */
function recess(m: Mason, f: THREE.Matrix4, x: number, y: number, p: P2[], depth: number, back: Stone, s = TRIM): P2[] {
  const g = tr(f, x, y); m.reveal(g, p, 0, -depth, s); m.panel(g, p, -depth, back); return shift(p, x, y);
}

/** portál: odstupňované ostění se sloupky a archivoltami, tympanon a dveře; vrátí otvor do stěny */
function portal(m: Mason, f: THREE.Matrix4, x: number, l: Lancet, out: number, main: boolean): P2[] {
  const g = tr(f, x, 0), n = main ? 5 : 4, inner = arch({ w: l.w, h: l.h + l.y }, 8), ring = (i: number) => wider(inner, out * (1 - i / n), -0.4), depth = main ? 1.5 : 1.15, spring = l.h + l.y - gothicTop(l.w, 0.95), lintel = main ? 3.85 : 3.2;
  m.trim(g, jambs(ring(0)).slice(0, -1), HOOD, TRIM);
  for (let i = 0; i < n; i++) {
    const z0 = -depth * i / n, z1 = -depth * (i + 1) / n, a = ring(i), b = ring(i + 1), w = l.w / 2 + out * (1 - (i + 1) / n);
    m.reveal(g, a, z0, z1, TRIM); m.wall(g, a, [b], TRIM, z1);
    m.fine(() => {
      m.trim(tr(g, 0, 0, z1), jambs(b).slice(0, -1).filter(([, y]) => y > spring - 0.01), ROLL, TRIM);
      for (const e of [-1, 1]) { // sloupek s patkou a listovou hlavicí v koutě ústupku
        const p = (y: number) => V(e * (w + 0.13), y, z1 + 0.12).applyMatrix4(g), q = p(0);
        m.rod(p(1.25), p(spring - 0.42), 0.085, TRIM, 8); m.loft(q.x, q.z, [[0.16, 0.95], [0.16, 1.1], [0.1, 1.25]], 8, TRIM); m.loft(q.x, q.z, [[0.09, spring - 0.45], [0.12, spring - 0.36], [0.17, spring - 0.08], [0.2, spring - 0.06], [0.2, spring + 0.04]], 8, DARK);
        for (const t of [-0.7, 0.7]) leaf(m, g.clone().multiply(at(e * (w + 0.13), spring - 0.42, z1 + 0.18, t)), 0.16, 0.34, 0.12, DARK);
      }
    });
  }
  // podnož ostění a stupeň
  for (const e of [-1, 1]) block(m, g, e > 0 ? l.w / 2 : -l.w / 2 - out, e > 0 ? l.w / 2 + out : -l.w / 2, -0.4, 0.92, -depth, -depth * 0.55, TRIM);
  block(m, g, -l.w / 2 - out, l.w / 2 + out, -0.6, 0.16, -depth, 0.45, TRIM); block(m, g, -l.w / 2 - out * 0.7, l.w / 2 + out * 0.7, 0.1, l.y, -depth, -0.1, TRIM);
  m.reveal(g, inner, -depth, -depth - 0.12, TRIM);
  const b = -depth, t = inner.map(([a, y]) => [a, Math.max(y, lintel)] as P2);
  m.panel(g, slab(l.w, -0.1, lintel), b - 0.12, DOOR); m.panel(g, t, b - 0.05, main ? TRIM : BLUE); block(m, g, -l.w / 2, l.w / 2, lintel - 0.16, lintel + 0.08, b - 0.12, b + 0.06, TRIM);
  m.fine(() => {
    // dveře: rám, střední klapačka a kosočtverečné pobití s barevnými štítky
    for (const q of [slab(0.1, l.y, lintel - 0.16), shift(slab(0.1, l.y, lintel - 0.16), l.w / 2 - 0.05, 0), shift(slab(0.1, l.y, lintel - 0.16), 0.05 - l.w / 2, 0)]) m.plate(g, q, [], b - 0.12, b - 0.06, WOOD);
    const cols = 6, rows = Math.round((lintel - l.y) / (l.w / cols)), dx = l.w / cols, dy = (lintel - 0.2 - l.y) / rows;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { const cx = -l.w / 2 + (i + 0.5) * dx, cy = l.y + (j + 0.5) * dy, r = dx * 0.3; m.panel(g, [[cx, cy - r], [cx + r, cy], [cx, cy + r], [cx - r, cy]], b - 0.1, { ...OCHRE, color: main ? ['#8f7650', '#7e4540', '#6f7a83'][(i + j) % 3] : '#7e909c' }); }
    const c = tr(g, 0, lintel, b);
    if (main) { // reliéf Posledního soudu jen naznačen řadami postav pod obloučky
      for (const [y, k, h] of [[0.12, 9, 0.62], [0.95, 5, 0.6], [1.65, 1, 0.6]] as const) for (let i = 0; i < k; i++) { const xx = (i - (k - 1) / 2) * 0.21, p = V(xx, y, 0.02).applyMatrix4(c); m.loft(p.x, p.z, [[0.075, lintel + y], [0.09, lintel + y + h * 0.3], [0.1, lintel + y + h * 0.62], [0.03, lintel + y + h * 0.78]], 6, TRIM); m.ball(p.x, lintel + y + h * 0.88, p.z, 0.055, TRIM, 6); }
      for (const y of [0.82, 1.56]) block(m, c, -l.w / 2, l.w / 2, y, y + 0.08, -0.05, 0.06, TRIM);
    } else { // mozaika: zlatý srdčitý ornament na modrém poli, dole žlutočervený pás
      m.panel(c, slab(l.w, 0.08, 0.55), 0.0, { ...OCHRE, color: '#b9745a' }); m.panel(c, ellipse(0, 1.12, 0.52, 0.5, 20), 0.0, { ...GOLD, metal: 0.6 });
      for (const e of [-1, 1]) m.trim(c, ellipse(e * 0.2, 1.08, 0.17, 0.2, 12), [[-0.025, 0.02], [0, 0.04], [0.025, 0.02]], { ...OCHRE, color: '#7a5a2a' }, true);
    }
  });
  return shift(ring(0), x, 0);
}

function tower(m: Mason, cz: number): void {
  const side = Math.sign(cz), plan = rect(TOWER_X, cz, HX * 2, HZ * 2), x0 = TOWER_X - HX, x1 = TOWER_X + HX, z0 = cz - HZ, z1 = cz + HZ;
  faces(x0, x1, z0, z1).forEach(({ m: f, w }, i) => {
    // strany 0 k jihu, 1 k lodi, 2 k severu, 3 průčelí
    const west = i === 3, outer = i === (side > 0 ? 0 : 2), inner = i === (side > 0 ? 2 : 0), holes: P2[][] = [];
    for (const e of [-1, 1]) holes.push(belfry(m, f, e * 1.08));
    if (!inner) {
      const l = i === 1 ? { ...OPEN.blind, h: 3, y: 24.1 } : OPEN.blind;
      for (const k of [-1, 0, 1]) {
        const p = arch(l, 6), g = tr(f, k * 1.27, l.y);
        holes.push(recess(m, f, k * 1.27, l.y, p, 0.28, STONE));
        m.trim(g, jambs(p).slice(0, -1).filter(([, y]) => y > l.h - gothicTop(l.w, 0.95) - 0.01), [[-0.04, 0], [-0.04, 0.05], [0.06, 0.07], [0.1, 0]], TRIM);
      }
      for (const k of [-0.5, 0.5]) { // přípory mezi oblouky na konzolkách
        const q = V(k * 1.27, 0, 0.03).applyMatrix4(f), t = l.y + l.h - gothicTop(l.w, 0.95);
        m.fine(() => { m.rod(V(q.x, l.y - 0.1, q.z), V(q.x, t - 0.3, q.z), 0.085, TRIM, 8); m.loft(q.x, q.z, [[0.02, l.y - 0.65], [0.14, l.y - 0.2], [0.16, l.y - 0.08]], 8, DARK); m.loft(q.x, q.z, [[0.09, t - 0.35], [0.18, t - 0.04], [0.19, t + 0.06]], 8, DARK); });
      }
    }
    if (west || outer) slit(m, tr(f, 0, 0, -0.28), OPEN.slit.y, OPEN.slit.w, OPEN.slit.h);
    if (west) {
      for (const l of [OPEN.slitLow, OPEN.slitHigh]) holes.push(window(m, f, 0, l.y, l.w, l.h - gothicTop(l.w, 0.95), TRIM, { depth: 0.55, splay: 0.24, lights: 1, bars: 5, trim: [[-0.01, 0], [-0.01, 0.05], [0.05, 0.05], [0.08, 0]] }));
      holes.push(portal(m, f, 0, OPEN.side, SPLAY.side, false));
      m.wall(f, slab(w, -m.under, Y.top - 0.8), holes, STONE);
    } else m.wall(f, slab(w, i === 1 ? 9 : -m.under, Y.top - 0.8), holes, STONE);
    if (west || outer) for (const e of [-1, 1]) buttress(m, f, e * (w / 2 - 0.62), west ? -m.under : ANNEX_Y.eave, west ? STEPS : STEPS.slice(2), STONE, DARK);
    corbels(m, f, w, Y.top - 1.25, 13, 0.3, 0.42, TRIM);
    m.fine(() => gargoyle(m, tr(f, w / 2 - 0.25, Y.top - 0.5, 0.35), 0.9, DARK));
  });
  // vodorovné římsy, dole jen mimo portál
  for (const y of [Y.string2, Y.string3]) m.course(plan, STRING, y, TRIM);
  m.course([[x1, z0], [x0, z0], [x0, z1], [x1, z1]].reverse() as P2[], STRING, Y.string1, TRIM, false);
  m.course(plan, [[0, -0.95], [0.08, -0.9], [0.08, -0.72], [0.02, -0.66]], Y.top - 0.35, TRIM);
  m.course(plan, [[0, -0.5], [0.3, -0.42], [0.34, -0.3], [0.42, -0.24], [0.48, -0.1], [0.46, 0], [0.1, 0.16]], Y.top - 0.35, DARK);
  helm(m, cz);
}

/** úzké okno s olovnatým sklem v ploché stěně (bez otvoru ve zdi) */
function slit(m: Mason, f: THREE.Matrix4, y: number, w: number, h: number): void {
  m.panel(f, shift(slab(w, 0, h), 0, y), 0.012, GLASS);
  m.trim(f, shift(slab(w, 0, h), 0, y), [[0, 0], [0, 0.07], [0.09, 0.07], [0.12, 0]], TRIM, true);
}

/** okno zvonice: dvojí ústupek, žaluzie a prkna v záklenku */
function belfry(m: Mason, f: THREE.Matrix4, x: number): P2[] {
  const l = OPEN.bell, o = arch(l, 8), g = tr(f, x, l.y), out = wider(o, 0.4, -0.12), mid = wider(o, 0.19, -0.06), hs = l.h - gothicTop(l.w, 0.95);
  m.reveal(g, out, 0, -0.26, TRIM); m.wall(g, out, [mid], TRIM, -0.26); m.reveal(g, mid, -0.26, -0.5, TRIM); m.wall(g, mid, [o], TRIM, -0.5); m.reveal(g, o, -0.5, -0.75, TRIM);
  m.trim(g, jambs(out).slice(0, -1).filter(([, y]) => y > hs - 0.01), HOOD, TRIM);
  const cut = hs - 0.2; m.panel(g, slab(l.w, 0, cut), -0.7, LOUVRE); m.panel(g, o.map(([a, b]) => [a, Math.max(b, cut)] as P2), -0.7, WOOD);
  m.fine(() => {
    for (const q of [slab(0.09, 0, l.h - 0.2), slab(l.w, cut - 0.06, cut + 0.07), slab(l.w, cut * 0.5 - 0.05, cut * 0.5 + 0.05), shift(slab(0.07, 0, cut), 0.035 - l.w / 2, 0), shift(slab(0.07, 0, cut), l.w / 2 - 0.035, 0)]) { m.panel(g, q, -0.6, WOOD); m.reveal(g, q, -0.7, -0.6, WOOD); }
    for (const e of [-1, 1]) { const p = (y: number) => V(e * (l.w / 2 + 0.29), y, -0.16).applyMatrix4(g), q = p(0); m.rod(p(0.2), p(hs - 0.25), 0.07, TRIM, 7); m.loft(q.x, q.z, [[0.07, l.y + hs - 0.3], [0.15, l.y + hs - 0.02], [0.16, l.y + hs + 0.05]], 8, DARK); }
  });
  return shift(out, x, l.y);
}

/** osmiboká prolamovaná helmice: buben, dvě patra otvorů, plná špice s prstencem a kamennou kytkou, čtyři nárožní fiály */
function helm(m: Mason, cz: number): void {
  const x = TOWER_X, ct = Math.cos(Math.PI / 8), r = 2.5 / ct, y0 = Y.drum, top = Y.tip, tip = 0.34, sn = Math.sin(Math.PI / 8);
  m.loft(x, cz, [[(HX + 0.1) * Math.SQRT2, Y.top - 0.25], [3.05 * Math.SQRT2, Y.top + 1.15], [0, Y.top + 1.2]], 4, STONE, Math.PI / 4);
  m.prism(ngon(x, cz, r + 0.12, 8), Y.top + 0.9, y0 - 0.15, STONE, true);
  m.course(ngon(x, cz, r + 0.12, 8), [[0, -0.3], [0.1, -0.2], [0.18, -0.05], [0.16, 0.05], [-0.15, 0.2]], y0, TRIM);
  const rad = (y: number) => r + (tip - r) * (y - y0) / (top - y0);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, tilt = Math.atan2((r - tip) * ct, top - y0), L = Math.hypot((r - tip) * ct, top - y0), len = (y: number) => (y - y0) / (top - y0) * L;
    const f = at(x, y0, cz, a).multiply(at(0, 0, r * ct)).multiply(new THREE.Matrix4().makeRotationX(-tilt)), half = (y: number) => rad(y) * sn;
    const tier = (a0: number, a1: number, k: number): P2[] => { const w = half(a1) * 2 * k, h = len(a1) - len(a0); return shift(gothicArch(w, h - gothicTop(w, 1), 1, 4), 0, len(a0)); };
    const low = tier(y0 + 0.35, Y.lower - 0.5, 0.86), high = tier(Y.lower + 0.75, Y.upper, 0.78);
    m.plate(f, [[-half(y0), 0], [half(y0), 0], [half(top), L], [-half(top), L]], [low, high], -0.22, 0, STONE, true);
    // příčka a štítek nad spodním otvorem
    const w = half(Y.lower - 0.5), b = tr(f, 0, 0, 0.02), mid = (len(y0 + 0.35) + len(Y.lower - 0.5)) * 0.42, s = low[1][0] * 1.0;
    m.plate(tr(f, 0, 0, -0.03), [[-s, mid - 0.13], [s, mid - 0.13], [s, mid + 0.13], [-s, mid + 0.13]], [], -0.16, 0, TRIM, true);
    m.fine(() => {
      const t = len(Y.lower - 0.5); m.trim(b, [[w * 1.08, t - w * 1.7], [0, t + w * 0.75], [-w * 1.08, t - w * 1.7]], [[0, 0], [0, 0.17], [0.1, 0.17], [0.13, 0]], TRIM); m.crocket(tr(b, 0, t + w * 0.9, 0.1), 0.34, DARK);
      m.trim(b, jambs(shift(high, 0, 0)).slice(0, -1), [[0, 0], [0, 0.07], [0.06, 0.07], [0.09, 0]], TRIM);
    });
    // žebro na hraně s kraby
    const c = a + Math.PI / 8, P = (y: number, d = 0) => V(x + Math.sin(c) * (rad(y) + d), y, cz + Math.cos(c) * (rad(y) + d));
    m.rod(P(y0), P(top), 0.15, DARK, 6, 0.09);
    m.fine(() => { const lean = Math.atan2(r - tip, top - y0); for (let k = 0; k < 15; k++) { const y = y0 + (top - y0) * (k + 0.6) / 15.4, p = P(y, 0.08); m.crocket(at(p.x, p.y, p.z, c).multiply(new THREE.Matrix4().makeRotationX(-lean)), 0.46 - 0.012 * k, DARK); } });
  }
  for (const y of [Y.lower, Y.upper + 0.45]) m.course(ngon(x, cz, rad(y) - 0.02, 8), [[0, -0.2], [0.14, -0.1], [0.17, 0.04], [0, 0.18]], y, DARK);
  // neprůhledné dno a plná špice s prstencem
  m.loft(x, cz, [[tip * 1.1, top - 0.25], [tip * 1.9, top], [tip * 1.9, top + 0.16], [tip * 0.9, top + 0.34], [tip * 0.62, top + 1.3]], 8, DARK);
  flower(m, x, cz, top + 1.2, Y.cross, DARK);
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const px = x + sx * 2.92, pz = cz + sz * 2.66;
    m.loft(px, pz, [[1.02, Y.top + 0.1], [0.78, Y.top + 1.5], [0.7, y0 - 0.35]], 4, STONE, Math.PI / 4);
    m.pinnacle(px, pz, y0 - 0.55, 0.86, 3.5, DARK, 0.28, 0, 5);
    // spojka fiály s bubnem
    m.box(x + sx * 2.3, cz + sz * 2.1, 0.5, 1.6, Y.top + 0.6, y0 - 0.5, STONE, Math.atan2(sx, sz));
  }
}

/** kamenná křížová kytka: dřík, čtyři listová ramena a poupě */
function flower(m: Mason, x: number, z: number, y: number, top: number, s: Stone): void {
  const h = top - y, a = y + h * 0.42;
  m.box(x, z, h * 0.12, h * 0.12, y - 0.2, top - h * 0.12, s); for (const yaw of [0, Math.PI / 2]) m.box(x, z, h * 0.62, h * 0.13, a, a + h * 0.16, s, yaw);
  m.far(() => m.loft(x, z, [[h * 0.1, top - h * 0.3], [h * 0.16, top - h * 0.12], [0.01, top]], 4, s));
  m.fine(() => {
    for (let i = 0; i < 4; i++) { const f = at(x, a + h * 0.08, z, i * Math.PI / 2); for (const t of [-0.9, 0, 0.9]) m.crocket(tr(f, 0, 0, h * 0.27).multiply(new THREE.Matrix4().makeRotationX(t)), h * 0.24, s); m.crocket(tr(f, 0, h * 0.28, 0), h * 0.26, s); m.crocket(tr(f, 0, -h * 0.26, 0.02), h * 0.16, s); }
    m.ball(x, top - h * 0.1, z, h * 0.09, s, 8, 1.1);
  });
}

function front(m: Mason, st: Statues): void {
  const f = at(FRONT, 0, AXIS, -Math.PI / 2), a = GABLE.half, w = OPEN.window, o = arch(w, 12), g = tr(f, 0, w.y), holes: P2[][] = [portal(m, f, 0, OPEN.main, SPLAY.main, true)];
  // velké okno: tři ústupky, šikmý parapet, kružba s růžicí
  const p = [0.72, 0.46, 0.22, 0].map((d) => (d ? wider(o, d, -d * 0.5) : o));
  for (let i = 0; i < 3; i++) { m.reveal(g, p[i], -0.25 * i, -0.25 * (i + 1), TRIM); m.wall(g, p[i], [p[i + 1]], TRIM, -0.25 * (i + 1)); m.fine(() => m.trim(tr(g, 0, 0, -0.25 * (i + 1)), jambs(p[i + 1]).slice(0, -1), ROLL, TRIM)); }
  m.reveal(g, o, -0.75, -1.1, TRIM); m.panel(g, o, -1.05, GLASS); holes.push(shift(p[0], 0, w.y)); m.trim(g, jambs(p[0]).slice(0, -1).filter(([, y]) => y > 3.8), HOOD, TRIM);
  m.trim(g, [[-w.w / 2 - 0.95, -0.36], [w.w / 2 + 0.95, -0.36]], [[0, -0.7], [0.05, 0.1], [0.16, 0.14], [0.24, 0.02], [0.24, 0]], DARK);
  rose(m, tr(g, 0, 0, -0.88), o, w.w);
  // štít: výklenky se sochami nad římsou
  NICHES.forEach(([z, y, h], i) => {
    const l = { w: 1.02, h }, q = arch(l, 6), c = tr(f, z, y);
    holes.push(recess(m, f, z, y, q, 0.42, STONE)); m.trim(c, jambs(q).slice(0, -1), [[0, 0], [0, 0.07], [0.08, 0.1], [0.13, 0]], TRIM);
    const s = i === 2 ? 2.15 : i % 2 ? 1.85 : 1.6, foot = h > 3 ? 0.75 : 0.35, b = V(z, 0, -0.08).applyMatrix4(f);
    m.loft(b.x, b.z, [[0.04, y + foot - 0.7], [0.12, y + foot - 0.5], [0.32, y + foot - 0.12], [0.36, y + foot]], 8, TRIM); m.prism(ngon(b.x, b.z, 0.36, 8), y + foot - 0.02, y + foot, TRIM);
    const id = ['andel', 'josef', 'salvator', 'juda', 'andel-stit'][i], face = scaled(tr(c, 0, foot, -0.08), s / 1.85);
    if (st.has(id)) { m.fine(() => place(m, st, id, face, FIGURE)); if (st.has(`${id}~`)) m.far(() => place(m, st, `${id}~`, face, FIGURE)); }
    if (h > 3) m.fine(() => { // baldachýn s věžičkou
      const t = foot + s + 0.12; for (let k = 0; k < 6; k++) m.plate(c.clone().multiply(at(0, t, -0.08, k * Math.PI / 3)).multiply(at(0, 0, 0.3)), [[-0.17, 0], [0.17, 0], [0.17, 0.22], [0, 0.5], [-0.17, 0.22]], [shift(gothicArch(0.25, 0.02, 0.9, 4), 0, 0.001)], -0.04, 0.03, TRIM, true);
      const u = V(z, 0, -0.08).applyMatrix4(f); m.prism(ngon(u.x, u.z, 0.31, 6), y + t + 0.2, y + t + 0.28, TRIM, true, true); m.pinnacle(u.x, u.z, y + t + 0.28, 0.24, Math.min(1.5, h - t + 0.55), DARK, 0.3, 0, 4);
    });
  });
  { const l = arch({ w: 1.15, h: 2.1 }, 6); holes.push(recess(m, f, 0, 25.75, l, 0.16, TRIM)); m.trim(tr(f, 0, 25.75), jambs(l).slice(0, -1), [[0, 0], [0, 0.06], [0.08, 0.08], [0.12, 0]], TRIM); }
  m.wall(f, [[-a, -m.under], [a, -m.under], [a, GABLE.foot], [0, GABLE.top], [-a, GABLE.foot]], holes, STONE);
  // rub štítu nad střechou, koruna s kraby a kytka
  m.wall(at(FRONT + 0.6, 0, AXIS, Math.PI / 2), [[-a, NAVE.eave], [a, NAVE.eave], [a, GABLE.foot], [0, GABLE.top], [-a, GABLE.foot]], [], STONE);
  m.trim(f, [[a + 0.05, GABLE.foot - 0.35], [0, GABLE.top + 0.12], [-a - 0.05, GABLE.foot - 0.35]], [[-0.1, -0.02], [-0.02, 0.14], [0.12, 0.2], [0.24, 0.12], [0.26, 0], [0.26, -0.68], [0, -0.7]], DARK);
  const slope = Math.atan2(a, GABLE.top - GABLE.foot);
  m.fine(() => { for (const e of [-1, 1]) for (let k = 0; k < 11; k++) { const t = (k + 0.5) / 11.3; m.crocket(tr(f, e * (a * (1 - t) + 0.3), GABLE.foot - 0.1 + (GABLE.top - GABLE.foot) * t, -0.12).multiply(new THREE.Matrix4().makeRotationZ(e * slope)).multiply(at(0, 0, 0, e * Math.PI / 2)), 0.44, DARK); } });
  flower(m, FRONT + 0.3, AXIS, GABLE.top + 0.15, GABLE.finial, DARK);
  // drobné zlaté křížky ve zdivu štítu
  m.fine(() => { for (const [x, y] of [[-1.45, 25.3], [1.45, 25.3], [-3.05, 22.3], [3.05, 22.3], [0, 28 - 0.05]]) for (const q of [slab(0.07, y - 0.2, y + 0.2), slab(0.3, y - 0.03, y + 0.05)]) m.plate(tr(f, x, 0, 0), q, [], 0, 0.03, GOLD); });
  // římsy a po stranách okna mozaikové čtyřlisty, nad portálem štíty
  const line = (y: number, x0: number, x1: number) => m.trim(tr(f, 0, y), [[x0, 0], [x1, 0]], [[-0.22, 0], [-0.16, 0.08], [-0.02, 0.13], [0.02, 0.2], [0.08, 0.2], [0.26, 0]], TRIM);
  line(Y.string2, -a, a); line(Y.naveString, -a, a);
  for (const e of [-1, 1]) {
    const c = tr(f, e * 2.95, 16.35); m.panel(c, foil(0, 0, 0.82, 4, 7), 0.02, { ...GOLD, metal: 0.5 }); m.trim(c, foil(0, 0, 0.82, 4, 7), [[-0.02, 0], [-0.02, 0.1], [0.08, 0.1], [0.12, 0]], TRIM, true);
    m.fine(() => { m.panel(c, ellipse(0, 0.18, 0.2, 0.24, 14), 0.035, { ...OCHRE, color: '#c79a7c' }); m.panel(c, [[-0.42, -0.6], [0.42, -0.6], [0.3, -0.12], [0, 0], [-0.3, -0.12]], 0.03, { ...OCHRE, color: e < 0 ? '#7c3f3c' : '#7d8a93' }); m.trim(c, ellipse(0, 0.2, 0.33, 0.35, 18), [[-0.02, 0.03], [0.02, 0.03]], { ...OCHRE, color: '#8a6a2c' }, true); shield(m, tr(f, e * 3.05, 7.45), 0.62, e < 0 ? '#c9b98f' : '#a7b0b8', '#6d6a63', e < 0 ? 3 : 2); });
  }
}

/** kružba: čtyři lancety a růžice s osmi listy kolem středu */
function rose(m: Mason, g: THREE.Matrix4, o: P2[], w: number): void {
  const n = 4, t = 0.12, cw = (w - t * (n + 1)) / n, holes: P2[][] = [], y = 3.55, c = 5.0, R = 1.06;
  for (let i = 0; i < n; i++) holes.push(shift(gothicArch(cw, y - (i % 3 ? 0.35 : 0.1), 0.95, 5), -w / 2 + t + cw / 2 + i * (cw + t), 0));
  for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4; holes.push(foil(Math.cos(a) * R * 0.64, c + Math.sin(a) * R * 0.64, R * 0.24, 3, 4, a)); }
  holes.push(foil(0, c, R * 0.3, 6, 4), foil(0, c + R + 0.33, 0.17, 3, 4));
  m.fine(() => {
    m.plate(g, o, holes, -0.09, 0.09, TRIM); m.trim(g, ellipse(0, c, R, R, 28), [[-0.07, 0.08], [0, 0.18], [0.07, 0.08]], TRIM, true); m.trim(g, ellipse(0, c, R * 0.36, R * 0.36, 18), [[-0.04, 0.08], [0, 0.15], [0.04, 0.08]], TRIM, true);
    for (let k = 1; k < 7; k++) m.rod(V(-w / 2, y * k / 7, -0.12).applyMatrix4(g), V(w / 2, y * k / 7, -0.12).applyMatrix4(g), 0.02, DARK, 5);
  });
  m.far(() => { for (let i = 1; i < n; i++) block(m, g, -w / 2 + i * (cw + t), -w / 2 + i * (cw + t) + t, 0, y, -0.05, 0.05, TRIM); m.trim(g, ellipse(0, c, R, R, 14), [[-0.1, 0.05], [0.1, 0.05]], TRIM, true); });
}

/** stěna lodi: nad střechou boční lodi začíná v 8 m, za jejím koncem od země; `e` je směr k závěru */
const low = (e: number, cut: number, h: number, top: number, u = -4): P2[] => {
  const p: P2[] = [[-e * h, 8], [cut, 8], [cut, u], [e * h, u], [e * h, top], [-e * h, top]];
  return e > 0 ? p : p.reverse();
};

function nave(m: Mason): void {
  const eave = NAVE.eave, frieze = eave - 0.45, w = OPEN.choir, hs = w.h - gothicTop(w.w, 0.95);
  for (let i = 0; i < 5; i++) {
    const long = i === 0 || i === 4, { m: f, w: len } = between(WALLS[i], WALLS[i + 1]), mid = (WALLS[i][0] + WALLS[i + 1][0]) / 2, x = long ? (21.2 - mid) * (i ? -1 : 1) : 0, holes: P2[][] = [];
    holes.push(window(m, f, x, w.y, w.w, hs, DRESS, { depth: 0.6, splay: 0.28, lights: 2, bars: 9, trim: [[0, 0], [0, 0.05], [0.12, 0.05], [0.14, 0]] }));
    // větrací okulus pod střechou po stranách každého okna
    for (const e of [-1, 1]) holes.push(recess(m, f, x + e * Math.min(1.25, len / 2 - 0.6), eave - 1.15, ellipse(0, 0, 0.17, 0.17, 10), 0.35, { color: '#26221d', kind: KIND.paint }, DRESS));
    m.wall(f, long ? low(i ? -1 : 1, (15.6 - mid) * (i ? -1 : 1), len / 2, frieze) : slab(len, -m.under, frieze), holes, PLASTER);
  }
  const back = [...WALLS].reverse() as P2[];
  m.course(back, [[0, -0.5], [0.06, -0.44], [0.1, -0.24], [0.28, -0.14], [0.42, -0.02], [0.44, 0.06], [0.3, 0.1]], eave, DRESS, false);
  m.course([[18.8, WALLS[5][1]], ...back.slice(1, 5), [16.2, WALLS[0][1]]], [[0.2, -m.under], [0.2, 1], [0, 1.25]], 0, DRESS, false);
  // opěráky na rozích závěru: strmé štítové hlavy z břidlice
  for (const p of WALLS.slice(1, 5)) { const l = Math.hypot(p[0] - 20, p[1] - AXIS), f = at(p[0], 0, p[1], Math.atan2((p[0] - 20) / l, (p[1] - AXIS) / l)).multiply(at(0, 0, -0.25)); buttress(m, f, 0, -m.under, [[9.6, 1.95, 0.95], [16.2, 1.4, 0.88]], { ...DRESS, color: '#b8a98c' }, ROOF); }
  // střecha s měděnými nárožími a hřebenem
  const A = V(FRONT + 0.3, NAVE.ridge, NAVE.z), B = V(NAVE.end, NAVE.ridge, NAVE.z), e = EAVES.map(([x, z]) => V(x, eave + 0.05, z));
  m.quad(e[0], e[1], B, A, ROOF); m.quad(e[4], e[5], A, B, ROOF); for (let i = 1; i < 4; i++) m.tri(e[i], e[i + 1], B, ROOF);
  for (let i = 1; i < 5; i++) m.rod(e[i], B, 0.075, GREEN, 6); m.rod(A, B, 0.12, GREEN, 6);
  m.course([...EAVES].reverse() as P2[], [[0.02, -0.12], [0.16, -0.08], [0.2, 0.04], [0.12, 0.06]], eave, GREEN, false);
  m.fine(() => { for (let x = FRONT + 1.2; x < NAVE.end - 1; x += 0.55) { m.box(x, NAVE.z, 0.05, 0.05, NAVE.ridge + 0.1, NAVE.ridge + 0.36, GREEN); m.ball(x, NAVE.ridge + 0.4, NAVE.z, 0.055, GREEN, 6); } });
  for (const x of DORMERS) for (const side of [1, -1]) {
    let z: number = NAVE.z; while (roofY(z) > DORMER_Y + 0.3) z += side * 0.05;
    const f = at(x, DORMER_Y, z, side > 0 ? 0 : Math.PI);
    block(m, f, -0.36, 0.36, -0.5, 1, -0.9, 0.12, GREEN); m.panel(f, shift(slab(0.34, 0, 0.55), 0, 0.2), 0.125, { color: '#17181a', kind: KIND.paint }); m.trim(f, shift(slab(0.34, 0, 0.55), 0, 0.2), [[0, 0.12], [0, 0.17], [0.07, 0.17], [0.09, 0.12]], GREEN, true);
    m.course(rect(x, z - side * 0.38, 0.72, 1), [[0, -0.05], [0.1, 0.02], [0.12, 0.08], [0, 0.12]], DORMER_Y + 1, GREEN);
    m.loft(x, z - side * 0.38, [[0.62, DORMER_Y + 1.05], [0.3, DORMER_Y + 1.7], [0.05, DORMER_Y + 3.3]], 4, GREEN, Math.PI / 4); m.ball(x, DORMER_Y + 3.45, z - side * 0.38, 0.11, GOLD, 10); m.rod(V(x, DORMER_Y + 3.4, z - side * 0.38), V(x, DORMER_Y + 4.1, z - side * 0.38), 0.02, GOLD, 5);
  }
}

type Aisle = { side: number; z: number; in: number; x0: number; x1: number; eave: number; top: number };
function aisle(m: Mason, { side, z, in: zi, x0, x1, eave, top }: Aisle, xs: number[]): void {
  const w = z - side * 0.38, xe = x1 - 0.4, l = OPEN.aisle, len = xe - x0, cx = (x0 + xe) / 2, f = at(cx, 0, w, side > 0 ? 0 : Math.PI), holes: P2[][] = [];
  for (const x of xs) holes.push(window(m, f, side * (x - cx), l.y, l.w, l.h - gothicTop(l.w, 0.95), DRESS, { depth: 0.55, splay: 0.26, lights: 3, bars: 6, trim: [[0, 0], [0, 0.05], [0.14, 0.05], [0.16, 0]] }));
  m.wall(f, slab(len, -m.under, eave - 0.3), holes, PLASTER);
  const line: P2[] = side > 0 ? [[xe, w], [x0, w]] : [[x0, w], [xe, w]];
  m.course(line, [[0, -0.45], [0.06, -0.4], [0.1, -0.24], [0.26, -0.14], [0.36, 0], [0.3, 0.05]], eave, DRESS, false); m.course(line, [[0.14, -m.under], [0.14, 0.95], [0, 1.15]], 0, DRESS, false);
  const a = V(x0, eave, z), b = V(xe, eave, z), c = V(xe, top, zi), d = V(x0, top, zi); if (side > 0) m.quad(a, b, c, d, ROOF); else m.quad(b, a, d, c, ROOF);
  m.rod(V(x0, eave - 0.02, z + side * 0.06), V(xe, eave - 0.02, z + side * 0.06), 0.085, GREEN, 8);
  // východní zeď s dvojicí lancet a šikmou korunou
  const g = at(xe, 0, (w + zi) / 2, Math.PI / 2), h = Math.abs(w - zi) / 2, s = -side, e = OPEN.end, hole: P2[][] = [];
  for (const k of [-0.32, 0.32]) hole.push(window(m, g, k * h * 1.2, e.y, e.w, e.h - gothicTop(e.w, 0.95), DRESS, { depth: 0.5, splay: 0.22, lights: 1, bars: 5, trim: [[0, 0], [0, 0.05], [0.1, 0.05], [0.12, 0]] }));
  const crown: P2[] = [[-h, -m.under], [h, -m.under], [h, s < 0 ? top + 0.3 : eave + 0.3], [-h, s < 0 ? eave + 0.3 : top + 0.3]]; crown.splice(2, 2, [h, side < 0 ? eave + 0.3 : top + 0.3], [-h, side < 0 ? top + 0.3 : eave + 0.3]);
  m.wall(g, crown, hole, PLASTER);
  m.trim(g, [crown[2], crown[3]], [[-0.12, 0], [-0.08, 0.08], [0.02, 0.12], [0.12, 0.1], [0.12, -0.45], [-0.2, -0.45]], DRESS);
  // dešťové svody, komínek a vikýřek
  m.fine(() => { for (const x of [8.9, -8.8]) { m.rod(V(x, 0, w + side * 0.1), V(x, eave - 0.2, w + side * 0.1), 0.055, GREEN, 6); m.box(x, w + side * 0.12, 0.3, 0.24, eave - 0.6, eave - 0.3, GREEN); } });
  const slope = (top - eave) / Math.abs(z - zi), vz = z - side * 3.1, vy = eave + 3.1 * slope, v = at(9.8, vy, vz + side * 0.5, side > 0 ? 0 : Math.PI);
  m.tri(V(-0.5, -0.4, 0).applyMatrix4(v), V(0.5, -0.4, 0).applyMatrix4(v), V(0, 0.5, 0).applyMatrix4(v), GREEN);
  for (const q of [-1, 1]) { const t = [V(q * 0.62, -0.45, 0.1), V(0, 0.62, 0.1), V(0, 0.62, -1.2)].map((n) => n.applyMatrix4(v)); if (q > 0) m.tri(t[0], t[2], t[1], GREEN); else m.tri(t[0], t[1], t[2], GREEN); }
  if (side < 0) stair(m);
}

/** schodišťová přístavba severní lodi */
function stair(m: Mason): void {
  for (let i = 0; i + 1 < STAIR.length; i++) { const { m: f, w } = between(STAIR[i + 1], STAIR[i]); const o = w > 1.5 ? [window(m, f, 0, 5, 0.5, 1.6, DRESS, { depth: 0.4, splay: 0.16, bars: 3 })] : []; m.wall(f, slab(w, -m.under, 11.1), o, PLASTER); }
  const c = V(12.43, 14.4, -13.3), p = STAIR.map(([x, z]) => { const l = Math.hypot(x - 12.43, z + 13.3); return V(x + (x - 12.43) / l * 0.25, 11.1, z + (z + 13.3) / l * 0.25); });
  for (let i = 0; i + 1 < p.length; i++) { m.tri(p[i], c, p[i + 1], ROOF); m.rod(p[i], c, 0.05, GREEN, 5); }
  m.course([...STAIR] as P2[], [[0, -0.4], [0.08, -0.3], [0.24, -0.08], [0.26, 0.02], [0.1, 0.05]], 11.1, DRESS, false);
}

/** kamenný přístavek po straně věže s pultovou střechou */
function annex(m: Mason, { side, z, in: zi, x0, x1 }: { side: number; z: number; in: number; x0: number; x1: number }): void {
  const { eave, top } = ANNEX_Y, f = at((x0 + x1) / 2, 0, z, side > 0 ? 0 : Math.PI), w = x1 - x0, h = Math.abs(z - zi) / 2, l = OPEN.slitLow;
  m.wall(f, slab(w, -m.under, eave), [window(m, f, 0, 6, l.w, l.h - gothicTop(l.w, 0.95), TRIM, { depth: 0.5, splay: 0.22, lights: 1, bars: 4, trim: HOOD })], STONE);
  for (const [x, yaw] of [[x0, -Math.PI / 2], [x1, Math.PI / 2]]) { // čelo a zadní stěna se šikmou korunou
    const g = at(x, 0, (z + zi) / 2, yaw), out = (yaw < 0 ? 1 : -1) * side, y = (e: number) => (e === out ? eave : top) + 0.3;
    m.wall(g, [[-h, -m.under], [h, -m.under], [h, y(1)], [-h, y(-1)]], [], STONE); m.trim(g, [[h, y(1)], [-h, y(-1)]], [[-0.14, 0], [-0.08, 0.08], [0.02, 0.13], [0.14, 0.1], [0.14, -0.4], [-0.1, -0.4]], DARK);
  }
  const p: P2[] = side > 0 ? [[x1, zi], [x1, z], [x0, z], [x0, zi]] : [[x0, zi], [x0, z], [x1, z], [x1, zi]];
  for (const y of [Y.string1, eave - 0.05]) m.course(p, STRING, y, TRIM, false); m.course(p, [[0.24, -m.under], [0.24, Y.plinth - 0.2], [0, Y.plinth + 0.1]], 0, TRIM, false);
  const a = V(x0, eave, z), b = V(x1, eave, z), c = V(x1, top, zi), d = V(x0, top, zi); if (side > 0) m.quad(a, b, c, d, ROOF); else m.quad(b, a, d, c, ROOF);
}

/** měděný sanktusník: hranol, prolamovaná lucerna se štítky, štíhlá helmice s kraby, zlatá makovice a kříž */
function fleche(m: Mason): void {
  const { x, z, r, foot, lantern: y0, roof: y1, tip, cross } = FLECHE;
  m.prism(ngon(x, z, r, 8), foot, y0 - 0.3, GREEN, false); m.course(ngon(x, z, r, 8), [[0, -0.35], [0.12, -0.2], [0.16, 0], [0, 0.1]], y0 - 0.15, GREEN);
  lantern(m, x, z, y0 - 0.1, y1, r * 0.92, GREEN, 8, 0.6);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, c = a + Math.PI / 8, f = at(x, y1 - 0.1, z, a).multiply(at(0, 0, r * 0.9)), w = r * 0.72;
    m.fine(() => { m.plate(f, [[-w / 2, 0], [w / 2, 0], [0, w * 1.6]], [shift(foil(0, 0, w * 0.18, 3, 4), 0, w * 0.45)], -0.05, 0.02, GREEN, true); m.finial(x + Math.sin(a) * r * 0.9, y1 + w * 1.55, z + Math.cos(a) * r * 0.9, 0.16, GREEN); });
    const p = (k: number) => { const t = k, q = (r * 0.95) * (1 - t) + 0.08 * t; return V(x + Math.sin(c) * q, y1 + (tip - y1) * t, z + Math.cos(c) * q); };
    m.fine(() => { for (let k = 0; k < 8; k++) { const q = p((k + 0.6) / 9); m.crocket(at(q.x, q.y, q.z, c), 0.2, GREEN); } if (i % 2) { const q = V(x + Math.sin(c) * r * 0.9, y1 - 0.3, z + Math.cos(c) * r * 0.9); gargoyle(m, at(q.x, q.y, q.z, c), 0.6, GREEN); } });
  }
  m.loft(x, z, [[r * 1.02, y1 - 0.05], [r * 0.9, y1 + 0.3], [0.09, tip]], 8, GREEN);
  m.rod(V(x, tip - 0.2, z), V(x, cross - 0.05, z), 0.05, GOLD, 8, 0.03); m.ball(x, tip + 0.15, z, 0.16, GOLD, 12); m.ball(x, tip + 0.95, z, 0.3, GOLD, 16);
  m.box(x, z, 0.09, 1.15, cross - 0.95, cross - 0.85, GOLD); m.box(x, z, 0.09, 0.09, cross - 0.9, cross, GOLD); m.fine(() => star(m, at(x, cross - 0.9, z, Math.PI / 2), 0.3, GOLD, 8, 0.4));
}
