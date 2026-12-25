// Chrám sv. Mikuláše na Malé Straně v Ultra: zvlněné průčelí se sloupy a balustrádou, štít s volutami, dvoupatrové boky,
// osmiboký tambur s kompozitními pilastry, měděná kupole s oválnými vikýři a lucerna. Rozměry sdílí s běžným modelem
// (mikulasPlan.ts). Sochy zastupují obecní světci ze sady `brana`, kartuše a nápisová deska nejsou kopie skutečných.
import * as THREE from 'three';
import { CENTRE, CHOIR, COLUMN, COLUMNS, DOME, FLECHE, GABLE, LINK, NAVE, ROOF, SIDE_BAY, WAVE, Y } from '../../mikulasPlan';
import { GLASS, GOLD, IRON } from './gothic';
import { at, ellipse, jambs, ngon, roundArch, shift, type Mason, type P2, type Stone } from './mason';
import { ATTIC_BASE, leaf, lettering, turned, volute } from './ornament';
import { V, block, bud, palace, tr } from './palace';
import type { Statues } from './statues';
import { DARK, DOORS, FIGURE, FOOT, MOULD, PALE, PLASTER, SAND, SEAM, SHADE, SHELL, STONE, TILES, TRIM, box, cartouche, cornice, entablature, figure, glory, lid, modillions, opening, pilaster, ribbon, span, type M4, type P3 } from './mikulasParts';

const { rail } = palace({ rustic: STONE, trim: TRIM });
/** průčelí: x = u doprava, z = d před střed lodi; jižní bok: x podél lodi */
const W = at(0, 0, 0, -Math.PI / 2), S = at(0, 0, NAVE.z), N = at(0, 0, -NAVE.z, Math.PI);
const west = (p: P2[]): P2[] => p.map(([u, d]): P2 => [-d, u]);
const sym = (p: P2[]): P2[] => [...p, ...p.filter(([u]) => u).map(([u, d]): P2 => [-u, d]).reverse()];
/** boční pole průčelí jsou vydutá, okna v nich stojí na krátkém rovném úseku */
const SIDE: P2[] = [[-15.5, 14.4], [-15.5, 17.2], [-13.2, 17.2], [-13.05, 16.75], [-12.8, 16.42], [-12.45, 16.25], [-9.75, 16.25], [-9.4, 16.42], [-9.15, 16.75], [-8.95, 17.3], [-7, 17.3]];
const LOW = sym([...SIDE, [-7, 15.9], [-5.2, 15.68], [-3.4, 15.55]]);
const MID = sym([...SIDE, [-6, 17.5], [-4.9, 17.82], [-3.9, 18.16], [-2.9, 18.48], [-1.9, 18.7], [-0.9, 18.82], [0, 18.85]]);
const UP = sym([...SIDE, [-6.6, 16.9], [-4.8, 16.95], [-3.5, 17.08], [-2.7, 17.28], [-2, 17.5]]);
const depth = (line: P2[], u: number): number => { for (let i = 1; i < line.length; i++) { const [a, b] = [line[i - 1], line[i]]; if (u <= b[0] && b[0] > a[0]) return a[1] + (b[1] - a[1]) * Math.max(0, (u - a[0]) / (b[0] - a[0])); } return line[line.length - 1][1]; };
/** zvlněná koruna průčelí jako hladká křivka */
const WAVES: P2[] = (() => { const c = new THREE.SplineCurve(WAVE.map(([u, y]) => new THREE.Vector2(u, y))).getPoints(96); return c.map((p): P2 => [p.x, p.y]); })();
const wave = (u: number): number => depth(WAVES, u);

/** stěna po lomené čáře s otvory [u, obrys] */
function facade(m: Mason, line: P2[], y0: number, y1: number | ((u: number) => number), holes: [number, P2[]][], s: Stone): void {
  const h = (u: number): number => typeof y1 === 'number' ? y1 : y1(u);
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], { m: f, len } = span(...(west([a, b]) as [P2, P2])), k = (b[0] - a[0]) / len;
    m.wall(f, [[0, y0], [len, y0], [len, h(b[0])], [0, h(a[0])]], holes.filter(([u]) => u > a[0] && u < b[0]).map(([u, p]) => shift(p, (u - a[0]) / (k || 1), 0)), s);
  }
}
/** dveře se čtvercovou mříží a stříbrnými růžicemi */
function door(m: Mason, g: M4, w: number, h: number): void {
  m.panel(g, box(w, 0, h), -0.55, DOORS); m.reveal(g, box(w, 0, h), 0.05, -0.55, SAND);
  m.fine(() => {
    const z = -0.54, nx = Math.round(w / 0.32), ny = Math.round(h / 0.32), silver: Stone = { ...IRON, color: '#8d8a83', metal: 0.6 };
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) if ((i + j) % 2 === 0) bud(m, tr(g, -w / 2 + (i + 0.5) * w / nx, (j + 0.16) * h / ny, z), w / nx * 0.8, h / ny * 0.7, 0.04, silver);
    for (const x of [0]) block(m, g, x - 0.04, x + 0.04, 0, h, z, z + 0.08, DOORS); block(m, g, -w / 2, w / 2, h * 0.62, h * 0.62 + 0.12, z, z + 0.08, DOORS);
  });
}
/** rozeklaný prohnutý fronton nad portálem se svitky */
function broken(m: Mason, g: M4, a: number, y: number, rise: number, d: number, s: Stone): void {
  for (const e of [-1, 1]) {
    const p: P2[] = Array.from({ length: 9 }, (_, i): P2 => { const t = i / 8; return [e * a * (1 - 0.72 * t), y + rise * (t * t * (3 - 2 * t))]; });
    m.trim(g, e > 0 ? p : [...p].reverse(), [[-0.12, 0], [-0.1, d * 0.6], [0.02, d * 0.75], [0.05, d], [0.16, d], [0.2, 0]], s); m.fine(() => volute(m, tr(g, e * a * 0.26, y + rise - 0.12, d * 0.55), 0.3, 0.2, s, 1.4, -e));
  }
}

const FLOOR = 3.6;
/** velká kartuše nad nápisovou deskou: štít ve svitcích, koruna a dvě okřídlené hlavičky, vysoká asi jako deska se štítem */
function grand(m: Mason, f: M4): void {
  const r = 1.6; m.plate(f, Array.from({ length: 28 }, (_, i): P2 => { const t = i / 28 * Math.PI * 2, q = 1 + 0.09 * Math.cos(t * 6); return [Math.sin(t) * r * 0.55 * q, Math.cos(t) * r * 0.72 * q]; }).reverse(), [], -0.45, 0.02, SAND); cartouche(m, f, r, SAND);
  m.fine(() => {
    m.trim(f, ellipse(0, -0.02, r * 0.4, r * 0.55, 28), [[0, 0.02], [0, 0.2], [0.07, 0.26], [0.13, 0.16], [0.15, 0]], SAND, true);
    for (const e of [-1, 1]) { // hlavičky s křídly po stranách, pod nimi závěs listů
      const p = V(e * r * 0.74, r * 0.12, 0.3).applyMatrix4(f); m.ball(p.x, p.y, p.z, 0.25, SAND, 10, 1.15); for (let k = 0; k < 4; k++) leaf(m, tr(f, e * r * 0.8, r * 0.06 + 0.04, 0.2).multiply(new THREE.Matrix4().makeRotationZ(-e * (0.5 + k * 0.42))), 0.36, 0.95 - k * 0.1, 0.2, SAND);
      for (let k = 0; k < 4; k++) bud(m, tr(f, e * (r * 0.5 - k * 0.14), -r * (0.32 + k * 0.13), 0.12), 0.32, 0.4, 0.2, SAND);
    }
    for (let i = -3; i <= 3; i++) bud(m, tr(f, i * 0.2, r * 0.72 - Math.abs(i) * 0.05, 0.08), 0.26, 0.5 - Math.abs(i) * 0.05, 0.22, SAND);
  });
}
function front(m: Mason, st: Statues): void {
  const B = SIDE_BAY, C = CENTRE, low: [number, P2[]][] = [], up: [number, P2[]][] = [];
  for (const e of [-1, 1]) {
    const f = tr(W, e * B.u, 0, 16.25), g = tr(f, 0, FLOOR), h = B.door.top - FLOOR;
    low.push([e * B.u, box(B.door.w, FLOOR, B.door.top)]); door(m, g, B.door.w, h);
    for (const q of [-1, 1]) { block(m, g, q * 1.42 - 0.3, q * 1.42 + 0.3, 0, h - 0.35, 0, 0.16, SAND); block(m, g, q * 1.42 - 0.22, q * 1.42 + 0.22, 0.4, h - 0.6, 0.16, 0.21, SAND); block(m, g, q * 1.5 - 0.34, q * 1.5 + 0.34, h - 0.35, h + 0.3, 0, 0.32, SAND); }
    block(m, g, -1.8, 1.8, h, h + 0.35, 0, 0.18, SAND); cartouche(m, tr(g, 0, h + 0.55, 0.16), 0.55, SAND);
    m.trim(g, Array.from({ length: 21 }, (_, i): P2 => { const x = 2.05 * (1 - i / 10); return [x, h + 0.45 + 0.55 * Math.cos(x / 2.05 * Math.PI / 2) ** 0.7 + (Math.abs(x) > 1.6 ? 0.1 : 0)]; }), [[-0.1, 0.1], [0, 0.3], [0.08, 0.5], [0.16, 0.56], [0.2, 0.56], [0.24, 0]], SAND);
    low.push([e * B.u, opening(m, f, { ...B.low, rise: 0.35, hood: 'scroll', strips: true, sill: false, grille: true, bold: true })]);
    up.push([e * B.u, opening(m, f, { ...B.up, rise: 0.35, hood: 'scroll', strips: true, boss: 0.62 })]);
    // drobná okna v ostění mezi bočním a středním polem
    m.fine(() => { for (const y of [5.6, 8.4, 11]) { const r = span(...(west(e < 0 ? [[-7, 17.3], [-7, 15.9]] : [[7, 15.9], [7, 17.3]]) as [P2, P2])); m.panel(tr(r.m, r.len / 2, y), box(0.7, 0, 0.8), 0.02, GLASS); m.trim(tr(r.m, r.len / 2, y), box(0.7, 0, 0.8), [[0, 0], [0, 0.05], [0.09, 0.05], [0.1, 0]], TRIM, true); } });
  }
  // hlavní portál: šambrána, římsa, nápisová deska a znak
  const c = tr(W, 0, FLOOR, 15.55), H = C.door.top - FLOOR; low.push([0, box(C.door.w, FLOOR, C.door.top)]); door(m, c, C.door.w, H);
  m.trim(c, [[C.door.w / 2, 0], [C.door.w / 2, H], [-C.door.w / 2, H], [-C.door.w / 2, 0]], [[0, 0], [0, 0.1], [0.08, 0.14], [0.3, 0.14], [0.36, 0.22], [0.44, 0.2], [0.46, 0]], TRIM);
  for (const q of [-1, 1]) { block(m, c, q * 1.98 - 0.22, q * 1.98 + 0.22, 0, H + 0.3, 0, 0.18, TRIM); block(m, c, q * 1.98 - 0.28, q * 1.98 + 0.28, H + 0.1, H + 0.75, 0, 0.36, TRIM); }
  block(m, c, -2, 2, H + 0.42, H + 0.8, 0, 0.24, TRIM); m.course(west([[2.4, 15.55], [2.4, 15.75], [-2.4, 15.75], [-2.4, 15.55]]), cornice(0.42, 0.5), FLOOR + H + 0.8, TRIM, false);
  m.plate(c, [[-2, H + 1.2], [2, H + 1.2], [1.35, H + 3.15], [-1.35, H + 3.15]], [], 0, 0.14, TRIM); m.plate(c, [[-1.25, H + 1.5], [1.25, H + 1.5], [1.05, H + 2.75], [-1.05, H + 2.75]], [], 0.14, 0.2, { ...DOORS, color: '#3f4731' });
  m.fine(() => { for (const [y, w] of [[1.75, 1.9], [2.05, 1.6], [2.35, 1.2]]) for (let i = 0; i < 9; i++) if ((i * 7 + Math.round(y * 20)) % 5) m.panel(tr(c, (i - 4) * w / 9, H + y), box(w / 12, 0, 0.13), 0.21, GOLD); });
  broken(m, c, 2.3, H + 1.3, 1.95, 0.42, TRIM); grand(m, tr(c, 0, H + 3.6, 0.55));
  // velké okno prochází do vlny koruny
  const g = tr(W, 0, 0, 17.5); up.push([0, opening(m, g, { ...C.window, hood: 'arch', sill: false, muntins: [5, 11] })]);
  facade(m, LOW, -m.under, Y.mid, low, STONE); facade(m, UP, Y.mid - 0.1, wave, up, STONE);
  // sokl a schodiště po celé šířce, ke kostelu klesá náměstí doprava
  const foot = (p: P2[]): void => ribbon(m, west(p), 0, [[0.22, -m.under], [0.22, Y.plinth - 0.35], [0.16, Y.plinth - 0.2], [0.16, Y.plinth - 0.06], [0.02, Y.plinth]], SAND);
  const cut = LOW.filter(([u]) => u <= -12.2); foot(cut); foot(cut.map(([u, d]): P2 => [-u, d]).reverse()); for (const e of [-1, 1]) foot(LOW.filter(([u]) => e < 0 ? u >= -10 && u <= -3.4 : u <= 10 && u >= 3.4));
  const stair: P2[] = sym([[-13, 17.5], [-9, 17.6], [-6, 17.9], [-3, 18.2], [0, 18.3]]), ground = Math.min(...[-12, 0, 12].map((u) => m.ground(-19.5, u))), n = Math.min(8, Math.max(2, Math.ceil((FLOOR - ground) / 0.16)));
  const steps: P2[] = [[n * 0.36, -m.under]]; for (let i = n; i > 0; i--) steps.push([i * 0.36, FLOOR - i * 0.16], [(i - 1) * 0.36, FLOOR - i * 0.16]); steps.push([0, FLOOR]);
  const q = west(stair); ribbon(m, [[-14.4, -13.1], ...q, [-14.4, 13.1]], 0, steps, SAND); m.mesh(new THREE.ShapeGeometry(new THREE.Shape([...stair, [13, 14], [-13, 14]].map(([u, d]) => new THREE.Vector2(u, -d)))), new THREE.Matrix4().makeRotationY(-Math.PI / 2).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)).setPosition(0, FLOOR, 0), SAND);
  // řády pilastrů: přízemí iónské, patro kompozitní
  for (const e of [-1, 1]) {
    for (const [u, w, d] of [[14.35, 1.75, 17.2], [7.95, 1.5, 17.3]] as const) {
      const f = tr(W, e * u, 0, d); pilaster(m, f, w, Y.plinth - 0.1, Y.cap, 0.14, { cap: 'i', h: 0.95 }); entablature(m, f, w, Y.cap, Y.frieze, 0.14, TRIM);
      pilaster(m, f, w, Y.mid + 0.1, Y.cap2 + 0.2, 0.12, { foot: 1.3, h: 1.45 }); entablature(m, f, w, Y.cap2 + 0.2, Y.frieze2, 0.12, TRIM);
    }
    { const f = at(-15.8, 0, e * 15.5, e > 0 ? 0 : Math.PI); if (e > 0) { pilaster(m, f, 1.9, Y.plinth - 0.1, Y.cap, 0.14, { cap: 'i', h: 0.95 }); pilaster(m, f, 1.9, Y.mid + 0.1, Y.cap2 + 0.2, 0.12, { foot: 1.3, h: 1.45 }); entablature(m, f, 1.9, Y.cap, Y.frieze, 0.14, TRIM); entablature(m, f, 1.9, Y.cap2 + 0.2, Y.frieze2, 0.12, TRIM); } }
    for (const u of [5.75, 4.25]) { const f = tr(W, e * u, 0, 16.92 + (u < 5 ? 0.08 : 0)); pilaster(m, f, 0.95, Y.mid, Y.cap2 + 0.2, 0.14, { foot: 1.4, h: 1.25 }); entablature(m, f, 0.95, Y.cap2 + 0.2, Y.frieze2, 0.14, TRIM); }
    { const f = tr(W, e * 2.75, 0, 17.3); block(m, f, -0.28, 0.28, Y.mid, Y.cap2 + 0.2, 0, 0.16, STONE); entablature(m, f, 0.62, Y.cap2 + 0.2, Y.frieze2, 0.14, TRIM); }
    // dvojice iónských sloupů s kladím
    for (const [u, d] of COLUMNS) {
      const x = -d, z = e * u, f = tr(W, e * u, 0, d); block(m, f, -0.85, 0.85, -m.under, 4.15, -0.85, 0.85, SAND); block(m, f, -0.95, 0.95, 4.15, 4.4, -0.95, 0.95, SAND); turned(m, x, z, 4.4, ATTIC_BASE, TRIM, 20, COLUMN);
      m.loft(x, z, [[COLUMN, 4.9], [COLUMN, 6.6], [COLUMN * 0.95, 9.2], [COLUMN * 0.86, Y.cap - 0.75]], 24, STONE, 0, true); m.loft(x, z, [[COLUMN * 0.86, Y.cap - 0.75], [COLUMN * 0.98, Y.cap - 0.68], [COLUMN * 0.88, Y.cap - 0.6], [COLUMN * 1.15, Y.cap - 0.35]], 20, TRIM, 0, true);
      block(m, f, -0.66, 0.66, Y.cap - 0.3, Y.cap, -0.66, 0.66, TRIM); m.fine(() => { for (const t of [-1, 1]) { volute(m, tr(f, t * 0.52, Y.cap - 0.48, 0.42), 0.3, 0.16, TRIM, 1.5, t); m.rod(V(t * 0.52, Y.cap - 0.48, -0.45).applyMatrix4(f), V(t * 0.52, Y.cap - 0.48, 0.44).applyMatrix4(f), 0.2, TRIM, 8); } bud(m, tr(f, 0, Y.cap - 0.75, 0.5), 0.5, 0.4, 0.12, TRIM); });
    }
    const pair = tr(W, e * 5.45, 0, 0); for (const [y0, y1, o] of [[Y.cap, Y.cap + 0.35, 0], [Y.cap + 0.35, Y.cap + 0.75, 0.05], [Y.cap + 0.75, Y.frieze, 0.12]]) block(m, pair, -1.5 - o, 1.52, y0, y1, 15.6, 17.75 + o, TRIM);
    // konzoly pod vyklenutým středem balustrády
    m.fine(() => { for (const u of [1.2, 2.9]) for (const t of [-0.32, 0.32]) { const f = tr(W, e * u + t, Y.frieze - 0.35, depth(MID, u) - 0.75).multiply(at(0, 0, 0, t > 0 ? Math.PI / 2 : -Math.PI / 2)); volute(m, f, 0.6, 0.08, TRIM, 1.5, t > 0 ? -1 : 1); } });
    for (const u of [1.2, 2.9]) block(m, tr(W, e * u, 0, 0), -0.32, 0.32, Y.frieze - 0.75, Y.frieze, 15.6, depth(MID, u) - 0.55, TRIM);
  }
  // podhled a terasa balustrády
  const mid = west(MID), rim = MID.filter(([u]) => Math.abs(u) <= 7 && u !== undefined).filter(([u, d]) => Math.abs(u) < 7 || d === 17.3);
  for (const [y, flip] of [[Y.frieze, 1], [Y.mid + 0.02, 0]] as const) for (let i = 1; i < rim.length; i++) { const [a, b] = [rim[i - 1], rim[i]], z = flip ? 15.4 : 16.7, p = [V(-a[1], y, a[0]), V(-b[1], y, b[0]), V(-z, y, b[0]), V(-z, y, a[0])]; if (flip) m.quad(p[3], p[2], p[1], p[0], { ...TRIM, ao: 0.6 }); else m.quad(p[0], p[1], p[2], p[3], TRIM); }
  const cor = cornice(Y.mid - Y.frieze, 0.85); ribbon(m, mid, Y.frieze, cor, TRIM); ribbon(m, mid, Y.frieze, lid(Y.mid - Y.frieze, 0.85, 0), TRIM);
  // zábradlí běží po oblouku římsy, kuželky po celé délce mezi podstavci soch
  const run = west(Array.from({ length: 13 }, (_, i): P2 => { const u = -4.15 + i * 8.3 / 12; return [u, depth(MID, u) + 0.42]; })).reverse(); m.course(run, [[0.2, 0], [0.2, 0.24], [-0.18, 0.24], [-0.18, 0]], Y.mid, TRIM, false); m.course(run, [[-0.18, 1.08], [0.18, 1.08], [0.24, 1.17], [0.2, 1.3], [-0.18, 1.3], [-0.18, 1.08]], Y.mid, TRIM, false);
  for (let i = 0; i < 20; i++) { const u = (i - 9.5) * 0.42, [x, z] = west([[u, depth(MID, u) + 0.42]])[0]; m.loft(x, z, [[0.08, Y.mid + 0.24], [0.14, Y.mid + 0.5], [0.06, Y.mid + 0.8], [0.11, Y.mid + 1.08]], 6, TRIM, 0, true); }
  for (const e of [-1, 1]) rail(m, west([5.2, 5.6].map((u): P2 => [e * u, depth(MID, u) + 0.42])), Y.mid, 1.3, false, TRIM);
  for (const e of [-1, 1]) for (const [u, id] of [[6.15, e < 0 ? 'biskup' : 'svetice'], [4.6, e < 0 ? 'salvator' : 'kniha']] as const) { const d = depth(MID, u) + 0.35, f = tr(W, e * u, Y.mid + 1.3, d); block(m, tr(W, e * u, 0, d), -0.48, 0.48, Y.mid, Y.mid + 1.42, -0.45, 0.32, TRIM); figure(m, st, id, tr(f, 0, 0.12, -0.08).multiply(at(0, 0, 0, e * 0.25)), 2.75, FIGURE); }
  // římsa s konzolami, nad ní zvlněná koruna krytá taškami
  const line = [...new Set([...UP.map(([u]) => u), ...WAVES.map(([u]) => u)])].sort((a, b) => a - b).filter((u, i, l) => !i || u - l[i - 1] > 0.05), top = (d: number): P2[] => line.map((u): P2 => [u, depth(UP, u) + d]);
  for (const e of [-1, 1]) { const part = west(UP.filter(([u]) => e < 0 ? u <= -2 : u >= 2)); ribbon(m, part, Y.frieze2, cornice(1.1, 0.78), TRIM); ribbon(m, part, Y.frieze2, lid(1.1, 0.78, 0), TRIM); modillions(m, part, Y.frieze2 + 0.55, 0.85, 0.6, TRIM, 0.24, 0.3); }
  const crown = west(top(0)), ys = line.map(wave); ribbon(m, crown, ys, [[0, -0.75], [0.06, -0.7], [0.1, -0.52], [0.3, -0.45], [0.62, -0.4], [0.64, -0.18], [0.78, -0.08], [0.8, 0]], TRIM); ribbon(m, crown, ys, [[0.8, 0], [0.88, 0], [0.88, 0.07], [-0.6, 0.32]], TILES);
  m.fine(() => { for (let i = 1; i < crown.length; i++) { const [a, b] = [crown[i - 1], crown[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.round(l / 0.24)); for (let j = 0; j < k; j++) { const t = (j + 0.5) / k, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, y = ys[i - 1] + (ys[i] - ys[i - 1]) * t; m.rod(V(x - 0.9, y + 0.07, z), V(x + 0.5, y + 0.33, z), 0.09, TILES, 5); } } });
  // šikmá stříška za korunou k patě štítu
  for (let i = 1; i < line.length; i++) { const u = line[i - 1], v = line[i]; m.quad(V(-depth(UP, u) + 0.6, wave(u) + 0.32, u), V(-depth(UP, v) + 0.6, wave(v) + 0.32, v), V(-14.6, Y.crown + 0.3, v), V(-14.6, Y.crown + 0.3, u), TILES); }
  cartouche(m, tr(W, 0, 26.1, 18.2), 1.05, SAND); m.fine(() => { for (const e of [-1, 1]) m.rod(V(-18.5, 25.4, e * 0.25), V(-18.5, 27, e * 0.95), 0.035, GOLD, 5); m.ball(-18.45, 27.25, 0, 0.17, GOLD, 8); });
}

/** hranaté těleso z obrysu v rovině průčelí */
function board(m: Mason, p: P2[], holes: P2[][], z0: number, z1: number, s: Stone): void {
  m.wall(W, p, holes, s, z1); m.wall(W.clone().multiply(at(0, 0, z0, Math.PI)), p.map(([x, y]): P2 => [-x, y]).reverse(), [], s);
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], q = (c: P2, z: number) => V(c[0], c[1], z).applyMatrix4(W); m.quad(q(a, z1), q(a, z0), q(b, z0), q(b, z1), s); }
}
/** líc křídel štítu: za balustrádou atiky, těsně před čelem střechy */
const WING = 14.42;
function gable(m: Mason, st: Statues): void {
  const G = GABLE, arc = new THREE.SplineCurve(G.arc.map(([u, y]) => new THREE.Vector2(u, y))).getPoints(36).map((p): P2 => [p.x, p.y]), F = tr(W, 0, 0, G.d), nw = 2.6, nh = 5.2, ny = 30.6, niche = roundArch(nw, nh - nw / 2, 14);
  board(m, [[-G.half, Y.crown], [G.half, Y.crown], [G.half, 35.4], ...arc.map(([u, y]): P2 => [u * 0.94, y - 0.3]).reverse(), [-G.half, 35.4]], [shift(niche, 0, ny)], G.back, G.d, STONE);
  // výklenek s lasturou a biskupem
  const g = tr(F, 0, ny); m.reveal(g, niche, 0, -1, STONE, 0.12); m.panel(g, niche, -0.98, SHADE); m.trim(g, jambs(niche), [[0, 0], [0, 0.1], [0.1, 0.1], [0.14, 0.18], [0.24, 0.16], [0.26, 0]], TRIM);
  m.fine(() => { for (let i = 0; i < 9; i++) { const a = (i - 4) * 0.36; leaf(m, tr(g, 0, nh - nw / 2 - 0.15, -0.9).multiply(new THREE.Matrix4().makeRotationZ(-a)), 0.42, 1.2, 0.22, TRIM); } });
  block(m, g, -0.75, 0.75, -1.5, -0.2, 0, 0.5, TRIM); block(m, g, -0.9, 0.9, -0.2, 0, -0.9, 0.62, TRIM); block(m, g, -0.6, 0.6, 0, 0.3, -0.7, 0.25, TRIM); figure(m, st, 'biskup', tr(g, 0, 0.3, -0.25), 3.3, FIGURE);
  for (const e of [-1, 1]) {
    for (const [u, w] of [[5.45, 1.15], [3.75, 0.95], [2.15, 0.7]] as const) {
      const f = tr(F, e * u, 0); block(m, f, -w / 2 - 0.12, w / 2 + 0.12, 26.5, 29, 0, 0.2, STONE); block(m, f, -w / 2 - 0.18, w / 2 + 0.18, 29, 29.2, 0, 0.26, TRIM); block(m, f, -w / 2, w / 2, 29.2, 34, 0, 0.14, STONE); block(m, f, -w / 2 - 0.12, w / 2 + 0.12, 34, 34.5, 0, 0.28, TRIM);
      m.fine(() => { for (const t of w > 0.8 ? [-0.24, 0.24] : [0]) for (let i = 0; i < 4; i++) bud(m, tr(f, t * w, 33.5 - i * 0.36, 0.14), 0.24, 0.42, 0.11, TRIM); for (const t of [-1, 1]) volute(m, tr(f, t * w * 0.42, 34.2, 0.2), 0.16, 0.12, TRIM, 1.2, t); }); entablature(m, f, w, 34.5, 35.4, 0.16, TRIM);
    }
    // křídla s volutami, balustráda atiky a nárožní světci
    const v = new THREE.SplineCurve(G.volute.slice(2).map(([u, y]) => new THREE.Vector2(u, y))).getPoints(20).map((p): P2 => [p.x, p.y]), p = [G.volute[0], G.volute[1], ...v].map(([u, y]): P2 => [e * u, y]);
    board(m, e > 0 ? p : [...p].reverse(), [], WING - 1, WING, STONE); const lip = v.map(([u, y]): P2 => [e * u, y]); m.trim(tr(W, 0, 0, WING), e > 0 ? lip : [...lip].reverse(), [[-0.05, -0.1], [-0.05, 0.1], [0.08, 0.2], [0.2, 0.2], [0.22, -1.1]], TRIM);
    volute(m, tr(W, e * 7.35, 32.2, WING), 0.85, 0.24, TRIM, 1.7, -e); volute(m, tr(W, e * 8.1, 31, WING), 1.1, 0.26, TRIM, 1.8, e); m.fine(() => leaf(m, tr(W, e * 7.3, 32.6, WING + 0.02), 0.8, 1.6, 0.2, TRIM));
    block(m, tr(W, e * 11.35, 0, 0), -4.2, 4.2, Y.crown - 0.2, Y.attic, 14.3, 15.5, STONE); block(m, tr(W, e * 11.35, 0, 0), -4.25, 4.25, Y.attic - 0.28, Y.attic, 14.3, 15.66, TRIM);
    rail(m, west([[e * 11 - 3, 15.1], [e * 11 + 3, 15.1]]).reverse(), Y.attic, Y.rail - Y.attic, false, TRIM);
    for (const [u, id] of [[14.6, e < 0 ? 'josef' : 'kniha'], [7.5, e < 0 ? 'svetice' : 'kral']] as const) { const f = tr(W, e * u, 0, 15.1); block(m, f, -0.62, 0.62, Y.crown, Y.rail + 0.1, -0.62, 0.62, STONE); block(m, f, -0.74, 0.74, Y.rail + 0.1, Y.rail + 0.35, -0.74, 0.74, TRIM); figure(m, st, id, tr(f, 0, Y.rail + 0.35).multiply(at(0, 0, 0, e * 0.35)), 2.9, FIGURE); m.fine(() => { for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; m.ball(...V(Math.sin(a) * 0.32, Y.rail + 3.25 + Math.cos(a) * 0.32, -0.12).applyMatrix4(f).toArray() as P3, 0.05, GOLD, 5); } }); }
    for (const [u, y0, y1] of G.vases) { const h = y1 - y0, V0: P2[] = [[0.42, -0.3], [0.42, 0], [0.24, 0.06], [0.2, 0.16], [0.42, 0.3], [0.5, 0.42], [0.3, 0.52], [0.2, 0.56], [0.36, 0.66], [0.3, 0.74], [0.14, 0.8], [0.24, 0.86], [0.12, 0.9]]; m.loft(-15.6, e * u, V0.map(([r, t]): P2 => [r, y0 + t * h]), 14, FIGURE, 0, true); m.fine(() => { for (let i = 0; i < 5; i++) bud(m, at(-15.6, y0 + 0.86 * h, e * u, i * 1.257).multiply(at(0, 0, 0.06)), 0.16, 0.6, 0.06, GOLD); }); }
  }
  // zalomená římsa a oblouk štítu, za ním krátká plechová střecha
  const back = G.d - G.back + 0.6, A = [...arc].reverse(); m.trim(F, A, [[-0.7, 0], [-0.62, 0.14], [-0.46, 0.2], [-0.42, 0.42], [-0.3, 0.48], [-0.26, 0.74], [-0.08, 0.86], [0, 0.88]], TRIM); m.trim(F, A, [[0, 0.88], [0.05, 0.9], [0.08, 0.9], [0.14, -back]], SEAM);
  for (const e of [-1, 1]) { const q = west([[e * 3.05, G.d], [e * 6.4, G.d], [e * 6.4, G.back]]); ribbon(m, e > 0 ? q : q.map(([x, z]): P2 => [x, z]).reverse(), 35.35, cornice(0.62, 0.7), TRIM); }
  modillions(m, west([[3.1, G.d], [6.4, G.d]]), 35.7, 0.62, 0.52, TRIM, 0.18, 0.2); modillions(m, west([[-6.4, G.d], [-3.1, G.d]]), 35.7, 0.62, 0.52, TRIM, 0.18, 0.2);
  // monogram s paprsky
  m.fine(() => { const s = tr(F, 0, 36.9, 0.05); lettering(m, tr(s, 0, 0, 0.03), 'IHS', 0.95, GOLD, 0.17); block(m, s, -0.06, 0.06, 0.6, 1.75, 0, 0.09, GOLD); block(m, s, -0.34, 0.34, 1.32, 1.43, 0, 0.09, GOLD); for (const a of [-0.35, 0, 0.35]) m.panel(tr(s, 0, -0.62).multiply(new THREE.Matrix4().makeRotationZ(a)), [[-0.03, 0], [0.03, 0], [0.08, 0.5], [-0.08, 0.5]], 0.05, GOLD);
    for (let i = 0; i < 18; i++) { const a = (i + 0.5) / 18 * Math.PI * 2, r = 1.35 + (i % 2) * 0.3; if (Math.abs(Math.sin(a)) < 0.25) continue; m.panel(tr(s, 0, 0.45).multiply(new THREE.Matrix4().makeRotationZ(-a)), [[-0.05, 1.08], [0.05, 1.08], [0, r + 0.28]], 0.03, GOLD); } });
  // zlatý kříž s paprsky
  const X = -15.6; m.box(X, 0, 1.4, 1.5, Y.top - 0.2, Y.top + 0.5, DARK); m.loft(X, 0, [[1.1, Y.top + 0.5], [0.4, Y.top + 1]], 4, DARK, Math.PI / 4); m.box(X, 0, 0.14, 0.24, Y.top + 0.9, Y.cross, GOLD); m.box(X, 0, 0.14, 1.75, 41.8, 42.04, GOLD);
  for (const [z, y] of [[-0.92, 41.92], [0.92, 41.92], [0, Y.cross]]) m.ball(X, y, z, 0.17, GOLD, 8); m.fine(() => { for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4; m.rod(V(X, 41.92 + Math.cos(a) * 0.15, Math.sin(a) * 0.15), V(X, 41.92 + Math.cos(a) * 0.72, Math.sin(a) * 0.72), 0.03, GOLD, 4, 0.008); } });
}

/** boky lodi ve dvou řádech, balustráda, presbytář a střechy */
function nave(m: Mason, st: Statues): void {
  const Q = NAVE, z = Q.z, holes: P2[][] = [], jog: P2[] = [[Q.x0, z]];
  for (const x of Q.piers) jog.push([x - 0.62, z], [x - 0.62, z + 0.18], [x + 0.62, z + 0.18], [x + 0.62, z]); jog.push([Q.x1, z]);
  for (const [i, x] of Q.axes.entries()) {
    const f = tr(S, x, 0); holes.push(shift(opening(m, f, { ...Q.low, rise: 0.8, hood: 'scroll', strips: true, bold: true, grille: true, s: MOULD, boss: i < 2 || i === 6 ? 0.6 : 0.34 }), x, 0), shift(opening(m, f, { ...Q.up, rise: 0.8, hood: 'scroll', strips: true, bold: true, s: MOULD, boss: 0.55 }), x, 0));
    const y = Math.max(m.ground(x, z + 1.5), -2.5) + 0.55; block(m, f, -0.75, 0.75, y - 0.12, y + 1.5, 0.2, 0.36, FOOT); m.panel(f, shift(box(1, 0, 1.25), 0, y), 0.365, GLASS); m.fine(() => { for (let k = -2; k <= 2; k++) block(m, f, k * 0.2 - 0.014, k * 0.2 + 0.014, y, y + 1.25, 0.37, 0.4, IRON); for (const t of [0.3, 0.65, 1]) block(m, f, -0.5, 0.5, y + t, y + t + 0.03, 0.37, 0.4, IRON); });
    // sklípkové průduchy atiky
    const o = tr(S, x, 26.1), c = roundArch(1.15, 0.75, 10); m.panel(o, c, 0.03, SHADE); m.trim(o, c, [[0, 0], [0, 0.08], [0.12, 0.08], [0.14, 0]], MOULD, true);
  }
  m.wall(S, [[Q.x0, -m.under], [Q.x1, -m.under], [Q.x1, Y.attic], [-15.2, Y.attic], [-15.2, Y.crown], [Q.x0, Y.crown]], holes, PLASTER);
  ribbon(m, jog, 0, [[0.34, -m.under], [0.34, Y.plinth - 0.75], [0.26, Y.plinth - 0.6], [0.26, Y.plinth - 0.1], [0.12, Y.plinth], [0, Y.plinth + 0.03]], FOOT);
  ribbon(m, jog, Y.frieze, cornice(Y.mid - Y.frieze, 0.72), MOULD); ribbon(m, jog, Y.frieze, lid(Y.mid - Y.frieze, 0.72, 0), MOULD); ribbon(m, jog, Y.frieze2, cornice(1.2, 0.95), MOULD); ribbon(m, jog, Y.frieze2, lid(1.2, 0.95, 0), SEAM);
  modillions(m, [[Q.x0, z], [Q.x1, z]], Y.frieze2 + 0.6, 0.72, 0.8, MOULD, 0.22, 0.3); ribbon(m, jog, Y.mid + 1.1, [[0, 0], [0.12, 0.03], [0.14, 0.16], [0, 0.2]], MOULD); ribbon(m, [[-15.2, z], ...jog.slice(9)], Y.attic - 0.3, cornice(0.3, 0.3), MOULD);
  for (const x of Q.piers) { const f = tr(S, x, 0); pilaster(m, f, 1.05, Y.plinth + 0.02, Y.cap, 0.2, { cap: 'i', s: PALE, t: MOULD, h: 0.85, foot: 0.5 }); entablature(m, f, 1.05, Y.cap, Y.frieze, 0.2, MOULD); pilaster(m, f, 1.05, Y.mid + 0.1, Y.cap2 + 0.2, 0.2, { s: PALE, t: MOULD, h: 1.2, foot: 1.1 }); entablature(m, f, 1.05, Y.cap2 + 0.2, Y.frieze2, 0.2, MOULD); block(m, f, -0.6, 0.6, Y.crown, Y.rail + 0.06, -0.7, 0.12, PLASTER); }
  // balustráda se přerušuje pilíři atiky
  const cuts = [-14, ...Q.piers.slice(1), Q.x1]; for (let i = 1; i < cuts.length; i++) if (cuts[i] - cuts[i - 1] > 3) rail(m, [[cuts[i], z - 0.3], [cuts[i - 1], z - 0.3]], Y.attic, Y.rail - Y.attic, false, MOULD);
  m.quad(V(Q.x0 + 2.5, Y.attic, z), V(Q.x1, Y.attic, z), V(Q.x1, Y.eave, ROOF.half - 0.2), V(Q.x0 + 2.5, Y.eave, ROOF.half - 0.2), SEAM);
  figure(m, st, 'salvator', at(32.3, Y.rail + 0.1, z - 0.35, 0), 2.8, FIGURE); figure(m, st, 'josef', at(23.7, 6.6, z + 0.62, 0).multiply(at(0, 0, 0)), 2.9, SAND); block(m, tr(S, 23.7, 0), -0.8, 0.8, 5.6, 6.6, 0, 1, SAND);
  // presbytář a severní bok
  const choir = CHOIR.map(([x, y]): P2 => [x, y]), north: P2[] = [[28, -z + 0.2], [Q.x0, -z]];
  for (const p of [choir, north]) {
    for (let i = 1; i < p.length; i++) {
      const { m: f, len } = span(p[i - 1], p[i]), n = len > 5 ? Math.round(len / 6.5) : 0, h: P2[][] = [];
      for (let k = 0; k < n; k++) { const x = (k + 0.5) * len / n, w = tr(f, x, 0); if (p === north && k > 3) break; /* dál stojí spojovací křídlo */ if (p === choir) h.push(shift(opening(m, w, { w: 1.4, y: 6.4, top: 9.4, rise: 0.4, hood: 'none', s: MOULD }), x, 0)); h.push(shift(opening(m, w, { w: 1.6, y: 17.4, top: 21.6, rise: 0.8, hood: p === choir ? 'arch' : 'none', s: MOULD }), x, 0)); }
      m.wall(f, p === north ? [[0, -m.under], [len, -m.under], [len, Y.crown], [len - 2, Y.crown], [len - 2, Y.attic], [0, Y.attic]] : [[0, -m.under], [len, -m.under], [len, Y.attic], [0, Y.attic]], h, PLASTER);
      for (let k = 0; k <= n && n; k++) { if (p === north && k > 4 && k < n) continue; const w = tr(f, Math.min(len - 0.55, Math.max(0.55, k * len / n)), 0); pilaster(m, w, 0.95, Y.mid, Y.cap2 + 0.2, 0.14, { s: PALE, t: MOULD, foot: 0.8, h: 1 }); pilaster(m, w, 0.95, Y.plinth, Y.cap, 0.14, { cap: 'i', s: PALE, t: MOULD, h: 0.8 }); }
    }
    ribbon(m, p, 0, [[0.26, -m.under], [0.26, Y.plinth - 0.3], [0, Y.plinth]], FOOT); ribbon(m, p, Y.frieze, cornice(Y.mid - Y.frieze, 0.72), MOULD); ribbon(m, p, Y.frieze, lid(Y.mid - Y.frieze, 0.72, 0), MOULD); ribbon(m, p, Y.frieze2, cornice(1.2, 0.95), MOULD); ribbon(m, p, Y.frieze2, lid(1.2, 0.95, 0), SEAM); ribbon(m, p === north ? [north[0], [-15.2, -z]] : p, Y.attic - 0.25, [...cornice(0.35, 0.35), [0.35, 0.36], [-1.4, 0.5]], SEAM);
  }
  // spojovací křídlo k sousední fakultě uzavírá mezeru vedle průčelí
  const L = LINK, link = L.line.map(([x, y]): P2 => [x, y]), tops = [L.top, L.eave, L.eave, L.top];
  for (let i = 1; i < link.length; i++) {
    const { m: f, len } = span(link[i - 1], link[i]), h: P2[][] = [], u = L.window.x - link[2][1];
    if (i === 3) for (const [y, top, rise] of L.window.rows) h.push(shift(opening(m, tr(f, u, 0), { w: L.window.w, y, top, rise, hood: 'none', s: MOULD }), u, 0));
    m.wall(f, [[0, -m.under], [len, -m.under], [len, tops[i]], [0, tops[i - 1]]], h, PLASTER);
  }
  m.quad(V(link[3][0], L.top, link[3][1]), V(link[0][0], L.top, link[0][1]), V(link[1][0], L.eave, link[1][1]), V(link[2][0], L.eave, link[2][1]), TILES);
  // střechy v taškách, hřebenáče, žlaby a vikýřky
  const e = ROOF.half, x0 = ROOF.x0, lx = DOME.x - 9, C = 28.6, r = ROOF.choir, R = Y.ridge, E = Y.eave, faces: P3[][] = [
    [[x0, E, e], [lx, E, e], [lx, R, 0], [x0, R, 0]], [[lx, E, -e], [x0, E, -e], [x0, R, 0], [lx, R, 0]], [[C, E, -e], [lx, E, -e], [lx, r, 0], [C, r, 0]], [[lx, E, e], [40.5, E, e], [40.5, r, 0], [lx, r, 0]], [[40.5, E, e], [48.8, E, 6.3], [45.5, r, 0], [40.5, r, 0]],
    [[48.8, E, 6.3], [48.8, E, -18.8], [45.5, r, -6], [45.5, r, 0]], [[48.8, E, -18.8], [C, E, -18.8], [C, r, -6], [45.5, r, -6]]];
  m.quad(V(C, E, -e), V(C, r, 0), V(C, r, -6), V(C, E, -18.8), PLASTER); // štít širší střechy presbytáře nad střechou lodi
  for (const f of faces) { const [a, b, c, d] = f.map((p) => V(...p)); m.quad(a, b, c, d, TILES); }
  m.quad(V(Q.x1, Y.attic, -z), V(x0, Y.attic, -z), V(x0, E, -e + 0.2), V(Q.x1, E, -e + 0.2), SEAM);
  m.rod(V(x0, R + 0.04, 0), V(lx, R + 0.04, 0), 0.17, TILES, 8); m.rod(V(lx, r + 0.04, 0), V(45.5, r + 0.04, 0), 0.17, TILES, 8); m.rod(V(45.5, r, 0), V(48.8, E, 6.3), 0.15, TILES, 6); m.rod(V(45.5, r, -6), V(48.8, E, -18.8), 0.15, TILES, 6); m.panel(at(lx, 0, 0, Math.PI / 2), [[-e, E], [e, E], [0, R]], 0, PLASTER);
  for (const [x, t, k] of [[-9, 0.35, 0.7], [-4, 0.35, 0.7], [1, 0.35, 0.7], [6, 0.35, 0.7], [11, 0.35, 0.7], [16, 0.35, 0.7], [-6.5, 0.7, 0.6], [-0.5, 0.7, 0.6], [5.5, 0.7, 0.6], [11.5, 0.7, 0.6], [13, 0.14, 1.3]] as const) for (const s of [-1, 1]) {
    const y = E + (R - E) * t, d = e * (1 - t), f = at(x, y, s * d, s > 0 ? 0 : Math.PI), q = (a: number, b: number, c: number) => V(a, b, c).applyMatrix4(f), slope = (R - E) / e, h = 0.42 * k, w = 0.6 * k; // zešikmená tašková stříška nad štěrbinou
    m.panel(f, box(2 * w, 0, h), 0, { ...SHADE, ao: 0.3 }); m.quad(q(-w - 0.1, h, 0.16), q(w + 0.1, h, 0.16), q(w + 0.1, h + 1.1 * k * slope * 0.55, -1.1 * k), q(-w - 0.1, h + 1.1 * k * slope * 0.55, -1.1 * k), TILES); for (const o of [-1, 1]) m.tri(q(o * w, 0, 0), o > 0 ? q(o * w, h * 1.2, -h / slope - 0.3) : q(o * w, h, 0), o > 0 ? q(o * w, h, 0) : q(o * w, h * 1.2, -h / slope - 0.3), TILES);
  }
  fleche(m);
}
/** měděný sanktusník: podsada, prolomená osmiboká lucernička a cibulka */
function fleche(m: Mason): void {
  const { x, z, r, y0, open: o, y1 } = FLECHE, copper = SHELL; m.loft(x, z, [[r * 0.82, y0], [r * 0.82, o - 3.4], [r * 1.02, o - 3.2], [r * 1.04, o - 3], [r * 0.66, o - 2.3]], 8, copper);
  for (const p of ngon(x, z, 1.02, 8)) m.rod(V(p[0], o - 2.4, p[1]), V(p[0], o + 0.05, p[1]), 0.13, copper, 6); m.loft(x, z, [[0.7, o - 2.4], [0.7, o]], 8, { ...SHADE, color: '#38423d' }); m.course(ngon(x, z, 1.1, 8), [[0, 0], [0.12, 0.05], [0.14, 0.2], [0, 0.24]], o - 2.3, SEAM);
  m.loft(x, z, [[1.1, o], [1.45, o + 0.12], [1.6, o + 0.28], [1.2, o + 0.6], [0.85, o + 1.1], [0.6, o + 1.75], [0.68, o + 1.85], [0.62, o + 1.95]], 8, copper); m.loft(x, z, [[0.62, o + 1.95], [0.98, o + 2.4], [1.06, o + 2.8], [0.92, o + 3.3], [0.5, o + 3.8], [0.24, o + 4.2], [0.34, o + 4.4], [0.2, o + 4.7], [0.1, o + 5.4]], 16, copper, 0, true);
  m.ball(x, o + 5.6, z, 0.26, GOLD, 10); m.rod(V(x, o + 5.7, z), V(x, y1, z), 0.05, GOLD, 5); m.rod(V(x, y1 - 0.6, z - 0.42), V(x, y1 - 0.6, z + 0.42), 0.045, GOLD, 5);
}

function dome(m: Mason, st: Statues): void {
  const D = DOME, { x, z } = D, half = 0.27, P = (a: number, r: number): P2 => [x + r * Math.sin(a), z + r * Math.cos(a)], jog = (r: number, o: number): P2[] => Array.from({ length: 8 }, (_, i) => { const a = i * Math.PI / 4, b = a + Math.PI / 4; return [P(a - half, r), P(a + half, r), P(a + half + 0.012, r + o), P(b - half - 0.012, r + o)]; }).flat();
  const plan = jog(D.r, 0.22), pier = (D.r + 0.22) * Math.cos(Math.PI / 8 - half);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, { m: f, len } = span(plan[i * 4], plan[i * 4 + 1]), c = tr(f, len / 2, 0);
    const o = opening(m, c, { ...D.window, hood: i % 2 ? 'scroll' : 'tri', strips: true, s: MOULD, boss: 0.5, muntins: [4, 9] }); m.wall(f, [[0, D.base], [len, D.base], [len, D.attic], [0, D.attic]], [shift(o, len / 2, 0)], PLASTER);
    for (const [p, q] of [[1, 2], [2, 3], [3, 4]]) { const s = span(plan[i * 4 + p], plan[(i * 4 + q) % 32]); m.wall(s.m, [[0, D.base], [s.len, D.base], [s.len, D.attic], [0, D.attic]], [], PLASTER); }
    // dvojice kompozitních pilastrů, mezi nimi okénka schodišť nebo socha na konzole
    const b = a + Math.PI / 8, g = at(x + pier * Math.sin(b), 0, z + pier * Math.cos(b), b);
    for (const u of [-0.88, 0.88]) { const w = tr(g, u, 0); pilaster(m, w, 0.74, D.window.y - 1.7, D.order, 0.16, { s: PALE, t: MOULD, foot: 1, h: 1.15 }); entablature(m, w, 0.74, D.order, D.order + 1.25, 0.16, MOULD); }
    for (const e of [-1, 1]) { const w = tr(c, e * 2.52, 0); pilaster(m, w, 0.62, D.window.y - 1.7, D.order, 0.12, { s: PALE, t: MOULD, foot: 1, h: 1.05 }); entablature(m, w, 0.62, D.order, D.order + 1.25, 0.12, MOULD); }
    if (i % 2) { const s = tr(g, 0, 32.6); block(m, s, -0.5, 0.5, -0.2, 0.7, 0, 0.7, SAND); m.loft(...(P(b, pier + 0.4) as P2), [[0.12, 31], [0.45, 31.9], [0.55, 32.5]], 10, SAND, 0, true); figure(m, st, i === 1 ? 'andel' : i === 3 ? 'kniha' : i === 5 ? 'svetice' : 'josef', tr(s, 0, 0.7, 0.42), 2.7, SAND); m.loft(...P(b, pier + 0.42), [[0.5, 37.6], [0.42, 38], [0.2, 38.5], [0.3, 38.8], [0.05, 39.4]], 8, SAND, 0, true); }
    else for (const y of [36.6, 41.2]) { m.panel(tr(g, 0, y), box(0.55, 0, 0.85), 0.02, GLASS); m.trim(tr(g, 0, y), box(0.55, 0, 0.85), [[0, 0], [0, 0.05], [0.08, 0.05], [0.09, 0]], MOULD, true); }
    // rozety a oválné průduchy atiky
    const v = ellipse(0, 47, 0.42, 0.2, 16); m.panel(tr(g, 0, 0), v, 0.02, { ...SHADE, ao: 0.3 }); m.trim(tr(g, 0, 0), v, [[0, 0], [0, 0.06], [0.1, 0.06], [0.12, 0]], MOULD, true); m.trim(c, box(3.9, 46.5, 47.55), [[0, 0], [0, 0.05], [0.07, 0.05], [0.08, 0]], MOULD, true); m.fine(() => { m.trim(tr(c, 0, 0), ellipse(0, 47, 0.3, 0.3, 14), [[0, 0], [0, 0.07], [0.08, 0.07], [0.1, 0]], MOULD, true); m.ball(...V(0, 47, 0.03).applyMatrix4(c).toArray() as P3, 0.12, MOULD, 6); });
  }
  ribbon(m, plan, 32.2, [[0, 0], [0.12, 0.05], [0.16, 0.25], [0, 0.3]], MOULD, true); const top = D.cornice - D.order - 1.25; ribbon(m, plan, D.order + 1.25, cornice(top, 1.05), MOULD, true); ribbon(m, plan, D.order + 1.25, lid(top, 1.05, 0), SEAM, true); modillions(m, [...plan, plan[0]], D.order + 1.25 + top * 0.5, 0.62, 0.85, MOULD, 0.2, 0.26);
  ribbon(m, jog(D.r, 0.12), D.attic - 0.45, cornice(0.45, 0.5), MOULD, true); ribbon(m, jog(D.r, 0.12), D.attic - 0.45, [[0.5, 0.45], [0.56, 0.46], [0.56, 0.54], [0.2, 0.7]], SEAM, true);
  // plášť s dvojitými žebry a spárami plechů
  const prof = new THREE.SplineCurve(D.shell.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(26).map((p): P2 => [p.x, p.y]); m.loft(x, z, [...prof, [4.2, 56.5]], 72, SHELL, 0, true);
  const strip = (a: number, w: number, o: number, s: Stone, from = 0): void => { const u = Math.cos(a), v = -Math.sin(a), q = ([r, y]: P2, t: number, k: number) => V(x + (r + k) * Math.sin(a) + t * u, y + k * 0.7, z + (r + k) * Math.cos(a) + t * v); for (let j = from + 1; j < prof.length; j++) { const p = prof[j - 1], n = prof[j], g = w * (0.45 + 0.55 * p[0] / 11.9), h = w * (0.45 + 0.55 * n[0] / 11.9); m.quad(q(p, -g, o), q(p, g, o), q(n, h, o), q(n, -h, o), s); if (o > 0.03) { m.quad(q(p, g, o), q(p, g, -0.02), q(n, h, -0.02), q(n, h, o), s); m.quad(q(p, -g, -0.02), q(p, -g, o), q(n, -h, o), q(n, -h, -0.02), s); } } };
  for (let i = 0; i < 8; i++) for (const t of [-half, half]) strip(i * Math.PI / 4 + t, 0.17, 0.11, SHELL); m.fine(() => { for (let i = 0; i < 64; i++) strip((i + 0.5) * Math.PI / 32, 0.022, 0.025, SEAM); });
  // oválné vikýře v kartuších
  const rad = (y: number): number => { for (let j = 1; j < prof.length; j++) if (y <= prof[j][1]) { const t = (y - prof[j - 1][1]) / (prof[j][1] - prof[j - 1][1]); return prof[j - 1][0] + (prof[j][0] - prof[j - 1][0]) * t; } return 4; };
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, f = at(x + rad(D.dormer - 0.9) * Math.sin(a), D.dormer, z + rad(D.dormer - 0.9) * Math.cos(a), a), o = ellipse(0, 0, 0.5, 0.68, 20);
    m.panel(f, o, 0.1, GLASS); m.trim(f, o, [[0, 0.1], [0, 0.26], [0.1, 0.34], [0.26, 0.3], [0.34, 0.12], [0.36, -1.6]], SHELL, true); block(m, f, -0.62, 0.62, -1.15, -0.95, -0.4, 0.3, SHELL); block(m, f, -0.4, 0.4, -1.5, -1.15, -0.5, 0.18, SHELL);
    m.fine(() => { for (let k = 0; k < 10; k++) { const t = (k + 0.5) / 10 * Math.PI * 2; m.ball(...V(0.86 * Math.sin(t), 1.06 * Math.cos(t), 0.12).applyMatrix4(f).toArray() as P3, 0.17, SHELL, 7); } for (const e of [-1, 1]) volute(m, tr(f, e * 0.72, -1, 0.1), 0.3, 0.16, SHELL, 1.4, e); leaf(m, tr(f, 0, 0.9, 0.2), 0.7, 0.75, 0.2, SHELL); });
  }
  // kovaný ochoz s měděnými vázičkami
  const L = D.lantern, G = D.gallery; m.loft(x, z, [[4.2, G - 0.25], [4.75, G - 0.1], [4.8, G + 0.12], [4.6, G + 0.18], [2.8, G + 0.2]], 32, SEAM, 0, true);
  for (const y of [G + 0.25, D.rail]) m.loft(x, z, [[4.48, y - 0.03], [4.48, y + 0.03], [4.42, y + 0.03], [4.42, y - 0.03]], 40, IRON, 0, true);
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * Math.PI / 4, [px, pz] = P(a, 4.45); m.box(px, pz, 0.36, 0.36, G + 0.1, D.rail + 0.08, SHELL, a); turned(m, px, pz, D.rail + 0.08, [[0.1, 0], [0.24, 0.12], [0.28, 0.3], [0.12, 0.5], [0.16, 0.62], [0.05, 0.85], [0, 1.1]], SHELL, 10);
    m.fine(() => { for (let k = 0; k < 5; k++) { const b = a + (k + 0.8) / 5.6 * Math.PI / 4, g = at(...([P(b, 4.45)[0], G + 0.55, P(b, 4.45)[1]] as P3), b); volute(m, tr(g, 0, 0.2), 0.2, 0.03, IRON, 1.4, k % 2 ? 1 : -1); volute(m, tr(g, 0, -0.1), 0.17, 0.03, IRON, 1.4, k % 2 ? -1 : 1); m.rod(V(...([P(b + 0.055, 4.45)[0], G + 0.2, P(b + 0.055, 4.45)[1]] as P3)), V(...([P(b + 0.055, 4.45)[0], D.rail, P(b + 0.055, 4.45)[1]] as P3)), 0.02, IRON, 4); } });
  }
  // lucerna s osmi okny
  const oct = ngon(x, z, L.r / Math.cos(Math.PI / 8), 8);
  for (let i = 0; i < 8; i++) {
    const { m: f, len } = span(oct[i], oct[(i + 1) % 8]), c = tr(f, len / 2, 0), o = opening(m, c, { w: 0.95, y: 57.5, top: 59.95, s: MOULD, hood: 'none', sill: false, deep: 0.3, muntins: [2, 5], pane: { ...GLASS } }); m.wall(f, [[0, G], [len, G], [len, L.top + 0.2], [0, L.top + 0.2]], [shift(o, len / 2, 0)], PLASTER);
    const a = Math.atan2(oct[i][0] - x, oct[i][1] - z), p = at(oct[i][0] - Math.sin(a) * 0.08, 0, oct[i][1] - Math.cos(a) * 0.08, a); pilaster(m, p, 0.5, G + 0.15, L.top - 0.1, 0.16, { s: PALE, t: MOULD, foot: 0.7, h: 0.62 });
  }
  ribbon(m, oct, L.top - 0.1, cornice(0.62, 0.62), MOULD, true); ribbon(m, oct, L.top - 0.1, lid(0.62, 0.62, 0), SEAM, true);
  // dvoustupňová stříška lucerny, zlatá koruna a hvězda
  const cap = D.cap; m.loft(x, z, [[3.55, 60.95], [3.95, 61.15], cap[0], cap[1], [2.6, 62.4], cap[2], [2.2, 63.55]], 8, SHELL); m.loft(x, z, [[2.2, 63.55], [2.75, 63.75], [2.85, 63.95], [2.7, 64.12], [2.3, 64.55], [1.7, 65.15], [1.25, 65.75], [0.92, 66.35], cap[7], cap[8]], 8, SHELL);
  for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4; for (const p of [[[3.95, 61.15], cap[0], cap[1], [2.6, 62.4], [2.2, 63.55]], [[2.85, 63.95], [2.3, 64.55], [1.7, 65.15], [1.25, 65.75], cap[7]]] as P2[][]) for (let j = 1; j < p.length; j++) m.rod(V(P(a, p[j - 1][0])[0], p[j - 1][1], P(a, p[j - 1][0])[1]), V(P(a, p[j][0])[0], p[j][1], P(a, p[j][0])[1]), 0.06, SHELL, 5); const f = at(...([P(a + Math.PI / 8, 2.42)[0], 62.75, P(a + Math.PI / 8, 2.42)[1]] as P3), a + Math.PI / 8); m.panel(f, ellipse(0, 0, 0.24, 0.17, 14), 0.06, GLASS); m.trim(f, ellipse(0, 0, 0.24, 0.17, 14), [[0, 0], [0, 0.14], [0.08, 0.18], [0.16, 0.05], [0.16, -0.3]], SHELL, true); }
  const K = D.crown[0]; m.loft(x, z, [[0.6, 67.4], [0.85, 67.55], [0.6, 67.75], [0.5, K]], 16, SHELL, 0, true); m.loft(x, z, [[0.5, K], [0.8, K + 0.15], [0.95, K + 0.4], [0.8, K + 0.6], [0.4, K + 0.8], [0.34, K + 1.05], [0.62, K + 1.25], [0.66, K + 1.5], [0.3, K + 1.75], [0.12, D.crown[1]]], 16, GOLD, 0, true);
  m.fine(() => { for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; bud(m, at(x, K + 0.35, z, a).multiply(at(0, 0, 0.8)), 0.36, 0.55, 0.2, GOLD); bud(m, at(x, K + 1.25, z, a).multiply(at(0, 0, 0.55)), 0.26, 0.4, 0.14, GOLD); } });
  glory(m, x, D.star, z, D.starR, D.crown[1] - 0.1, D.tip);
}

export function mikulasLesser(m: Mason, st: Statues): void { front(m, st); gable(m, st); nave(m, st); dome(m, st); }
