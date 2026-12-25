// Zlatá brána katedrály sv. Víta v Ultra (#1411): předsíň se třemi oblouky, mozaika Posledního soudu z let 1370–1371
// a prolamovaná schodišťová věž vedle ní. Mozaika je volné dílo; postavy jsou vlastní zjednodušená kresba podle rozvržení
// na fotografii (docs/ultra-hrad.md), čitelná z nádvoří i zblízka. Žádná fotografie se nepřebírá.
import * as THREE from 'three';
import { V, box2, face, raise, tr } from './castle';
import { KIND, ellipse, foil, gothicArch, jambs, shift, type Mason, type P2, type Profile, type Stone } from './mason';

const paint = (color: string, rough = 0.5, metal = 0): Stone => ({ color, kind: KIND.paint, rough, metal });
/** mozaika z kamínků po 2,5 cm; kresbu, spáry a tmavší zrna zlata dělá stone.ts, sytost je snížená, protože ji převod tónů zvedá */
const tess = (color: string, rough = 0.5, metal = 0): Stone => ({ color: '#' + new THREE.Color(color).offsetHSL(0, -0.07, 0).getHexString(), kind: KIND.mosaic, rough, metal });
const GOLD = tess('#a38f5c', 0.42, 0.3), RED = tess('#86382c'), SKIN = tess('#cfae92'), NIGHT = paint('#1d1a17'), PLINTH = tess('#cdcabd'), DARK = tess('#2b2621');
const shade = (color: string, k: number): string => { const c = new THREE.Color(color).multiplyScalar(k); return '#' + new THREE.Color(Math.min(1, c.r), Math.min(1, c.g), Math.min(1, c.b)).getHexString(); };
type Pose = 'stand' | 'kneel' | 'sit';
interface Look { flip?: number; arms?: boolean; halo?: boolean; pose?: Pose; cloak?: string; hair?: string; beard?: boolean; hat?: 'crown' | 'mitre' | 'cap' }
/** obrysy postav v násobcích výšky, obličejem k +u: roucho a záhyby od ramen k lemu */
const ROBE: Record<Pose, P2[]> = {
  stand: [[-0.2, 0], [0.19, 0], [0.18, 0.3], [0.15, 0.6], [0.1, 0.73], [0.03, 0.77], [-0.06, 0.77], [-0.14, 0.7], [-0.18, 0.4]],
  kneel: [[-0.5, 0], [0.26, 0], [0.27, 0.1], [0.2, 0.3], [0.17, 0.58], [0.1, 0.73], [0.02, 0.77], [-0.08, 0.76], [-0.18, 0.62], [-0.24, 0.36], [-0.38, 0.12]],
  sit: [[-0.3, 0], [0.34, 0], [0.38, 0.22], [0.2, 0.4], [0.16, 0.62], [0.08, 0.76], [-0.08, 0.76], [-0.18, 0.6], [-0.24, 0.34]],
};
const FOLDS: Record<Pose, P2[][]> = {
  stand: [[[-0.13, 0.02], [-0.09, 0.02], [-0.05, 0.62]], [[-0.02, 0.02], [0.02, 0.02], [0.01, 0.52]], [[0.09, 0.02], [0.13, 0.02], [0.08, 0.46]]],
  kneel: [[[-0.4, 0.02], [-0.33, 0.02], [-0.12, 0.56]], [[-0.2, 0.02], [-0.14, 0.02], [-0.05, 0.5]], [[0.0, 0.02], [0.05, 0.02], [0.03, 0.42]], [[0.14, 0.02], [0.18, 0.02], [0.11, 0.3]]],
  sit: [[[-0.2, 0.02], [-0.15, 0.02], [-0.08, 0.5]], [[0.0, 0.02], [0.05, 0.02], [0.03, 0.36]], [[0.17, 0.02], [0.23, 0.02], [0.2, 0.3]]],
};
const TRACE: Profile = [[0, 0], [0, 0.1], [0.07, 0.1], [0.1, 0]];

/** oblouky předsíně: střed, šířka a výška paty nad hladinou */
export const GATE_ARCHES = (len: number) => [1.98, len / 2, len - 1.98].map((x) => ({ x, w: 2.9, y: 79.3 }));
const HALF = 1.7, TOP = 7.35;

/** tři pole mozaiky mezi štíhlými fiálami; `f` je líc předsíně */
export function mosaic(m: Mason, f: THREE.Matrix4, len: number, stone: Stone, dark: Stone): void {
  GATE_ARCHES(len).forEach(({ x, w, y }, i) => {
    const g = tr(f, x, y), arch = gothicArch(w + 0.62, 0.02, 0.95, 10).filter((p) => p[1] > 0.01).sort((a, b) => a[0] - b[0]);
    /** horní hrana oblouku se šambránou */
    const over = (u: number): number => { for (let k = 0; k + 1 < arch.length; k++) { const [a, b] = [arch[k], arch[k + 1]]; if (u >= a[0] && u <= b[0]) return a[1] + (b[1] - a[1]) * (u - a[0]) / (b[0] - a[0] || 1); } return 0; };
    /** vodorovný pás pole od y0 po y1, nad obloukem oříznutý; pásy se nepřekrývají, ať z dálky neblikají */
    const zone = (y0: number, y1: number, s: Stone) => {
      const n = 16, P = (u: number, v: number) => V(u, v, 0.05).applyMatrix4(g);
      for (let k = 0; k < n; k++) {
        const a = -HALF + 2 * HALF * k / n, b = a + 2 * HALF / n, la = Math.max(y0, over(a)), lb = Math.max(y0, over(b));
        if (la >= y1 && lb >= y1) continue;
        m.quad(P(a, Math.min(la, y1)), P(b, Math.min(lb, y1)), P(b, y1), P(a, y1), s);
      }
    };
    /** obrazec na poli, oříznutý bílým lemem (`edge` pustí až k okraji) */
    const put = (q: P2[], z: number, s: Stone, edge = false) => {
      let p = q, area = 0;
      /** odřízne část mnohoúhelníku, kde je `side` záporné (lineární funkce bodu) */
      const clip = (side: (q: P2) => number): void => {
        const last = p;
        p = last.flatMap((b, k) => {
          const a = last[(k + last.length - 1) % last.length], da = side(a), db = side(b), t = da / (da - db), c: P2 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
          return db >= 0 ? (da >= 0 ? [b] : [c, b]) : da >= 0 ? [c] : [];
        });
      };
      if (!edge) {
        for (const e of [-1, 1]) clip(([u]) => HALF - 0.1 - e * u);
        // co by přečnívalo do průchodu, uřízne tětiva oblouku pod obrazcem
        const us = p.map(([u]) => u), a = Math.min(...us), b = Math.max(...us);
        if (p.length > 2 && a * b >= 0 && b > a) { const va = over(a), vb = over(b); clip(([u, v]) => v - 0.02 - va - (vb - va) * (u - a) / (b - a)); }
        if (p.length < 3) return;
      }
      for (let k = 0; k < p.length; k++) { const [a, b] = [p[k], p[(k + 1) % p.length]]; area += a[0] * b[1] - b[0] * a[1]; }
      m.panel(g, area < 0 ? [...p].reverse() : p, 0.05 + z, s);
    };
    const oval = (u: number, v: number, rx: number, ry: number, z: number, s: Stone, n = 12) => put(ellipse(u, v, rx, ry, n), z, s);
    const poly = (u: number, v: number, h: number, flip: number, pts: P2[]): P2[] => { const q = pts.map(([a, b]) => [u + a * h * flip, v + b * h] as P2); return flip < 0 ? q.reverse() : q; };
    const HALO = tess(i === 1 ? '#3f5878' : '#4b647f');
    const saint = (u: number, v: number, h: number, robe: string, { flip = 1, arms = true, halo = true, pose = 'stand', cloak, hair = '#5a3f2a', beard, hat }: Look = {}) => {
      const p = (pts: P2[], z: number, st: Stone) => put(poly(u, v, h, flip, pts), z, st), o = (a: number, b: number, rx: number, ry: number, z: number, st: Stone, n = 10) => oval(u + a * h * flip, v + b * h, rx * h, ry * h, z, st, n);
      if (halo) { o(0.02, 0.87, 0.15, 0.15, 0.018, PLINTH, 14); o(0.02, 0.87, 0.13, 0.13, 0.021, HALO, 14); }
      p(ROBE[pose], 0.027, DARK); p(ROBE[pose].map(([a, b]) => [a * 0.93 + 0.001, b * 0.985 + 0.004] as P2), 0.03, tess(robe));
      for (const f of FOLDS[pose]) p(f, 0.033, tess(shade(robe, 0.45)));
      for (const f of FOLDS[pose].slice(0, 2)) p(f.map(([a, b]) => [a + 0.055, b * 0.92 + 0.01] as P2), 0.033, tess(shade(robe, 1.75)));
      // plášť přes ramena, ruce sepjaté před prsy
      if (cloak) p([[-0.17, 0.3], [-0.07, 0.28], [0.02, 0.6], [0.09, 0.72], [-0.02, 0.775], [-0.12, 0.72]], 0.035, tess(cloak));
      if (arms) p([[-0.06, 0.52], [0.05, 0.47], [0.24, 0.6], [0.23, 0.68], [0.06, 0.61], [0, 0.68]], 0.037, tess(shade(cloak ?? robe, 1.4)));
      if (arms) p([[0.2, 0.61], [0.25, 0.61], [0.31, 0.74], [0.27, 0.75], [0.21, 0.68]], 0.039, SKIN);
      // vlasy, obličej, vous a oko
      o(0.0, 0.875, 0.088, 0.105, 0.035, tess(hair)); o(0.026, 0.86, 0.064, 0.087, 0.039, SKIN);
      if (beard) p([[-0.03, 0.83], [0.03, 0.75], [0.085, 0.79], [0.09, 0.84], [0.03, 0.825]], 0.042, tess(hair));
      p([[0.045, 0.872], [0.07, 0.872], [0.07, 0.884], [0.045, 0.884]], 0.043, DARK);
      if (hat === 'crown') p([[-0.07, 0.93], [0.09, 0.93], [0.11, 1.02], [0.055, 0.975], [0.01, 1.04], [-0.04, 0.975], [-0.09, 1.02]], 0.043, tess('#a08034', 0.4, 0.3));
      else if (hat === 'mitre') { p([[-0.07, 0.93], [0.09, 0.93], [0.09, 1.0], [0.01, 1.1], [-0.07, 1.0]], 0.043, RED); p([[-0.01, 0.93], [0.03, 0.93], [0.02, 1.07], [0, 1.07]], 0.045, PLINTH); }
      else if (hat === 'cap') p([[-0.09, 0.92], [0.09, 0.93], [0.07, 1.0], [-0.06, 1.0]], 0.043, RED);
    };
    const angel = (u: number, v: number, h: number, robe: string, wing: string, flip: number, look: Look = {}) => {
      // křídlo ve třech vrstvách brků, druhé vykukuje za ramenem
      const far: P2[] = [[0.0, 0.5], [0.22, 0.72], [0.36, 1.04], [0.24, 0.98], [0.1, 0.8]];
      put(poly(u, v, h, flip, far), 0.022, tess(shade(wing, 0.7)));
      const w0: P2[] = [[0.02, 0.45], [0.0, 0.7], [-0.32, 0.98], [-0.86, 1.06], [-0.74, 0.76], [-0.5, 0.36], [-0.3, 0.3]];
      put(poly(u, v, h, flip, w0), 0.022, DARK); put(poly(u, v, h, flip, w0.map(([a, b]) => [a * 0.95, (b - 0.6) * 0.94 + 0.6] as P2)), 0.024, tess(wing));
      put(poly(u, v, h, flip, [[-0.02, 0.6], [-0.3, 0.9], [-0.66, 0.96], [-0.3, 0.76]]), 0.026, tess(shade(wing, 1.9)));
      for (const k of [0, 1, 2]) put(poly(u, v, h, flip, [[-0.12, 0.52 + k * 0.05], [-0.5 - k * 0.1, 0.44 + k * 0.17], [-0.54 - k * 0.1, 0.5 + k * 0.17]]), 0.026, DARK);
      saint(u, v, h, robe, { flip, ...look });
    };
    /** obláček pod sedící postavou */
    const cloud = (u: number, v: number, w0: number) => { for (const [a, b, q] of [[-0.36, 0.02, 0.2], [0, -0.03, 0.26], [0.36, 0.02, 0.2]]) oval(u + a * w0, v + b, q * w0, 0.1, 0.02 + b * 0.02, PLINTH, 10); };
    const rock = (u: number, v: number, a: number, st: Stone) => put([[u - a, v], [u + a * 0.6, v - a * 0.24], [u + a, v + a * 0.16], [u - a * 0.3, v + a * 0.34]], 0.012, st);
    const naked = (u: number, v: number, h: number, lean = 0) => {
      put([[u - 0.13 * h, v], [u + 0.13 * h, v], [u + (0.12 + lean) * h, v + 0.52 * h], [u + (0.02 + lean) * h, v + 0.62 * h], [u + (lean - 0.12) * h, v + 0.52 * h]], 0.03, SKIN);
      put([[u + (0.08 + lean) * h, v + 0.42 * h], [u + (0.3 + lean) * h, v + 0.66 * h], [u + (0.25 + lean) * h, v + 0.7 * h], [u + (0.04 + lean) * h, v + 0.52 * h]], 0.032, SKIN);
      put([[u - 0.02 * h, v + 0.06 * h], [u + 0.01 * h, v + 0.06 * h], [u + lean * h, v + 0.45 * h]], 0.034, tess('#9a7358'));
      oval(u + lean * h, v + 0.76 * h, 0.1 * h, 0.12 * h, 0.032, tess('#6a4a30')); oval(u + (lean + 0.02) * h, v + 0.74 * h, 0.075 * h, 0.1 * h, 0.036, SKIN);
    };
    if (i === 1) {
      zone(3.95, TOP, GOLD); zone(3.42, 3.95, tess('#5f5034')); zone(3.25, 3.42, PLINTH); zone(3.17, 3.25, RED); zone(0, 3.17, tess('#3c4d6e'));
      m.fine(() => {
        // Kristus v duhové mandorle nesené anděly s nástroji umučení
        for (const [k, c] of ['#3f5f3a', '#a08a3e', '#3f5578', '#8d3329'].entries()) oval(0, 5.98, 0.78 - k * 0.05, 1.16 - k * 0.055, 0.012 + k * 0.004, tess(c), 32);
        for (let k = 0; k < 20; k++) { const a = k / 20 * Math.PI * 2, c = Math.cos(a), q = Math.sin(a); put([[0.3 * c + 0.014 * q, 5.98 + 0.5 * q - 0.014 * c], [0.56 * c, 5.98 + 0.9 * q], [0.3 * c - 0.014 * q, 5.98 + 0.5 * q + 0.014 * c]], 0.028, tess('#b09a4e', 0.42, 0.3)); }
        oval(0, 5.18, 0.34, 0.2, 0.029, RED);
        put([[-0.4, 5.12], [0.4, 5.12], [0.44, 5.42], [0.24, 5.82], [-0.24, 5.82], [-0.42, 5.42]], 0.031, tess('#2f3246'));
        for (const u of [-0.22, -0.06, 0.12, 0.27]) put([[u - 0.02, 5.14], [u + 0.025, 5.14], [u * 0.8, 5.66]], 0.034, tess('#59607c'));
        put([[-0.25, 5.74], [0.25, 5.74], [0.3, 5.92], [-0.12, 5.88], [-0.3, 5.86]], 0.035, tess('#4c6a35'));
        put([[-0.19, 5.84], [0.19, 5.84], [0.22, 6.24], [0.07, 6.32], [-0.07, 6.32], [-0.22, 6.24]], 0.034, SKIN);
        for (const u of [-0.1, 0, 0.1]) put([[u - 0.05, 5.98 + Math.abs(u)], [u + 0.05, 5.98 + Math.abs(u)], [u, 6.0 + Math.abs(u)]], 0.037, tess('#96705a'));
        put([[0.16, 6.16], [0.36, 5.98], [0.52, 6.28], [0.46, 6.31], [0.34, 6.09], [0.2, 6.25]], 0.036, SKIN); put([[-0.2, 6.25], [-0.36, 5.98], [-0.52, 5.76], [-0.47, 5.72], [-0.3, 5.92], [-0.16, 6.12]], 0.036, SKIN);
        oval(0, 6.5, 0.23, 0.23, 0.032, RED, 16); oval(0, 6.5, 0.2, 0.2, 0.034, tess('#a98e4c', 0.4, 0.3), 16); oval(0, 6.46, 0.125, 0.175, 0.037, tess('#4b3323')); oval(0, 6.47, 0.08, 0.125, 0.04, SKIN); put([[-0.06, 6.41], [0, 6.31], [0.06, 6.41], [0, 6.39]], 0.043, tess('#4b3323'));
        for (const e of [-1, 1]) put([[e * 0.05, 6.49], [e * 0.02, 6.49], [e * 0.02, 6.505], [e * 0.05, 6.505]], 0.043, DARK);
        for (const [u, v, h, c, w0] of [[0.62, 6.5, 0.6, '#c3bfb1', '#3a4a6c'], [0.92, 6.12, 0.62, '#77392f', '#46663f'], [1.0, 5.6, 0.62, '#c3bfb1', '#3a4a6c'], [0.72, 4.82, 0.72, '#a8794a', '#4a6a45']] as const) for (const e of [-1, 1]) angel(e * u, v, h, c, w0, -e, { hair: '#7a5230' });
        // kříž a sloup, čeští patroni klečící na skále: Prokop, Zikmund, Vít – Václav, Ludmila, Vojtěch
        put([[-1.42, 5.72], [-1.36, 5.68], [-0.92, 6.32], [-0.98, 6.36]], 0.046, tess('#6b4a2c')); put([[-1.2, 6.18], [-1.02, 6.02], [-0.98, 6.07], [-1.16, 6.23]], 0.046, tess('#6b4a2c'));
        for (const [k, u, v] of [[0, -1.35, 3.6], [1, -0.7, 3.53], [2, 0.05, 3.6], [3, 0.7, 3.54], [4, 1.36, 3.64], [5, -0.15, 3.78], [6, 1.1, 3.8], [7, -1.2, 3.8]]) rock(u, v, 0.2 + 0.03 * (k % 3), tess(k % 2 ? '#766646' : '#473b28'));
        saint(-0.98, 3.5, 1.08, '#3a3338', { pose: 'kneel', beard: true, hair: '#8d8477' }); saint(-0.66, 3.6, 1.04, '#7d2f2c', { pose: 'kneel', cloak: '#c0b9a6', hat: 'crown', beard: true }); saint(-0.36, 3.68, 1.0, '#345068', { cloak: '#b7ae98', hat: 'cap' });
        saint(0.98, 3.5, 1.08, '#3f6237', { flip: -1, pose: 'kneel', cloak: '#b3a56e', hat: 'mitre' }); saint(0.66, 3.6, 1.04, '#3b5072', { flip: -1, pose: 'kneel', cloak: '#c9c3b4', hair: '#c9c3b4' }); saint(0.36, 3.68, 1.0, '#8d3329', { flip: -1, cloak: '#6d5a34', hat: 'cap', beard: true });
        // nápisový pás se jmény patronů jako rytmus písma, bez čitelného textu
        for (let k = 0; k < 58; k++) if (k % 7 !== 6) { const u = -1.62 + k * 0.056, t = (k * 7) % 3; put([[u, 3.285], [u + 0.022, 3.285], [u + 0.022, t ? 3.36 : 3.395], [u, t ? 3.37 : 3.4]], 0.01, DARK); if (t !== 1) put([[u, 3.35], [u + 0.045, 3.35], [u + 0.045, 3.365], [u, 3.365]], 0.012, DARK); }
        // Karel IV. a Eliška Pomořanská ve cviklech
        saint(-1.14, 1.75, 1.18, '#7d2f2c', { pose: 'kneel', halo: false, hat: 'crown', beard: true, cloak: '#a08a5a' }); saint(1.14, 1.75, 1.18, '#7d2f2c', { flip: -1, pose: 'kneel', halo: false, hat: 'crown', hair: '#a9793c', cloak: '#c9c3b4' });
      });
    } else {
      const left = i === 0;
      zone(3.75, TOP, GOLD); zone(0, 3.75, tess(left ? '#5f5034' : '#544733'));
      // okénko ve zdi nad mozaikou
      const o = shift(gothicArch(0.62, 1.55, 0.95, 5), 0, 4.75); put(o, 0.012, NIGHT); m.trim(tr(g, 0, 0, 0.05), jambs(o), [[-0.02, 0], [0, 0.12], [0.2, 0.14], [0.26, 0]], stone);
      m.fine(() => {
        for (const e of [-1, 1]) {
          const crowd = left === e < 0;
          if (crowd) { cloud(e * 1.2, 4.42, 0.9); for (const [k, [u, v]] of ([[1.36, 5.55], [1.05, 5.6], [1.42, 5.2], [1.15, 5.25], [0.9, 5.15], [1.36, 4.75], [1.0, 4.7]] as P2[]).entries()) saint(e * u, v - 0.3, 0.84, ['#4c6b46', '#8d3329', '#4a6188', '#8c7a52', '#3c5478', '#3f5f3a', '#c0bba9'][k], { flip: -e, beard: k % 2 === 0, hair: k % 3 ? '#6a4a30' : '#a39a88', cloak: k > 4 ? '#5d7440' : undefined }); }
          else { cloud(e * 1.16, 4.55, 0.95); saint(e * 1.18, 4.58, 1.5, left ? '#2f3f63' : '#a9b1b5', { flip: -e, pose: 'kneel', cloak: left ? '#26324f' : '#4f7038', beard: !left }); }
        }
        if (left) {
          // vzkříšení z hrobů: bílé tumby s nápisy, postavy a andělé s troubami
          angel(0.02, 3.98, 0.72, '#3f5f6a', '#3a4060', 1); angel(-1.12, 3.86, 0.6, '#7d93a6', '#3c5478', 1); angel(1.1, 3.86, 0.6, '#3f6040', '#6b4334', -1);
          cloud(-1.12, 3.86, 0.6); for (const e of [-1, 1]) put(e < 0 ? [[-0.95, 4.32], [-0.6, 4.12], [-0.56, 4.18], [-0.94, 4.35]] : [[0.56, 4.18], [0.6, 4.12], [0.95, 4.32], [0.94, 4.35]], 0.046, tess('#a08034', 0.42, 0.3));
          for (const [u, v, w0, t, n] of [[-1.12, 3.05, 1.0, 0.05, 0], [0.0, 3.66, 1.2, 0, 1], [1.1, 3.1, 0.95, 0, 2], [0.0, 3.2, 1.3, 0, 3], [1.1, 2.42, 0.95, 0.12, 1], [-1.05, 2.2, 1.2, 0.05, 1], [-1.36, 1.5, 0.62, 0.06, 1], [1.36, 1.55, 0.62, -0.04, 1]]) {
            put([[u - w0 / 2, v + 0.3 - t], [u + w0 / 2, v + 0.3 + t], [u + w0 / 2 - 0.08, v + 0.44 + t], [u - w0 / 2 + 0.08, v + 0.44 - t]], 0.02, tess('#33291d'));
            if (n === 1) naked(u - w0 * 0.18, v + 0.3, 0.72, 0.06); else if (n === 2) { naked(u - 0.2, v + 0.3, 0.7, 0.05); naked(u + 0.02, v + 0.3, 0.62); }
            else if (n === 3) { put([[u - 0.5, v + 0.3], [u + 0.34, v + 0.3], [u + 0.4, v + 0.44], [u, v + 0.5], [u - 0.46, v + 0.42]], 0.03, SKIN); oval(u + 0.46, v + 0.42, 0.075, 0.09, 0.032, SKIN); }
            else put([[u - 0.1, v + 0.3], [u + 0.4, v + 0.32], [u + 0.34, v + 0.5], [u + 0.1, v + 0.54]], 0.03, SKIN);
            put([[u - w0 / 2, v - t], [u + w0 / 2, v + t], [u + w0 / 2, v + 0.3 + t], [u - w0 / 2, v + 0.3 - t]], 0.04, PLINTH);
            for (let k = 0; k * 0.12 < w0 - 0.2; k++) { const a = u - w0 / 2 + 0.1 + k * 0.12, b = v + 0.1 + (a - u) / w0 * 2 * t; put([[a, b], [a + 0.02, b], [a + 0.07, b + 0.11 - 0.05 * (k % 2)], [a + 0.04, b + 0.12]], 0.044, DARK); }
          }
        } else {
          for (const [k, u, v] of [[0, -0.5, 3.0], [1, 0.3, 3.2], [2, 0.75, 2.75], [3, -1.35, 2.5], [4, 1.4, 1.75], [5, 0.15, 3.45], [6, -1.35, 3.1], [7, -0.55, 3.45]]) rock(u, v, 0.22 + 0.04 * (k % 3), tess(k % 2 ? '#6f5f42' : '#3d3325'));
          // zatracení: archanděl s mečem v zelené zbroji, zástup spoutaný provazem, modří ďáblové a satan v rudé záři
          angel(-0.98, 2.75, 1.45, '#4c6a35', '#3a4a6c', 1, { cloak: '#7d2f2c' }); for (const u of [-1.05, -0.88]) put([[u - 0.05, 2.45], [u + 0.09, 2.45], [u + 0.05, 2.75], [u - 0.05, 2.75]], 0.034, RED);
          put([[-0.62, 3.76], [-0.6, 3.72], [-0.02, 3.92], [-0.02, 3.95]], 0.047, PLINTH);
          for (let k = 0; k < 7; k++) saint([-0.12, 0.12, 0.34, -0.26, 0.0, 0.26, -0.08][k], [3.6, 3.62, 3.56, 3.38, 3.36, 3.34, 3.14][k], 0.92, ['#c4beb0', '#99a2a4', '#b79f80', '#7f5040'][k % 4], { halo: false, hair: k % 3 ? '#5a3f2a' : '#cdc7b8', beard: k % 2 === 1, arms: k === 6, cloak: k > 3 ? '#a39a86' : undefined });
          put([[-0.42, 3.38], [0.3, 3.3], [0.72, 3.18], [0.72, 3.22], [0.3, 3.345], [-0.42, 3.42]], 0.048, tess('#8c7a52'));
          for (const [u, v] of [[0.6, 2.95], [0.84, 3.02]]) saint(u, v, 0.86, '#3a4660', { halo: false, flip: -1, hair: '#2b3348' });
          const flame: P2[] = [[0.72, 2.0], [1.62, 1.95], [1.66, 3.5], [1.5, 3.4], [1.42, 3.66], [1.26, 3.44], [1.14, 3.7], [1.0, 3.4], [0.86, 3.5], [0.84, 2.9]]; put(flame, 0.02, tess('#33201b')); put(flame.map(([a, b]) => [1.24 + (a - 1.24) * 0.86, 2.75 + (b - 2.75) * 0.88] as P2), 0.024, tess('#8a2c22'));
          for (const [u, v] of [[0.95, 2.35], [1.5, 2.6], [1.08, 3.05]]) put([[u - 0.07, v], [u + 0.08, v], [u + 0.02, v + 0.32]], 0.027, tess('#b5532e'));
          saint(1.3, 2.35, 1.12, '#46567a', { halo: false, flip: -1, pose: 'sit', hair: '#2b3348' }); for (const e of [-1, 1]) put(e < 0 ? [[1.18, 3.42], [1.24, 3.42], [1.16, 3.6]] : [[1.3, 3.42], [1.36, 3.42], [1.4, 3.6]], 0.046, DARK);
          put([[-1.66, 1.5], [-0.92, 1.62], [-0.92, 2.05], [-1.66, 2.0]], 0.024, PLINTH); for (let k = 0; k < 5; k++) put([[-1.58 + k * 0.13, 1.66], [-1.55 + k * 0.13, 1.66], [-1.5 + k * 0.13, 1.84], [-1.54 + k * 0.13, 1.86]], 0.028, DARK);
          saint(-1.12, 2.02, 0.66, '#3b5072', { halo: false, pose: 'kneel', flip: -1 });
        }
      });
    }
    m.fine(() => {
      // bílý řetízek s tmavými oky po obvodu, červenobílý lem oblouku
      for (const e of [-1, 1]) {
        const a = e < 0 ? -HALF : HALF - 0.1; face(m, g, a, a + 0.1, 0.4, TOP, 0.053, PLINTH);
        for (let v = 0.46; v < TOP - 0.04; v += 0.1) put([[a + 0.05, v - 0.032], [a + 0.08, v], [a + 0.05, v + 0.032], [a + 0.02, v]], 0.008, DARK, true);
      }
      face(m, g, -HALF + 0.1, HALF - 0.1, TOP - 0.1, TOP, 0.053, PLINTH);
      for (let u = -HALF + 0.15; u < HALF - 0.1; u += 0.1) put([[u, TOP - 0.082], [u + 0.03, TOP - 0.05], [u, TOP - 0.018], [u - 0.03, TOP - 0.05]], 0.008, DARK);
      for (let k = 0; k + 1 < arch.length; k++) for (const [d0, d1, st] of [[0, 0.09, i === 1 ? PLINTH : RED], [0.09, 0.15, i === 1 ? RED : PLINTH]] as const) {
        const [a, b] = [arch[k], arch[k + 1]], P = (q: P2, d: number) => V(q[0], q[1] + d * 1.6, 0.05 + 0.052).applyMatrix4(g);
        if (Math.abs(a[0]) < HALF - 0.1 && Math.abs(b[0]) < HALF - 0.1) m.quad(P(a, d0), P(b, d0), P(b, d1), P(a, d1), st);
      }
    });
    // červená lemovka pole
    for (const e of [-1, 1]) face(m, g, e < 0 ? -HALF - 0.1 : HALF, e < 0 ? -HALF : HALF + 0.1, 0.05, TOP + 0.1, 0.055, RED);
    face(m, g, -HALF, HALF, TOP, TOP + 0.1, 0.055, RED);
  });
  // štíhlé pilířky s fiálami mezi poli
  const [a, b, c] = GATE_ARCHES(len).map((q) => q.x);
  for (const x of [(a + b) / 2, (b + c) / 2]) {
    raise(m, f, x - 0.17, x + 0.17, 66, 83.4, 0, 0.34, stone);
    const p = V(x, 0, 0.2).applyMatrix4(f); m.pinnacle(p.x, p.z, 82.2, 0.3, 4.1, dark, 0.45, 0, 4);
  }
}

/** Točité schodiště vedle brány: patra nárožních sloupků a otevřených arkád kolem jádra z běžného modelu. */
export function openStair(m: Mason, sides: { f: THREE.Matrix4; len: number }[], c: P2, half: P2, low: number, stone: Stone, dark: Stone, base: Stone): void {
  const floors = [87.8, 93, 98.2, 103.4, 108.6];
  for (const q of sides) {
    m.wall(q.f, box2(0, q.len, low, floors[0]), [], base);
    for (let k = 0; k + 1 < floors.length; k++) {
      const y0 = floors[k], y1 = floors[k + 1], w = (q.len - 0.8) / 2 - 0.1, holes: P2[][] = [];
      // arkády stoupají se schodištěm: v každé druhé o kus výš
      for (const e of [-1, 1]) holes.push(shift(gothicArch(w, 2.35, 0.95, 5), q.len / 2 + e * (w / 2 + 0.1), y0 + 0.75 + (e > 0 ? 0.35 : 0)));
      holes.push(foil(q.len / 2, y1 - 0.7, 0.3, 4, 3));
      m.plate(q.f, box2(0, q.len, y0, y1), holes, -0.26, 0, stone, true);
      m.fine(() => {
        for (const h of holes.slice(0, 2)) m.trim(q.f, jambs(h), TRACE, stone);
        for (const e of [-1, 1]) {
          const x = q.len / 2 + e * (w / 2 + 0.1), y = y0 + 0.75 + (e > 0 ? 0.35 : 0);
          m.rod(V(x, y, -0.13).applyMatrix4(q.f), V(x, y + 2.45, -0.13).applyMatrix4(q.f), 0.05, stone, 5);
          m.trim(tr(q.f, 0, 0, -0.18), foil(x, y + 2.75, w * 0.22, 4, 3), TRACE, stone, true);
        }
        m.trim(tr(q.f, 0, y1), [[0, 0], [q.len, 0]], [[-0.16, 0], [0, 0.2], [0.1, 0.16], [0.14, 0]], dark);
      });
    }
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = c[0] + sx * (half[0] - 0.12), z = c[1] + sz * (half[1] - 0.12);
    // roh u brány dole ustupuje za líc předsíně, jinak by zakryl pravý lem mozaiky
    m.box(x, z - (sx < 0 && sz > 0 ? 0.2 : 0), 0.62, 0.62, low, floors[0], base); m.box(x, z, 0.62, 0.62, floors[0], 108.6, stone);
    m.pinnacle(x, z, 108.4, 0.56, 6.4, dark, 0.42, 0, 5);
    for (const [y, o] of [[90, 0.42], [100, 0.34]]) {
      const px = x + sx * o, pz = z + sz * o;
      m.pinnacle(px, pz, y, 0.36, 5.2, dark, 0.42, 0, 4);
      // konzola se zužuje šikmo dolů do rohu, bez ní by fiála visela ve vzduchu
      for (const [d, w, y0, y1] of [[0, 0.44, -0.12, 0], [0.04, 0.34, -0.3, -0.12], [0.1, 0.26, -0.5, -0.3], [0.16, 0.18, -0.72, -0.5]]) m.box(px - sx * d, pz - sz * d, w, w, y + y0, y + y1, dark);
    }
  }
  m.fine(() => {
    for (let i = 0; i < 80; i++) {
      const a = i * Math.PI / 9, x = c[0] + Math.sin(a) * (half[0] - 0.75), z = c[1] + Math.cos(a) * (half[1] - 0.85), y = floors[0] + 0.3 + i * 0.255;
      m.box(x, z, 0.5, 1.05, y - 0.14, y, stone, a);
    }
  });
  m.balustrade([[c[0] - half[0], c[1] - half[1]], [c[0] + half[0], c[1] - half[1]], [c[0] + half[0], c[1] + half[1]], [c[0] - half[0], c[1] + half[1]]], 108.7, 1.3, stone, { t: 0.16, cell: 0.8 });
}
