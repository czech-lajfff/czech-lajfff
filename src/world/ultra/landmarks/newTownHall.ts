// Novoměstská radnice v Ultra: kvádrová věž s dřevěným ochozem a nárožními věžičkami, břidlicová střecha se sanktusníkem
// a gotické křídlo se třemi štíty se slepou kružbou. Rozměry sdílí s běžným modelem newTownHallPlan.ts.
import * as THREE from 'three';
import {
  ATTIC, BELFRY, DOOR, FACES, GABLES, GALLERY, KINK, LANTERN_R, LOWER, LOWER_Y, PORTAL, RIDGE, TOWER, TOWER_WINDOWS, TURRETS, TURRET_R, UPPER, WEST, WING, Y, YARD,
  pointed, steps, type TowerWindow,
} from '../../newTownHallPlan';
import { GLASS, GOLD, IRON, SLATE, bracket, corbels, gargoyle, lantern, quoins, shield, slab } from './gothic';
import { KIND, LAYER, at, ngon, offset, rect, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { star, volute } from './ornament';
import { V, block, capital, tr } from './palace';

const LOW: Stone = { color: '#8a7860', kind: KIND.rubble, rough: 0.94, soot: 0.4 }, MID: Stone = { color: '#a48b66', kind: KIND.rubble, rough: 0.94, soot: 0.3 }, HIGH: Stone = { color: '#b39365', kind: KIND.rubble, rough: 0.93, soot: 0.22 };
const CORNER: Stone = { color: '#a08256', rough: 0.92, soot: 0.3 }, BAND: Stone = { color: '#75654f', rough: 0.93, soot: 0.45 }, TRIM: Stone = { color: '#a8906e', rough: 0.9, soot: 0.25 };
const PLASTER: Stone = { color: '#dfd5c3', layer: LAYER.stucco, rough: 0.92 }, RIB: Stone = { color: '#d3c3a8', rough: 0.9, soot: 0.12 }, CAP: Stone = { color: '#55504a', rough: 0.85, soot: 0.3 };
const TILES: Stone = { color: '#a9553b', layer: LAYER.tile, rough: 0.85 }, WOOD: Stone = { color: '#4a4039', layer: LAYER.wood, rough: 0.75 }, METAL: Stone = { color: '#4b4540', kind: KIND.paint, metal: 0.35, rough: 0.5 };
const DARK: Stone = { color: '#171513', kind: KIND.paint }, GRILLE: Stone = { color: '#dcdad2', kind: KIND.paint, rough: 0.6 }, RED: Stone = { color: '#ae7461', rough: 0.9 }, DOORS: Stone = { color: '#7a4450', layer: LAYER.wood, rough: 0.7 };
type M4 = THREE.Matrix4;

/** mříž z šikmých prutů; `d` rozteč */
function lattice(m: Mason, f: M4, w: number, h: number, d: number, r: number, s: Stone): void {
  m.fine(() => {
    for (const e of [-1, 1]) for (let c = -h / 2; c < w + h / 2; c += d) { // přímka u = c + e·(v − h/2)·0,5 oříznutá obdélníkem
      const u = (v: number) => -w / 2 + c + e * (v - h / 2) * 0.5, cut = (lim: number) => h / 2 + e * (lim + w / 2 - c) * 2, a = Math.max(0, Math.min(cut(-w / 2), cut(w / 2))), b = Math.min(h, Math.max(cut(-w / 2), cut(w / 2)));
      if (b - a > 0.08) m.rod(V(u(a), a, 0).applyMatrix4(f), V(u(b), b, 0).applyMatrix4(f), r, s, 4);
    }
    for (const x of [-w / 2, w / 2]) m.rod(V(x, 0, 0).applyMatrix4(f), V(x, h, 0).applyMatrix4(f), r * 1.4, s, 4);
    for (const y of [0, h]) m.rod(V(-w / 2, y, 0).applyMatrix4(f), V(w / 2, y, 0).applyMatrix4(f), r * 1.4, s, 4);
  });
}
/** pravoúhlé okno s ostěním; vrátí otvor do stěny */
function pane(m: Mason, f: M4, w: TowerWindow, s: Stone, lights = 2, rows: number[] = [0.62], depth = 0.38): P2[] {
  const g = tr(f, w.u, w.y), hole = slab(w.w, 0, w.h);
  m.reveal(g, hole, 0, -depth, s); m.panel(g, hole, -depth + 0.02, GLASS);
  m.trim(g, hole, [[0, 0], [0, 0.07], [0.2, 0.07], [0.24, 0]], s, true);
  block(m, g, -w.w / 2 - 0.3, w.w / 2 + 0.3, -0.3, -0.12, 0, 0.18, s);
  m.fine(() => {
    for (let i = 1; i < lights; i++) { const x = -w.w / 2 + i * w.w / lights; block(m, g, x - 0.05, x + 0.05, 0, w.h, -depth, -depth + 0.12, WOOD); }
    for (const r of rows) block(m, g, -w.w / 2, w.w / 2, w.h * r - 0.04, w.h * r + 0.04, -depth, -depth + 0.11, WOOD);
  });
  if (w.hood) m.trim(g, [[w.w / 2 + 0.42, w.h + 0.24], [-w.w / 2 - 0.42, w.h + 0.24]], [[0, 0], [0.04, 0.14], [0.14, 0.3], [0.2, 0.3], [0.24, 0.05], [0.24, 0]], BAND);
  if (w.grille) {
    lattice(m, tr(g, 0, 0.02, 0.16), w.w + 0.1, w.h, 0.24, 0.016, GRILLE);
    m.fine(() => { for (const e of [-1, 1]) volute(m, tr(g, e * 0.24, w.h + 0.24, 0.17), 0.17, 0.03, GRILLE, 1.3, e); m.rod(V(0, w.h, 0.17).applyMatrix4(g), V(0, w.h + 0.75, 0.17).applyMatrix4(g), 0.02, GRILLE, 5); });
  }
  return shift(hole, w.u, w.y);
}

function belfry(m: Mason, f: M4): P2[] {
  const g = tr(f, 0, BELFRY.y), h = BELFRY.spring - BELFRY.y, a = BELFRY.w / 2, inner: P2[] = [[-a, 0], [a, 0], ...pointed(BELFRY.w, h, BELFRY.apex - BELFRY.y, 8)].filter((p, i) => i < 2 || p[1] > 0.01) as P2[];
  const outer = offset(inner, 0.42).map(([x, y]): P2 => [x, Math.max(y, -0.5)]);
  m.reveal(g, outer, 0, -0.55, HIGH); m.wall(g, outer, [inner], HIGH, -0.35); m.reveal(g, inner, -0.35, -0.9, TRIM); m.panel(g, inner, -0.85, DARK);
  // sklopné žaluzie
  m.fine(() => {
    const top = BELFRY.apex - BELFRY.y, n = 20;
    for (let i = 0; i < n; i++) { const y = (i + 0.4) / n * top, c = (() => { let w = a; if (y > h) { w = 0; const p = pointed(BELFRY.w, h, top, 8); for (let j = 0; j + 1 <= 8; j++) if (p[j][1] <= y && p[j + 1][1] >= y) { const t = (y - p[j][1]) / (p[j + 1][1] - p[j][1]); w = p[j][0] + t * (p[j + 1][0] - p[j][0]); } } return w; })(); if (c < 0.1) continue;
      for (const e of [-1, 1]) { const x0 = e < 0 ? -c : 0.05, x1 = e < 0 ? -0.05 : c, q = (x: number, yy: number, z: number) => V(x, yy, z).applyMatrix4(g); m.quad(q(x0, y, -0.45), q(x1, y, -0.45), q(x1, y + 0.17, -0.7), q(x0, y + 0.17, -0.7), WOOD); } }
    block(m, g, -0.06, 0.06, 0, top - 0.1, -0.7, -0.42, WOOD);
  });
  return shift(outer, 0, BELFRY.y);
}

function tower(m: Mason): void {
  const { x, z } = TOWER, levels = [0, ...Y.bands, Y.walk], body = rect(0, 0, 2 * x, 2 * z);
  const stones = [LOW, LOW, MID, HIGH, HIGH];
  for (const f of FACES) {
    const g = at(f.x, 0, f.z, f.yaw), wins = TOWER_WINDOWS[f.side];
    for (let i = 0; i < 5; i++) {
      const holes = wins.filter((w) => w.y > levels[i] && w.y < levels[i + 1]).map((w) => pane(m, g, w, TRIM));
      if (i === 4) holes.push(belfry(m, g));
      let y0 = i ? levels[i] : Y.plinth;
      if (!i && f.side === 'E') { // vstup prochází soklem i zdí
        const bottom = -m.under, arch = pointed(PORTAL.w, PORTAL.hs, PORTAL.apex, 8), wide = PORTAL.w / 2 + 0.36, e = tr(g, 0, 0, 0.25), h = f.w / 2 + 0.25, u = PORTAL.u;
        const o: P2[] = [[u - PORTAL.w / 2, bottom], [u + PORTAL.w / 2, bottom], ...shift(arch, u, 0)], big = pointed(PORTAL.w + 0.72, PORTAL.hs, PORTAL.apex + 0.45, 8), O: P2[] = [[u - wide, bottom], [u + wide, bottom], ...shift(big, u, 0)];
        m.wall(e, [[-h, bottom], [u - wide, bottom], [u - wide, Y.plinth], [-h, Y.plinth]], [], LOW); m.wall(e, [[u + wide, bottom], [h, bottom], [h, Y.plinth], [u + wide, Y.plinth]], [], LOW);
        m.wall(g, [[-f.w / 2, Y.plinth], [u - wide, Y.plinth], ...shift(big, u, 0).reverse(), [u + wide, Y.plinth], [f.w / 2, Y.plinth], [f.w / 2, Y.bands[0]], [-f.w / 2, Y.bands[0]]], [], LOW);
        const face = tr(g, 0, 0, 0.3); m.wall(face, [...o.slice(1), o[0], O[0], ...O.slice(2).reverse(), O[1]].reverse(), [], TRIM); m.reveal(face, O, -0.35, 0, TRIM);
        m.reveal(face, o, 0, -0.9, TRIM); m.panel(face, o, -0.88, DARK);
        m.trim(tr(face, u, 0), [[PORTAL.w / 2, bottom], ...arch, [-PORTAL.w / 2, bottom]], [[0, 0], [0.03, 0.06], [0.1, 0.06], [0.15, -0.02]], TRIM);
        y0 = Y.bands[0];
      }
      if (y0 < levels[i + 1]) m.wall(g, slab(f.w, y0, levels[i + 1]), holes, stones[i]);
      if (!i && f.side !== 'E') m.wall(tr(g, 0, 0, 0.25), slab(f.w + 0.5, -m.under, Y.plinth), [], LOW);
    }
    // zazděné kotvy a střílny
    m.fine(() => { for (const [u, y] of [[-3.9, 36.2], [3.9, 36.2], [-3.4, 12.6], [3.7, 32.2], [2.6, 24.6]]) block(m, g, u - 0.04, u + 0.04, y, y + 0.8, 0, 0.06, IRON); });
  }
  { const X = x + 0.25, Z = z + 0.25, p = PORTAL.w / 2 + 0.36; m.course([[X, p - PORTAL.u], [X, Z], [-X, Z], [-X, -Z], [X, -Z], [X, -p - PORTAL.u]], [[0, 0], [0.04, 0.02], [0.02, 0.1], [-0.25, 0.3]], Y.plinth - 0.02, BAND, false); }
  for (const y of Y.bands) m.course(body, [[0, -0.22], [0.06, -0.2], [0.1, -0.08], [0.22, -0.04], [0.24, 0.06], [0.02, 0.24], [0, 0.24]], y, BAND);
  for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) for (let i = 0; i < 5; i++) {
    if (!i && sx > 0 && sz < 0) continue;
    m.fine(() => quoins(m, sx * x, sz * z, sx, sz, (i ? levels[i] : Y.plinth) + 0.3, (i === 4 ? Y.console : levels[i + 1]) - 0.25, i < 2 ? { ...CORNER, color: '#8d7857' } : CORNER, 0.46, 0.035));
  }
  // znak Nového Města nad prostředním patrem (obecná kresba) a malá deska níže
  const s = at(0, 0, z, 0);
  block(m, s, -0.95, 0.95, 13.1, 13.3, 0, 0.2, TRIM); m.panel(tr(s, 0, 0), slab(1.75, 13.3, 16.6), 0.05, TRIM);
  m.trim(s, [[-0.88, 13.3], [0.88, 13.3], [0.88, 16.6], [0, 17.7], [-0.88, 16.6]], [[0, 0], [0, 0.14], [0.1, 0.17], [0.16, 0.05], [0.16, 0]], TRIM, true);
  shield(m, tr(s, 0, 14.6, 0.08), 1, '#8f7756', '#6e5a40', 1); m.fine(() => { for (const e of [-1, 1]) for (const y of [13.9, 15.7]) volute(m, tr(s, e * 0.62, y, 0.1), 0.2, 0.08, TRIM, 1.2, e); shield(m, tr(s, 0, 16.1, 0.08), 0.5, '#8f7756', '#6e5a40', 0); });
  m.panel(s, slab(1.1, 7.2, 8.8), 0.06, TRIM); m.trim(s, slab(1.1, 7.2, 8.8), [[0, 0], [0, 0.12], [0.1, 0.12], [0.12, 0]], TRIM, true); shield(m, tr(s, 0, 8, 0.07), 0.62, '#a08a68', '#7b6749', 2);
}

/** cibule s krčkem a špicí nad osmiúhelníkem; `r` největší poloměr okapu */
const bulb = (m: Mason, x: number, z: number, list: P2[], s: Stone): void => m.loft(x, z, list, 8, s);
function vane(m: Mason, x: number, y: number, z: number, h: number, yaw: number): void {
  m.fine(() => { m.rod(V(x, y, z), V(x, y + h, z), 0.022, IRON, 5); const f = at(x, y + h - 0.55, z, yaw), o: P2[] = [[0.03, 0], [0.55, 0.06], [0.75, 0], [0.68, 0.2], [0.8, 0.4], [0.55, 0.34], [0.03, 0.42]]; m.plate(f, o, [], -0.012, 0.012, GOLD, true); });
}

function crown(m: Mason): void {
  const { x, z } = GALLERY, body = rect(0, 0, 2 * TOWER.x, 2 * TOWER.z), out = rect(0, 0, 2 * x, 2 * z), c = RIDGE.z;
  m.course(body, [[0, -0.55], [0.12, -0.5], [0.16, -0.36], [0.3, -0.28], [0.34, -0.12], [0.5, -0.04], [0.5, 0.05]], Y.walk, BAND);
  m.prism(out, Y.walk, Y.walk + 0.18, WOOD, true, true);
  for (const f of FACES) {
    const ns = f.side === 'S' || f.side === 'N', w = ns ? 2 * x : 2 * z, g = at(f.x ? Math.sign(f.x) * x : 0, 0, f.z ? Math.sign(f.z) * z : 0, f.yaw), n = GALLERY.arches, cw = w / n;
    // poprseň s prolamovanými poli
    const slots: P2[][] = []; for (let i = 0; i < n * 2; i++) slots.push(shift(slab(cw * 0.32, 0.42, 0.78), (i + 0.5) * cw / 2 - w / 2, Y.walk));
    m.plate(g, slab(w, Y.walk + 0.15, Y.rail), slots, -0.12, 0, WOOD, true);
    block(m, g, -w / 2, w / 2, Y.rail - 0.1, Y.rail + 0.04, -0.2, 0.08, WOOD); block(m, g, -w / 2, w / 2, Y.walk + 0.1, Y.walk + 0.26, 0, 0.07, WOOD);
    // arkáda na sloupcích
    const hs = 1.12, holes = Array.from({ length: n }, (_, i): P2[] => shift(roundArch(cw * 0.76, hs, 8, 0.85), (i + 0.5) * cw - w / 2, Y.rail + 0.05));
    m.plate(g, slab(w, Y.rail + 0.04, Y.arch), holes, -0.2, 0, WOOD, true);
    m.fine(() => {
      for (let i = 1; i < n; i++) { const u = i * cw - w / 2; block(m, g, u - 0.13, u + 0.13, Y.rail + 1.02, Y.rail + 1.17, 0, 0.09, WOOD); block(m, g, u - 0.1, u + 0.1, Y.walk + 0.26, Y.rail - 0.1, 0, 0.05, WOOD); }
      for (let i = 0; i < n * 3; i++) { const u = (i + 0.5) * cw / 3 - w / 2; block(m, g, u - 0.06, u + 0.06, Y.arch - 0.02, Y.arch + 0.2, 0, 0.24, WOOD); }
    });
    // jádro ochozu za arkádou
    const d = ns ? 4.8 : 4.9; m.panel(at(Math.sin(f.yaw) * d, 0, Math.cos(f.yaw) * d, f.yaw), slab(ns ? 9.8 : 9.6, Y.walk, Y.eaves), 0, { ...WOOD, color: '#2a2521' });
  }
  corbelRow(m);
  m.course(out, [[-0.2, 0], [0.06, 0.02], [0.1, 0.18], [0.26, 0.24], [0.3, 0.44], [0.32, 0.6], [0.24, 0.64]], Y.arch - 0.02, WOOD);
  // střecha: nízký náběh a strmý jehlan
  const E: P2[] = rect(0, 0, 2 * x + 0.6, 2 * z + 0.6), e = (i: number) => V(E[i][0], Y.eaves, E[i][1]), k = (i: number) => V(KINK[i][0], Y.kink, KINK[i][1]), a = V(-RIDGE.x, Y.ridge, c), b = V(RIDGE.x, Y.ridge, c);
  m.quad(e(3), e(2), k(2), k(3), SLATE); m.quad(e(2), e(1), k(0), k(1), SLATE); m.quad(e(1), e(0), k(6), k(7), SLATE); m.quad(e(0), e(3), k(4), k(5), SLATE);
  m.tri(e(2), k(1), k(2), SLATE); m.tri(e(1), k(7), k(0), SLATE); m.tri(e(0), k(5), k(6), SLATE); m.tri(e(3), k(3), k(4), SLATE);
  m.quad(k(3), k(2), b, a, SLATE); m.quad(k(7), k(6), a, b, SLATE);
  m.tri(k(2), k(1), b, SLATE); m.tri(k(1), k(0), b, SLATE); m.tri(k(0), k(7), b, SLATE); m.tri(k(4), k(3), a, SLATE); m.tri(k(5), k(4), a, SLATE); m.tri(k(6), k(5), a, SLATE);
  for (let i = 0; i < 8; i++) m.fine(() => m.rod(k(i), KINK[i][0] > 0 ? b : a, 0.05, METAL, 6));
  m.rod(a, b, 0.09, METAL, 6);
  // střešní poklop k severu a k jihu
  for (const s of [-1, 1]) { const t = 0.42, y = Y.kink + (Y.ridge - Y.kink) * t, zz = s * 4.2 + (c - s * 4.2) * t; m.box(0.6, zz + s * 0.02, 0.9, 0.5, y - 0.5, y + 0.35, METAL); }
  // sanktusník
  const r = LANTERN_R, eave: Profile = [[-0.1, 0], [0.04, 0.04], [0.08, 0.2], [0.2, 0.26], [0.22, 0.42], [0.36, 0.5], [0.4, 0.72], [0.3, 0.78], [-0.2, 0.86]];
  m.loft(0, c, [[r * 1.03, 50.4], [r, Y.lantern]], 8, SLATE); m.course(ngon(0, c, r, 8), [[0, -0.1], [0.16, -0.04], [0.16, 0.06], [-0.1, 0.16]], Y.lantern, METAL);
  const ap = r * 0.92 * Math.cos(Math.PI / 8), wf = 2 * r * 0.92 * Math.sin(Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const g = at(0, 0, c, i * Math.PI / 4).multiply(at(0, 0, ap)); m.plate(g, slab(wf, Y.lantern + 0.02, 56.7), [shift(roundArch(wf * 0.62, 1.75, 6), 0, Y.lantern + 0.1)], -0.14, 0, WOOD, true);
    const t = (i + 0.5) * Math.PI / 4, px = Math.sin(t) * r * 0.95, pz = c + Math.cos(t) * r * 0.95; m.box(px, pz, 0.24, 0.24, Y.lantern, 56.6, WOOD, t); m.fine(() => m.box(px, pz, 0.36, 0.36, 55.85, 56, WOOD, t));
  }
  m.loft(0, c, [[0.05, 55], [0.42, 55.05], [0.4, 55.3], [0.22, 55.75], [0.05, 55.9]], 10, { color: '#5d5a46', kind: KIND.bronze, metal: 0.6, rough: 0.5 }, 0, true);
  m.course(ngon(0, c, r * 0.95, 8), eave, 56.6, METAL);
  bulb(m, 0, c, [[r * 1.24, 57.42], [r * 0.98, 57.75], [r * 1.06, 58.1], [r * 1.17, 58.6], [r * 1.17, 59.05], [r * 1.02, 59.55], [r * 0.72, 59.95], [r * 0.4, 60.2], [0.26, 60.6], [0.2, 60.85], [0.34, 60.95], [0.34, 61.1], [0.18, 61.2], [0.5, 61.45], [0.58, 61.6], [0.58, 61.75], [0.32, 62.15], [0.2, 62.9], [0.13, 63.8], [0.09, 64.8]], METAL);
  m.ball(0, Y.ball, c, 0.46, GOLD, 20); m.fine(() => m.course(ngon(0, c, 0.45, 16), [[0, -0.04], [0.04, -0.03], [0.04, 0.03], [0, 0.04]], Y.ball, GOLD));
  m.fine(() => {
    m.rod(V(0, Y.ball + 0.4, c), V(0, Y.top, c), 0.025, GOLD, 6); m.ball(0, 67.05, c, 0.15, GOLD, 10); m.rod(V(-0.18, 67.5, c), V(0.18, 67.5, c), 0.025, GOLD, 5);
    // korouhev se lvem (zjednodušený obrys)
    const lion: P2[] = [[-0.28, 0], [-0.1, 0.08], [0.02, 0.02], [0.2, 0], [0.12, 0.2], [0.18, 0.42], [0.42, 0.3], [0.5, 0.62], [0.34, 0.86], [0.38, 0.55], [0.2, 0.62], [0.14, 0.8], [0.02, 0.98], [-0.16, 1.02], [-0.3, 0.9], [-0.18, 0.78], [-0.42, 0.74], [-0.44, 0.62], [-0.16, 0.6], [-0.38, 0.42], [-0.34, 0.32], [-0.08, 0.4], [-0.1, 0.2]];
    m.plate(at(0, Y.ball + 0.55, c, 0.3), lion, [], -0.02, 0.02, GOLD, true);
  });
  for (const s of [-1, 1]) {
    const px = s * RIDGE.x; m.loft(px, c, [[0.24, Y.ridge - 0.25], [0.12, Y.ridge + 0.3], [0.07, Y.crest - 0.3]], 8, METAL, 0, true); m.ball(px, Y.crest, c, 0.34, GOLD, 16);
    m.fine(() => { m.rod(V(px, Y.crest + 0.3, c), V(px, Y.crest + 0.8, c), 0.02, IRON, 5); star(m, at(px, Y.crest + 1.05, c, 0.4), 0.32, GOLD, 9, 0.5); star(m, at(px, Y.crest + 1.05, c, 0.4 + Math.PI), 0.32, GOLD, 9, 0.5); });
  }
  TURRETS.forEach(([tx, tz]) => {
    const R = TURRET_R; bracket(m, tx, tz, Y.console, Y.walk + 0.1, R, 8, BAND);
    m.prism(ngon(tx, tz, R, 8), Y.walk + 0.1, Y.rail, WOOD, false); lantern(m, tx, tz, Y.rail, Y.arch + 0.2, R, WOOD, 8, 0.6);
    m.course(ngon(tx, tz, R, 8), [[-0.05, 0], [0.08, 0.06], [0.1, 0.22], [0.26, 0.34], [0.28, 0.52], [0.16, 0.62], [-0.2, 0.7]], 41.4, METAL);
    bulb(m, tx, tz, [[R * 0.95, 42.05], [R * 0.72, 42.3], [R * 0.86, 42.7], [R * 0.93, 43.1], [R * 0.84, 43.5], [R * 0.5, 43.85], [0.2, 44.2], [0.13, 44.6], [0.24, 44.7], [0.24, 44.8], [0.13, 44.9], [0.33, 45.1], [0.33, 45.2], [0.14, 45.6], [0.06, 46.4]], METAL);
    m.ball(tx, Y.turretBall, tz, 0.3, GOLD, 14); vane(m, tx, Y.turretBall + 0.25, tz, Y.turretVane - Y.turretBall - 0.25, 0.5);
    gargoyle(m, at(tx + Math.sign(tx) * 0.55, Y.walk - 0.25, tz + Math.sign(tz) * 0.55, Math.atan2(Math.sign(tx), Math.sign(tz))), 1.05, { ...BAND, color: '#3f3830' });
  });
}
/** kamenné krakorce pod ochozem */
function corbelRow(m: Mason): void { for (const f of FACES) corbels(m, at(f.x, 0, f.z, f.yaw), f.w - 2.2, Y.walk - 0.62, 14, 0.4, 0.34, BAND); }

/** krycí desky stupňů štítu */
function caps(m: Mason, f: M4, o: P2[], t: number): void {
  for (let i = 0; i + 1 < o.length; i++) {
    const [a, b] = [o[i], o[i + 1]]; if (Math.abs(a[1] - b[1]) > 0.01 || Math.abs(a[0] - b[0]) < 0.05) continue;
    const x0 = Math.min(a[0], b[0]) - 0.1, x1 = Math.max(a[0], b[0]) + 0.1, y = a[1];
    block(m, f, x0, x1, y, y + 0.14, -t - 0.12, 0.14, CAP); m.fine(() => block(m, f, x0 + 0.06, x1 - 0.06, y - 0.12, y, -t - 0.05, 0.07, RIB));
  }
}
const RIBS: Profile = [[-0.08, 0], [-0.06, 0.09], [0, 0.13], [0.06, 0.09], [0.08, 0]];
/** slepá kružba štítu: patra oblouků na svislých prutech, `half(y)` volná polovina šířky */
function tracery(m: Mason, f: M4, y0: number, y1: number, h: number, bay: number, half: (y: number) => [number, number]): void {
  m.fine(() => {
    for (let y = y0, r = 0; y + h * 0.8 < y1; y += h, r++) {
      const [l, R] = half(y + h * 0.9), n = Math.floor((R - l) / bay); if (n < 1) break;
      const x0 = (l + R) / 2 - n * bay / 2, s = h * 0.42;
      for (let i = 0; i <= n; i++) block(m, f, x0 + i * bay - 0.06, x0 + i * bay + 0.06, y, y + s, 0, 0.12, RIB);
      for (let i = 0; i < n; i++) m.trim(tr(f, x0 + (i + 0.5) * bay, y), r % 2 ? pointed(bay, s, h * 0.97, 5) : pointed(bay, s, s + bay * 0.52, 6), RIBS, RIB);
      const [a, b] = half(y); block(m, f, Math.max(a, x0 - bay * 0.45), Math.min(b, x0 + n * bay + bay * 0.45), y - 0.06, y + 0.06, 0, 0.1, RIB);
    }
  });
}

function wing(m: Mason): void {
  const W = at(WING.x, 0, WING.z, WING.yaw), P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(W), [fl, fr, br, bl] = WING.plan, mz = WING.ridgeZ, yz = WING.yardZ, low = -m.under;
  const edge = (z: number): [number, number] => { const t = z / br[1]; return [fr[0] + t * (br[0] - fr[0]), fl[0] + t * (bl[0] - fl[0])]; }, [re, rw] = edge(mz), [yr, yl] = edge(yz), L = WING.len;
  // --- průčelí
  const holes: P2[][] = [];
  for (const u of UPPER.u) {
    holes.push(pane(m, W, { u, y: UPPER.y, h: UPPER.h, w: UPPER.w }, TRIM, 6, [0.32], 0.4));
    const g = tr(W, u, UPPER.y), h = UPPER.h, w = UPPER.w;
    for (const e of [-1, 1]) block(m, g, e * w / 6 - 0.09, e * w / 6 + 0.09, 0, h, -0.38, -0.02, TRIM);
    block(m, g, -w / 2, w / 2, h * 0.66, h * 0.66 + 0.17, -0.38, -0.02, TRIM);
    for (const e of [-1, 1]) {
      const c = tr(g, e * (w / 2 + 0.4), 0); block(m, c, -0.17, 0.17, 0, h, 0, 0.2, TRIM); block(m, c, -0.23, 0.23, -0.05, 0.2, 0, 0.26, TRIM); block(m, c, -0.25, 0.25, h - 0.08, h + 0.04, 0, 0.28, TRIM);
      m.fine(() => { for (const x of [-0.08, 0.08]) block(m, c, x - 0.025, x + 0.025, 0.3, h - 0.5, 0.2, 0.23, TRIM); for (const s of [-1, 1]) volute(m, tr(c, s * 0.12, h - 0.24, 0.18), 0.11, 0.08, TRIM, 1.2, s); block(m, c, -0.15, 0.15, -0.62, -0.32, 0, 0.18, TRIM); });
    }
    m.trim(g, [[w / 2 + 0.75, h + 0.04], [-w / 2 - 0.75, h + 0.04]], [[0, 0], [0, 0.24], [0.12, 0.26], [0.14, 0.2], [0.36, 0.2], [0.38, 0.3], [0.5, 0.46], [0.6, 0.46], [0.66, 0.1], [0.66, 0]], TRIM);
    m.trim(g, [[w / 2 + 0.72, -0.32], [-w / 2 - 0.72, -0.32]], [[0, 0], [0.04, 0.14], [0.16, 0.32], [0.28, 0.32], [0.32, 0]], TRIM);
  }
  for (const w of LOWER) { holes.push(pane(m, W, { u: w.u, y: LOWER_Y.y, h: LOWER_Y.h, w: w.w }, TRIM, 2, [0.5, 0.75], 0.42)); lattice(m, tr(W, w.u, LOWER_Y.y, -0.1), w.w, LOWER_Y.h, 0.3, 0.014, IRON); m.trim(tr(W, w.u, LOWER_Y.y + LOWER_Y.h + 0.26), [[w.w / 2 + 0.32, 0], [-w.w / 2 - 0.32, 0]], [[0, 0], [0.05, 0.16], [0.14, 0.2], [0.17, 0]], TRIM); }
  // portál: dveře v oblouku, sloupy na podstavcích, kladí
  const door = roundArch(DOOR.w, DOOR.hs, 14).map(([a, b]): P2 => [a, b || low + 0.01]), D = tr(W, DOOR.u, 0); holes.push(shift(door, DOOR.u, 0));
  m.reveal(D, door, 0, -0.55, TRIM); m.panel(D, door, -0.5, DOORS); lattice(m, tr(D, 0, 0.1, -0.44), DOOR.w - 0.1, DOOR.hs - 0.15, 0.34, 0.02, { ...DOORS, color: '#9c6a72' });
  m.trim(D, [...roundArch(DOOR.w, DOOR.hs, 14).slice(1), [-DOOR.w / 2, 0]], [[0, 0], [0.02, 0.1], [0.16, 0.1], [0.19, 0.17], [0.34, 0.17], [0.38, 0]], TRIM);
  m.fine(() => block(m, D, -0.05, 0.05, 0, DOOR.hs, -0.5, -0.42, DOORS));
  block(m, D, -DOOR.w / 2 - 0.1, DOOR.w / 2 + 0.1, DOOR.hs - 0.12, DOOR.hs, -0.5, -0.3, TRIM);
  for (const e of [-1, 1]) {
    const g = tr(D, e * DOOR.columns, 0), q = V(0, 0, 0.42).applyMatrix4(g); block(m, g, -0.42, 0.42, low, 0.3, 0, 0.85, TRIM); block(m, g, -0.34, 0.34, 0.3, 1.25, 0, 0.76, TRIM); block(m, g, -0.42, 0.42, 1.25, 1.42, 0, 0.84, TRIM);
    m.loft(q.x, q.z, [[0.32, 1.42], [0.32, 1.52], [0.27, 1.56], [0.3, 1.64], [0.25, 1.7], [0.26, 2.4], [0.215, DOOR.order - 0.45]], 16, TRIM, 0, true); m.fine(() => capital(m, q.x, q.z, DOOR.order - 0.45, 0.2, 0.45, TRIM));
    m.far(() => m.loft(q.x, q.z, [[0.2, DOOR.order - 0.45], [0.34, DOOR.order]], 4, TRIM)); block(m, g, -0.22, 0.22, 1.42, DOOR.order, 0, 0.08, TRIM);
    m.fine(() => star(m, tr(D, e * 1.25, DOOR.order - 0.5, 0.02), 0.24, TRIM, 8, 0.5));
  }
  m.trim(D, [[DOOR.columns + 0.4, DOOR.order], [-DOOR.columns - 0.4, DOOR.order]], [[0, 0], [0, 0.72], [0.18, 0.74], [0.2, 0.66], [0.56, 0.66], [0.6, 0.76], [0.74, 0.92], [0.84, 1], [0.92, 1], [1, 0.1], [1, 0]], TRIM);
  for (const e of [-1, 1]) { const x = e * (DOOR.columns + 0.4); block(m, D, Math.min(x, x - e * 0.02), Math.max(x, x - e * 0.02), DOOR.order, DOOR.order + 0.9, 0, 0.72, TRIM); }
  m.wall(W, [[-L, low], [0, low], [0, WING.ledge], [-L, WING.ledge]], holes, PLASTER);
  block(m, W, -L, DOOR.u - 2.4, low, 0.75, 0, 0.12, RIB); block(m, W, DOOR.u + 2.4, 0, low, 0.75, 0, 0.12, RIB);
  // krytá římsa a podstřeší se štíty
  m.trim(W, [[0, WING.ledge], [-L, WING.ledge]], [[-0.5, 0], [-0.42, 0.1], [-0.3, 0.14], [-0.2, 0.34], [-0.08, 0.38]], RIB);
  m.quad(P(-L, WING.ledge - 0.08, 0.5), P(0, WING.ledge - 0.08, 0.5), P(0, WING.ledge + 0.4, -0.02), P(-L, WING.ledge + 0.4, -0.02), TILES);
  const up: P2[][] = [], G = tr(W, 0, 0, 0);
  for (const u of GABLES.at) for (const a of ATTIC.u) { const w = { u: u + a, y: ATTIC.y, h: ATTIC.h, w: ATTIC.w }, hole = slab(w.w, 0, w.h), g = tr(G, w.u, w.y); m.reveal(g, hole, 0, -0.35, RIB); m.panel(g, hole, -0.32, DARK); m.trim(g, hole, [[0, 0], [0, 0.04], [0.12, 0.04], [0.14, 0]], RIB, true); m.fine(() => { for (let i = 1; i < 9; i++) block(m, g, -w.w / 2, w.w / 2, i * w.h / 9 - 0.03, i * w.h / 9 + 0.03, -0.3, -0.24, WOOD); }); up.push(shift(hole, w.u, w.y)); }
  m.wall(G, [[-L, WING.ledge], [0, WING.ledge], [0, GABLES.valley], [-L, GABLES.valley]], up, PLASTER);
  m.fine(() => { // řada visutých obloučků nad okny
    const n = 24, d = L / n; for (let i = 0; i < n; i++) m.trim(tr(G, -L + (i + 0.5) * d, 14.75), Array.from({ length: 7 }, (_, j): P2 => [Math.cos(Math.PI * j / 6) * d / 2, -Math.sin(Math.PI * j / 6) * 0.42]), RIBS, RIB);
    for (let i = 0; i <= n; i++) { const x = -L + i * d; if (i && i < n) block(m, G, x - 0.09, x + 0.09, 14.6, 15.1, 0, 0.16, RIB); }
    block(m, G, -L, 0, 15.02, 15.14, 0, 0.12, RIB);
  });
  const H = GABLES.half, dep = (y: number) => mz * Math.min(1, (y - WING.eaves) / (WING.ridge - WING.eaves));
  for (const u of GABLES.at) {
    const g = tr(G, u, 0), o = steps(H, GABLES.valley, GABLES.top, GABLES.steps, 0.38) as P2[], t = 0.42;
    m.wall(g, o, [], PLASTER); m.wall(tr(g, 0, 0, -t).multiply(at(0, 0, 0, Math.PI)), o.map(([a, b]): P2 => [-a, b]).reverse(), [], PLASTER); m.reveal(g, o, -t, 0, PLASTER); caps(m, g, o, t);
    tracery(m, g, 15.2, GABLES.top - 0.6, 2.35, 1.28, (y) => { const k = Math.max(0, (H - 0.75) * (1 - Math.max(0, y - GABLES.valley - 0.6) / (GABLES.top - GABLES.valley))); return [-k, k]; });
    // krycí deska a kytka
    block(m, g, -0.42, 0.42, GABLES.top + 0.12, GABLES.top + 0.55, -t + 0.02, 0.05, CAP); block(m, g, -0.55, 0.55, GABLES.top + 0.55, GABLES.top + 0.7, -t - 0.08, 0.15, CAP); const q = V(0, 0, -t / 2).applyMatrix4(g); m.loft(q.x, q.z, [[0.3, GABLES.top + 0.7], [0.14, GABLES.top + 0.85], [0.2, GABLES.top + 0.98], [0, GABLES.finial]], 4, CAP);
    // sedlová stříška
    const v = GABLES.valley, r = GABLES.roof, zv = dep(v), zr = dep(r);
    m.tri(P(u - H, v, -t), P(u, r, -t), P(u - H, v, zv - 0.01), TILES); m.tri(P(u, r, -t), P(u, r, zr), P(u - H, v, zv), TILES); m.tri(P(u + H, v, -t), P(u + H, v, zv - 0.01), P(u, r, -t), TILES); m.tri(P(u, r, -t), P(u + H, v, zv), P(u, r, zr), TILES);
    m.rod(P(u, r, -t), P(u, r, zr), 0.12, { ...TILES, layer: LAYER.stucco }, 6);
  }
  // chrliče ve žlabech mezi štíty
  for (const x of [-H * 2 + 0.02, -H * 4 + 0.02, -L + 0.3]) gargoyle(m, tr(G, x, GABLES.valley - 0.15, 0.05), 1.2, { ...IRON, color: '#3a3733' });
  // --- střecha, dvorní strana
  m.quad(P(fl[0], WING.eaves, 0), P(fr[0], WING.eaves, 0), P(re, WING.ridge, mz), P(rw, WING.ridge, mz), TILES);
  m.quad(P(yr, WING.back, yz - 0.35), P(yl, WING.back, yz - 0.35), P(rw, WING.ridge, mz), P(re, WING.ridge, mz), TILES);
  m.quad(P(br[0], WING.yardEaves, br[1] - 0.35), P(bl[0], WING.yardEaves, bl[1] - 0.35), P(yl, WING.yardRoof, yz), P(yr, WING.yardRoof, yz), TILES);
  m.rod(P(rw, WING.ridge, mz), P(re, WING.ridge, mz), 0.14, { ...TILES, layer: LAYER.stucco }, 7);
  const B = tr(W, 0, 0, (br[1] + bl[1]) / 2).multiply(at(0, 0, 0, Math.PI)), T = tr(W, 0, 0, yz).multiply(at(0, 0, 0, Math.PI)), back: P2[][] = [];
  YARD.windows.forEach((u, i) => { back.push(pane(m, B, { u: -u, y: YARD.y, h: YARD.h, w: i ? YARD.w : 1.25 }, RED, 2, i ? [0.64] : [0.5], 0.35)); });
  back.push(pane(m, B, { u: -YARD.small.u, y: YARD.small.y, h: YARD.small.h, w: YARD.small.w }, TRIM, 1, [], 0.3));
  for (const d of [YARD.door, YARD.gate]) { const o = roundArch(d.w, d.hs, 12).map(([a, b]): P2 => [a, b || low + 0.01]), g = tr(B, -d.u, 0); m.reveal(g, o, 0, -0.5, TRIM); m.panel(g, o, -0.48, DARK); m.trim(g, [[d.w / 2, low], ...roundArch(d.w, d.hs, 12).slice(2), [-d.w / 2, low]], [[0, 0], [0, 0.06], [0.32, 0.06], [0.34, 0]], TRIM); m.fine(() => { for (let x = -d.w / 2 + 0.16; x < d.w / 2; x += 0.2) m.rod(V(x, 0, -0.2).applyMatrix4(g), V(x, d.hs + Math.sqrt(Math.max(0, d.w * d.w / 4 - x * x)), -0.2).applyMatrix4(g), 0.016, IRON, 5); }); back.push(shift(o, -d.u, 0)); }
  m.wall(B, [[-br[0], low], [-bl[0], low], [-bl[0], WING.yardEaves + 0.15], [-br[0], WING.yardEaves + 0.15]], back, PLASTER);
  m.wall(T, [[-yr, WING.yardEaves], [-yl, WING.yardEaves], [-yl, WING.back + 0.55], [-yr, WING.back + 0.55]], [], PLASTER);
  m.trim(T, [[-yl, 14.2], [-yr, 14.2]], [[0, 0], [0.04, 0.08], [0.2, 0.12], [0.3, 0.26], [0.5, 0.32], [0.62, 0.36], [0.7, 0]], RIB); m.trim(B, [[-bl[0], 11], [-br[0], 11]], [[0, 0], [0.05, 0.08], [0.2, 0.12], [0.32, 0.3], [0.5, 0.34], [0.55, 0]], RIB);
  for (const x of [-7.5, -12, -16.5]) { // nízké volské vikýře
    const y = 17.2, slope = (WING.ridge - WING.back) / (mz - yz), z = yz + (y - WING.back) / slope, R = (dx: number, yy: number, zz: number) => P(x + dx, yy, zz), zt = z + 3.4;
    m.quad(R(0.9, y, z), R(-0.9, y, z), R(-0.9, y + 0.7, z), R(0.9, y + 0.7, z), { ...WOOD, color: '#2b2a2a' });
    m.quad(R(1.05, y + 0.65, z - 0.15), R(-1.05, y + 0.65, z - 0.15), R(-1.05, y + 3.4 * slope, zt), R(1.05, y + 3.4 * slope, zt), TILES);
    for (const e of [-1, 1]) { const a = R(e, y, z), b = R(e, y + 0.68, z), c = R(e, y + 3.4 * slope, zt); if (e > 0) m.tri(a, c, b, METAL); else m.tri(a, b, c, METAL); }
  }
  // --- boční štíty
  const wall = (x0: number, x1: number, x2: number, e: number): void => { // plocha pod střechou, e = +1 východ
    const q = [P(x0, low, 0), P(x2, low, br[1]), P(x2, WING.yardEaves, br[1]), P(x1 + (x2 - x1) * 0.86, WING.back, yz), P(x1, WING.ridge, mz), P(x0, WING.eaves, 0)];
    for (let i = 1; i + 1 < q.length; i++) if (e > 0) m.tri(q[0], q[i], q[i + 1], PLASTER); else m.tri(q[0], q[i + 1], q[i], PLASTER);
  };
  wall(fr[0], re, br[0], 1); wall(fl[0], rw, bl[0], -1);
  for (const [a, b] of [[P(fr[0], WING.eaves, 0), P(re, WING.ridge, mz)], [P(re, WING.ridge, mz), P(yr, WING.back, yz)]]) m.rod(a.setY(a.y + 0.1), b.setY(b.y + 0.1), 0.16, RIB, 6);
  const dx = fl[0] - bl[0], full = Math.hypot(dx, bl[1]), mid = full * mz / bl[1], rear = full * yz / bl[1], q = P(rw, 0, mz), S = at(q.x, 0, q.z, WING.yaw + Math.atan2(bl[1], dx));
  const o = [...steps(mid, WING.eaves, WEST.top, WEST.steps, 0.5).filter(([x]) => x > 0), ...steps(rear - mid, WING.back, WEST.top, WEST.steps, 0.5).filter(([x]) => x < 0)] as P2[], t = 0.5;
  m.wall(tr(S, 0, 0, 0.03), o, [], PLASTER); m.wall(tr(S, 0, 0, -t).multiply(at(0, 0, 0, Math.PI)), o.map(([a, b]): P2 => [-a, b]).reverse(), [], PLASTER); m.reveal(S, o, -t, 0.03, PLASTER); caps(m, S, o, t);
  tracery(m, tr(S, 0, 0, 0.03), WING.eaves + 0.3, WEST.top - 0.7, 2.5, 1.5, (y) => { const k = 1 - Math.max(0, y - WING.eaves - 0.8) / (WEST.top - WING.eaves); return [-(rear - mid - 0.7) * k, (mid - 0.7) * k]; });
  block(m, S, -0.55, 0.55, WEST.top + 0.14, WEST.top + 0.3, -t - 0.05, 0.1, CAP); { const c = V(0, 0, -t / 2).applyMatrix4(S); m.loft(c.x, c.z, [[0.4, WEST.top + 0.3], [0.2, WEST.top + 0.55], [0.3, WEST.top + 0.75], [0, WEST.finial]], 4, CAP); }
}

export function newTownHall(m: Mason): void { tower(m); crown(m); wing(m); }
