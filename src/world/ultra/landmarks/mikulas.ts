// Kostel sv. Mikuláše na Starém Městě podrobně (K. I. Dienzenhofer, 1732–1735; půdorys a výšky v world/mikulasOldTown.ts):
// štukové průčelí s vysokým řádem, dvě zvonice s proláklou římsou, měděné báně a černozelené lucerny, osmiboká kopule,
// sochy na římsách. Členění podle fotografií; rámec: +z k náměstí, +x k apsidě u Pařížské.
import * as THREE from 'three';
import { GLASS, GOLD, IRON, hipRoof, slab } from './gothic';
import { KIND, LAYER, at, ellipse, jambs, offset, rect, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { ATTIC_BASE, corinthian, leaf, volute } from './ornament';
import { place, type Statues } from './statues';

const STUCCO: Stone = { color: '#d2bda5', layer: LAYER.stucco, soot: 0.18 }, TRIM: Stone = { color: '#e0d0ba', layer: LAYER.stucco, soot: 0.2 }, BASE: Stone = { color: '#a8977f', kind: KIND.ashlar, soot: 0.26 }, FIGURE: Stone = { color: '#6b5f50', soot: 0.5 };
const TILE: Stone = { color: '#a2543e', layer: LAYER.tile, rough: 0.8 }, COPPER: Stone = { color: '#86b79d', layer: LAYER.copper, rough: 0.62 }, BLACK: Stone = { color: '#33423b', layer: LAYER.copper, rough: 0.5 };
const LOUVRE: Stone = { color: '#4a4038', layer: LAYER.wood, kind: KIND.louvre }, DOOR: Stone = { color: '#4b3428', layer: LAYER.wood }, VOID: Stone = { color: '#111110', kind: KIND.paint };
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const tr = (m4: THREE.Matrix4, x: number, y: number, z = 0) => m4.clone().multiply(at(x, y, z));
const TX = [-15.05, 10.4], TZ = 7.28, CX = -2.35, DX = -2.35, DZ = -1.35;
const STRING = 8.05, ORDER = 8.45, CAPITAL = 16.35, FRIEZE = 17.55, CORNICE = 18.6, EAVE = 19.95;
const FACE = 13.6;

/** obrys zdí: zadní a boční strany z OSM (mikulasOldTown.BODY), apsida vyhlazená, průčelí s ustupujícími poli */
const APSE: P2[] = [[16.18, -6.98], [18.65, -5.5], [20.2, -3.98], [21.32, -0.21], [20.98, 1.56], [20.23, 2.84], [18.96, 4.23], [16.42, 5.28]];
const curve = new THREE.CatmullRomCurve3(APSE.map(([x, z]) => V(x, 0, z))).getSpacedPoints(22).map((p): P2 => [p.x, p.z]);
const PLAN: P2[] = [
  [-20.66, -8.01], [-20.02, -8.2], [-19.77, -12.22], [-8.77, -12.29], [-8.76, -12.89], [2.54, -12.9], [2.47, -12.51], [16.02, -12.61], ...curve, [14.93, 6.51],
  [14.93, 13.1], [6.0, 13.1], [6.0, 12.45], [3.75, 12.45], [3.75, FACE], [-8.45, FACE], [-8.45, 12.55], [-10.8, 12.55], [-10.8, 13.1], [-19.3, 13.1], [-19.3, 12.5], [-21.32, 12.45], [-21.32, 3.57], [-20.66, 3.58],
];
type Face = { m: THREE.Matrix4; w: number };
/** rámec stěny mezi po sobě jdoucími body obrysu (obíhá tak, že ven je vlevo) */
const side = (b: P2, a: P2): Face => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return { m: at((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2, Math.atan2(-(b[1] - a[1]) / l, (b[0] - a[0]) / l)), w: l }; };
const faceAt = (x: number, z: number, w: number): Face => ({ m: at(x, 0, z), w });

const FRAME: Profile = [[0, 0], [0, 0.07], [0.06, 0.1], [0.2, 0.1], [0.24, 0.16], [0.32, 0.12], [0.34, 0]];

export function mikulas(m: Mason, st: Statues): void {
  body(m);
  centre(m, st);
  for (const x of TX) tower(m, st, x);
  dome(m);
  roofs(m);
}

function body(m: Mason): void {
  for (let i = 0; i < PLAN.length; i++) {
    const a = PLAN[i], b = PLAN[(i + 1) % PLAN.length], { m: f, w } = side(a, b), mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, holes: P2[][] = [];
    if (a[1] === FACE && b[1] === FACE) continue; // střed průčelí staví centre()
    const front = mz === 13.1, tall = w > 5.4;
    if (tall) bay(m, f, w, holes, front || mx > 14);
    else if (w > 2 && w < 2.6 && mz > 12) { // ustupující pole průčelí s oválným oknem
      const o = ellipse(0, 13.2, 0.72, 1.25, 26), low = shift(roundArch(0.95, 2.0, 8), 0, 3.1); holes.push(o, low);
      opening(m, f, o, 0.4, true); opening(m, tr(f, 0, 0), low, 0.5, false);
      m.fine(() => { cartouche(m, tr(f, 0, 14.9, 0.1), 0.5); cartouche(m, tr(f, 0, 11.45, 0.1), 0.42); });
      pediment(m, tr(f, 0, 16.4), 2.0, 0.75, true, 0.35);
    }
    m.wall(f, slab(w, -m.under, EAVE), holes, STUCCO);
  }
  // apsida: tři vysoká okna se šambránou a pilastry mezi nimi
  for (const [k, win] of [[3, 0], [6, 1], [9, 0], [12, 1], [15, 0], [18, 1], [21, 0]] as const) {
    const p = curve[k], q = curve[k + 1], { m: f } = side(p, q);
    if (win) blindWindow(m, tr(f, 0, 0, 0.02)); else pilaster(m, f, 0, 0.85);
  }
  // sokl, kordon a hlavní římsa obíhají celý kostel
  m.course(PLAN, [[0.22, -m.under], [0.22, 0.9], [0.16, 1.0], [0.06, 1.12], [0, 1.18]], 0, BASE);
  m.course(PLAN, [[0, 0], [0.05, 0.02], [0.08, 0.1], [0.18, 0.18], [0.2, 0.32], [0, 0.42]], STRING, TRIM);
  m.course(PLAN, [[0, 0], [0.07, 0.02], [0.07, 0.2], [0.12, 0.24], [0.12, 0.42], [0.2, 0.5], [0.24, 0.6], [0.3, 0.64], [0.32, 0.72], [0.66, 0.78], [0.68, 0.98], [0.74, 1.0], [0.84, 1.16], [0.86, 1.28], [0.8, 1.32]], CORNICE, TRIM);
  m.course(PLAN, [[0.88, 0], [0.88, 0.05], [-1.9, 0.75]], EAVE - 0.03, TILE);
  m.fine(() => m.course(PLAN, [[0.86, -0.04], [0.94, 0], [0.93, 0.07], [0.8, 0.08]], EAVE, COPPER));
  m.prism(PLAN, EAVE - 0.1, EAVE + 0.1, TILE);
}

/** otvor se skleněnou výplní, mříží a šambránou */
function opening(m: Mason, f: THREE.Matrix4, o: P2[], depth: number, closed: boolean, fill: Stone = GLASS): void {
  m.reveal(f, o, 0, -depth, TRIM, 0.04); m.panel(f, o, -depth + 0.02, fill); m.trim(f, closed ? o : jambs(o).slice(0, -1), FRAME.map(([a, b]) => [a * 0.75, b] as P2), TRIM, closed);
}

/** pole mezi pilastry: dole malé okno, v hlavním podlaží okno s nadokenní římsou, nad ním ovál */
function bay(m: Mason, f: THREE.Matrix4, w: number, holes: P2[][], rich: boolean): void {
  const low = shift(roundArch(1.05, 2.1, 10), 0, 3.0), mid = shift(roundArch(1.5, 3.9, 10, 0.35), 0, 10.2), oval = ellipse(0, 17.35, 0.78, 1.02, 28), n = w > 9.5 ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? 0 : (i - 0.5) * w * 0.5, g = tr(f, x, 0);
    holes.push(shift(low, x, 0), shift(mid, x, 0), shift(oval, x, 0));
    opening(m, g, low, 0.55, false); opening(m, g, mid, 0.55, false); opening(m, g, oval, 0.45, true);
    m.fine(() => {
      for (const y of [4.0, 5.0]) m.rod(V(-0.5, y, -0.3).applyMatrix4(g), V(0.5, y, -0.3).applyMatrix4(g), 0.02, IRON, 5);
      for (const e of [-0.25, 0, 0.25]) m.rod(V(e, 3, -0.3).applyMatrix4(g), V(e, 5.6, -0.3).applyMatrix4(g), 0.02, IRON, 5);
      m.trim(g, [[-1.0, 10.05], [1.0, 10.05]], [[-0.02, 0], [0, 0.24], [0.1, 0.22], [0.16, 0.12], [0.3, 0.05], [0.32, 0]], TRIM);
      cartouche(m, tr(g, 0, 9.35, 0.04), 0.5); cartouche(m, tr(g, 0, 15.05, 0.1), 0.46); cartouche(m, tr(g, 0, 18.42, 0.14), 0.3);
    });
    pediment(m, tr(g, 0, 15.25), 2.1, 0.62, false, 0.4);
  }
  for (const e of [-1, 1]) { pilaster(m, f, e * (w / 2 - 0.55), 0.85); if (rich && w > 7) pilaster(m, f, e * (w / 2 - 1.75), 0.72); }
  if (n === 2) pilaster(m, f, 0, 0.85);
}

/** vysoký pilastr od kordonu po římsu: patka, zapuštěné pole, iónská hlavice s čabrakou, nástavec přes vlys */
function pilaster(m: Mason, f: THREE.Matrix4, x: number, w: number, y0 = ORDER, y1 = FRIEZE, top = CORNICE + 0.05, z = 0.2): void {
  const g = tr(f, x, 0), box = (a: number, b: number, bw: number, d: number, s = TRIM) => { const q = slab(bw, a, b); m.plate(g, q, [], 0, d, s); m.reveal(g, q, d, 0, s); }, h = w * 1.35, yc = y1 - h;
  box(y0 + 0.5, yc + 0.1, w, z); box(y1 - 0.02, top, w * 1.02, z * 0.95);
  m.trim(g, [[-w / 2, y0], [w / 2, y0]], [[-0.62, z], [-0.55, z + 0.05], [-0.5, z + 0.02], [-0.42, z + 0.02], [-0.36, z + 0.1], [-0.24, z + 0.13], [-0.2, z + 0.13], [0, z + 0.13], [0.02, 0]], TRIM);
  for (const e of [-1, 1]) { const q = slab(0.13, y0, y0 + 0.36), k = tr(g, e * (w / 2 + 0.05), 0); m.plate(k, q, [], 0, z + 0.12, TRIM); m.reveal(k, q, z + 0.12, 0, TRIM); }
  if (y0 === ORDER) { box(1.0, STRING, w * 1.08, z * 0.8, STUCCO); }
  m.fine(() => {
    // hlavice: voluty, listy a festony
    const c = tr(g, 0, yc, z);
    for (const e of [-1, 1]) volute(m, tr(c, e * w * 0.44, h * 0.62, -0.05), w * 0.27, 0.16, TRIM, 1.9, e);
    m.trim(c, [[-w * 0.5, h * 0.62], [w * 0.5, h * 0.62]], [[-0.1, -z], [-0.1, 0.08], [0, 0.11], [0.06, 0.05]], TRIM);
    for (const e of [-0.3, 0, 0.3]) leaf(m, tr(c, e * w, h * 0.06, 0.0), w * 0.36, h * 0.5, 0.12, TRIM);
    for (let i = 0; i < 7; i++) { const t = i / 6 * 2 - 1; m.ball(...V(t * w * 0.34, h * (0.5 - 0.2 * (1 - t * t)), 0.09).applyMatrix4(c).toArray(), w * 0.075, TRIM, 6); }
  });
  { const q = slab(w * 1.32, y1 - h * 0.16, y1); m.plate(g, q, [], 0, z + 0.13, TRIM); m.reveal(g, q, z + 0.13, 0, TRIM); }
}

/** nadokenní římsa: trojúhelná, nebo segmentová */
function pediment(m: Mason, f: THREE.Matrix4, w: number, rise: number, round: boolean, d: number, s = TRIM): void {
  const p: P2[] = round ? Array.from({ length: 15 }, (_, i) => { const t = 1 - i / 7; return [t * w / 2, rise * (1 - t * t)] as P2; }) : [[w / 2, 0], [0, rise], [-w / 2, 0]];
  const wide: P2[] = round ? p : [[w / 2 + 0.22, 0], ...p.slice(0), [-w / 2 - 0.22, 0]];
  m.panel(f, [[-w / 2, 0], ...[...p].reverse().slice(1, -1), [w / 2, 0]], 0.1, s);
  m.trim(f, wide, [[-0.04, 0.05], [0, d * 0.45], [0.08, d * 0.55], [0.1, d * 0.85], [0.2, d], [0.24, d * 0.95], [0.27, 0]], s);
  m.trim(f, [[-w / 2 - 0.1, 0], [w / 2 + 0.1, 0]], [[0, 0], [0, d * 0.7], [0.08, d * 0.6], [0.14, d * 0.3], [0.2, 0]], s);
}

/** štuková kartuše: mušle z listů s volutami */
function cartouche(m: Mason, f: THREE.Matrix4, k: number): void {
  for (let i = 0; i < 5; i++) leaf(m, f.clone().multiply(new THREE.Matrix4().makeRotationZ((i - 2) * 0.55)), k * 0.5, k * 0.85, k * 0.25, TRIM);
  for (const e of [-1, 1]) volute(m, tr(f, e * k * 0.75, 0), k * 0.32, 0.08, TRIM, 1.6, e);
  m.ball(...V(0, 0, 0.05).applyMatrix4(f).toArray(), k * 0.22, TRIM, 8);
}

function blindWindow(m: Mason, f: THREE.Matrix4): void {
  const o = shift(roundArch(1.7, 4.3, 12, 0.5), 0, 9.7); m.panel(f, o, 0.05, GLASS); m.trim(f, jambs(o).slice(0, -1), [[-0.02, 0], [-0.02, 0.16], [0.06, 0.2], [0.24, 0.2], [0.3, 0.26], [0.42, 0]], TRIM);
  m.trim(f, [[-1.15, 9.6], [1.15, 9.6]], [[-0.1, 0], [-0.08, 0.3], [0.05, 0.3], [0.2, 0.15], [0.3, 0]], TRIM);
  m.fine(() => { for (let i = 1; i < 6; i++) m.rod(V(-0.85, 9.7 + i * 0.8, 0.08).applyMatrix4(f), V(0.85, 9.7 + i * 0.8, 0.08).applyMatrix4(f), 0.02, IRON, 5); for (const e of [-0.42, 0, 0.42]) m.rod(V(e, 9.7, 0.08).applyMatrix4(f), V(e, 14.4, 0.08).applyMatrix4(f), 0.02, IRON, 5); cartouche(m, tr(f, 0, 15.35, 0.16), 0.55); });
  pediment(m, tr(f, 0, 15.6), 2.3, 0.7, true, 0.42);
}

/** střed průčelí: portál, čtyři polosloupy, hlavní okno, segmentové římsy a atika se sochami a zlaceným monogramem */
function centre(m: Mason, st: Statues): void {
  const w = 12.2, f = at(CX, 0, FACE), win = shift(roundArch(2.3, 4.7, 16, 0.8), 0, 9.6), door = roundArch(2.5, 3.9, 16), holes = [win, shift(door, 0, 1.05)], g = tr(f, 0, 1.05);
  m.wall(f, slab(w, -m.under, EAVE), holes, STUCCO);
  opening(m, f, win, 0.7, false);
  m.fine(() => { for (let i = 1; i < 7; i++) m.rod(V(-1.15, 9.6 + i * 0.75, -0.55).applyMatrix4(f), V(1.15, 9.6 + i * 0.75, -0.55).applyMatrix4(f), 0.03, IRON, 5); for (const e of [-0.6, 0, 0.6]) m.rod(V(e, 9.6, -0.55).applyMatrix4(f), V(e, 15, -0.55).applyMatrix4(f), 0.03, IRON, 5); cartouche(m, tr(f, 0, 15.6, 0.2), 0.8); cartouche(m, tr(f, 0, 9.05, 0.1), 0.6); });
  pediment(m, tr(f, 0, 16.2), 3.3, 1.0, true, 0.55);
  // portál se dvěma sloupy a nadpražím, dveře s kováním
  m.reveal(g, door, 0, -0.8, BASE, 0.06); m.panel(g, door, -0.78, DOOR);
  m.trim(g, jambs(door).slice(0, -1), [[-0.03, 0], [-0.03, 0.1], [0.08, 0.16], [0.22, 0.14], [0.28, 0.22], [0.38, 0.18], [0.4, 0]], BASE);
  m.fine(() => {
    for (const e of [-1, 1]) for (const y of [0.25, 1.5, 2.75]) m.trim(g, shift(slab(0.85, 0, 1.0), e * 0.6, y), [[0, -0.77], [0, -0.7], [0.06, -0.69], [0.09, -0.77]], DOOR, true);
    m.panel(g, slab(0.03, 0, 5.1), -0.76, VOID); cartouche(m, tr(g, 0, 5.35, 0.25), 0.55);
  });
  for (const e of [-1, 1]) {
    const x = CX + e * 1.95, z = FACE + 0.5;
    m.box(x, z, 0.85, 1.05, -m.under, 1.9, BASE); m.loft(x, z, ATTIC_BASE.map(([r, y]) => [r * 0.29, 1.9 + y * 0.29] as P2), 18, BASE, 0, true); m.loft(x, z, [[0.29, 2.15], [0.3, 3.4], [0.25, 6.0]], 18, BASE, 0, true); corinthian(m, x, z, 6.0, 0.25, 0.62, BASE);
    m.box(x, z, 0.95, 1.15, 6.62, 7.2, BASE); m.course(rect(x, z, 0.95, 1.15), [[0, 0], [0.05, 0.04], [0.16, 0.14], [0.18, 0.24], [0, 0.3]], 7.0, BASE);
  }
  pediment(m, tr(f, 0, 7.25, 0.25), 3.4, 0.75, true, 0.75, BASE); m.box(CX, FACE + 0.4, 3.2, 0.8, 6.7, 7.25, BASE);
  m.fine(() => { for (const [e, id] of [[-1, 'biskup'], [1, 'kniha']] as const) stand(m, st, id, CX + e * 2.35, 7.35, FACE + 0.62, e * 0.25, 1.35); });
  // schodiště
  for (let i = 0; i < 6; i++) m.box(CX, FACE + 0.95 + (5 - i) * 0.17, 5.4 + (5 - i) * 0.4, 1.9 + (5 - i) * 0.34, i ? i * 0.175 - 0.02 : -m.under, (i + 1) * 0.175, { color: '#9a9184', soot: 0.2 });
  // polosloupy na soklech, nad dvojicí zalomené kladí a segmentová římsa
  for (const e of [-1, 1]) {
    const x0 = CX + e * 4.55;
    m.box(x0, FACE + 0.3, 2.9, 1.1, -m.under, STRING + 0.1, STUCCO); m.course(rect(x0, FACE + 0.3, 2.9, 1.1), [[0.12, 0], [0.12, 0.85], [0, 1.0]], 0, BASE); m.course(rect(x0, FACE + 0.3, 2.9, 1.1), [[0, 0], [0.06, 0.05], [0.16, 0.18], [0.18, 0.34], [0, 0.42]], STRING, TRIM); m.box(x0, FACE + 0.3, 2.9, 1.1, STRING + 0.3, ORDER, TRIM);
    m.fine(() => { for (const dx of [-0.72, 0.72]) m.trim(tr(f, x0 - CX + dx, 0, 0.85), shift(slab(0.85, 0, 4.6), 0, 2.2), [[0, 0], [0, 0.06], [0.07, 0.06], [0.1, 0]], TRIM, true); });
    for (const dx of [-0.75, 0.75]) {
      const x = x0 + dx, z = FACE + 0.34, r = 0.46;
      m.loft(x, z, ATTIC_BASE.map(([q, y]) => [q * r, ORDER + y * r] as P2), 26, TRIM, 0, true); m.loft(x, z, [[r, ORDER + 0.42], [r * 1.01, 11.5], [r * 0.86, CAPITAL + 0.1]], 26, TRIM, 0, true); corinthian(m, x, z, CAPITAL + 0.05, r * 0.86, 1.15, TRIM);
    }
    const p = rect(x0, FACE + 0.3, 2.7, 1.3);
    m.prism(p, FRIEZE, EAVE, STUCCO); m.course(p, [[0, 0], [0.06, 0.02], [0.06, 0.2], [0.12, 0.3], [0.1, 0.42], [0, 0.46]], FRIEZE, TRIM);
    m.course(p, [[0, 0], [0.1, 0.1], [0.14, 0.42], [0.26, 0.6], [0.3, 0.72], [0.6, 0.8], [0.62, 1.0], [0.76, 1.2], [0.76, 1.32], [-0.8, 1.38]], CORNICE, TRIM);
    // segmentové štíty nad dvojicemi, na nich sochy
    m.box(x0, FACE - 0.1, 3.0, 1.6, EAVE, EAVE + 0.5, STUCCO); pediment(m, tr(f, x0 - CX, EAVE + 0.4, 0.75), 3.2, 1.05, true, 0.55); m.prism(rect(x0, FACE - 0.35, 2.4, 1.9), EAVE + 0.3, EAVE + 1.2, STUCCO);
    m.fine(() => { stand(m, st, e < 0 ? 'kniha' : 'svetice', x0 + e * 0.75, EAVE + 1.25, FACE + 0.35, e * 0.4, 1.2); stand(m, st, e < 0 ? 'svetice' : 'biskup', x0 - e * 0.95, EAVE + 1.25, FACE + 0.35, -e * 0.2, 1.15); });
    for (const dx of [-0.75, 0.95]) m.box(x0 + (dx > 0 ? -e * 0.95 : e * 0.75), FACE + 0.35, 0.8, 0.7, EAVE + 0.7, EAVE + 1.28, TRIM);
  }
  // atika se štítem a volutami
  const a = tr(f, 0, 0, -0.55), y = EAVE + 0.1, gable: P2[] = [[-2.9, y], [2.9, y], [2.9, y + 1.1], [2.1, y + 1.7], [1.7, y + 3.0], [0, y + 4.0], [-1.7, y + 3.0], [-2.1, y + 1.7], [-2.9, y + 1.1]], o = ellipse(0, y + 1.75, 0.75, 0.95, 24);
  m.wall(a, gable, [o], STUCCO); opening(m, a, o, 0.4, true); m.wall(tr(a, 0, 0, -1).multiply(at(0, 0, 0, Math.PI)), gable, [], STUCCO); m.reveal(a, offset(gable, 0), 0, -1, STUCCO);
  m.trim(a, [[1.9, y + 2.9], [0, y + 4.1], [-1.9, y + 2.9]], [[-0.25, 0], [-0.2, 0.3], [0, 0.4], [0.15, 0.55], [0.25, 0.55], [0.3, -1]], TRIM);
  m.trim(a, [[3.0, y + 1.1], [2.2, y + 1.65], [1.85, y + 2.9]], [[-0.1, 0], [-0.05, 0.25], [0.1, 0.3], [0.14, -1]], TRIM); m.trim(a, [[-1.85, y + 2.9], [-2.2, y + 1.65], [-3.0, y + 1.1]], [[-0.1, 0], [-0.05, 0.25], [0.1, 0.3], [0.14, -1]], TRIM);
  m.fine(() => { for (const e of [-1, 1]) { volute(m, tr(a, e * 2.45, y + 1.0, 0.05), 0.55, 0.25, TRIM, 2, e); stand(m, st, e < 0 ? 'madona' : 'kniha', CX + e * 1.95, y + 2.95, FACE - 1.0, e * 0.3, 1.1); } });
  // zlacený monogram v paprscích
  const s = tr(a, 0, y + 5.6, -0.5), ray = (q: number, r0: number, r1: number, k: number) => { const P = (r: number, d: number, z: number) => V(Math.sin(q + d) * r * 0.72, Math.cos(q + d) * r * 1.15, z).applyMatrix4(s); for (const z of [0.04, -0.04]) { const A = P(r1, 0, 0), B = P(r0, -k, z), C = P(r0, k, z); if (z > 0) m.tri(A, B, C, GOLD); else m.tri(A, C, B, GOLD); } };
  m.box(CX, FACE - 1.05, 0.7, 0.7, y + 3.7, y + 4.5, TRIM);
  m.fine(() => { for (let i = 0; i < 28; i++) ray(i / 28 * Math.PI * 2, 0.55, i % 2 ? 1.25 : 1.0, 0.09); m.trim(s, ellipse(0, 0, 0.45, 0.7, 24), [[-0.05, 0], [0, 0.07], [0.05, 0], [0, -0.07], [-0.05, 0]], GOLD, true); m.panel(s, slab(0.1, -0.55, 0.55), 0.05, GOLD); m.panel(s, slab(0.55, -0.05, 0.05), 0.05, GOLD); });
  m.rod(V(CX, y + 4.4, FACE - 1.05), V(CX, y + 5.0, FACE - 1.05), 0.05, GOLD, 6);
}

function stand(m: Mason, st: Statues, id: string, x: number, y: number, z: number, yaw: number, k: number): void {
  if (st.has(id)) place(m, st, id, at(x, y, z, yaw).multiply(new THREE.Matrix4().makeScale(k, k, k)), FIGURE);
}

/** osmiúhelník se stěnami kolmo na osy: polovina šířky h, zkosení c */
const oct = (x: number, z: number, h: number, c = h * 0.586): P2[] => [[x - h + c, z - h], [x + h - c, z - h], [x + h, z - h + c], [x + h, z + h - c], [x + h - c, z + h], [x - h + c, z + h], [x - h, z + h - c], [x - h, z - h + c]];
/** plech nad osmiúhelníkem: prstence [půdorys, výška], na hranách a ve stěnách stojaté drážky */
function shell(m: Mason, rings: [P2[], number][], s: Stone, seams = 0): void {
  for (let i = 0; i + 1 < rings.length; i++) { const [p, y0] = rings[i], [q, y1] = rings[i + 1]; for (let k = 0; k < 8; k++) { const n = (k + 1) % 8; m.quad(V(p[k][0], y0, p[k][1]), V(q[k][0], y1, q[k][1]), V(q[n][0], y1, q[n][1]), V(p[n][0], y0, p[n][1]), s); } }
  if (seams) m.fine(() => { for (let i = 0; i + 1 < rings.length; i++) { const [p, y0] = rings[i], [q, y1] = rings[i + 1]; for (let k = 0; k < 8; k++) { const n = (k + 1) % 8; for (let j = 0; j < seams; j++) { const t = j / seams; m.rod(V(p[k][0] + (p[n][0] - p[k][0]) * t, y0, p[k][1] + (p[n][1] - p[k][1]) * t), V(q[k][0] + (q[n][0] - q[k][0]) * t, y1, q[k][1] + (q[n][1] - q[k][1]) * t), j ? 0.025 : 0.05, s, 4); } } } });
}
const rings = (x: number, z: number, p: P2[]): [P2[], number][] => p.map(([h, y]) => [oct(x, z, h), y]);

/** otevřená lucerna s osmi oblouky, pilastry a římsami */
function lantern(m: Mason, x: number, z: number, h: number, y0: number, y1: number, s: Stone): void {
  const p = oct(x, z, h), H = y1 - y0;
  for (let k = 0; k < 8; k++) {
    const { m: f, w } = side(p[k], p[(k + 1) % 8]), aw = w * 0.58, hole = shift(roundArch(aw, H * 0.72 - aw / 2, 10), 0, y0 + H * 0.12);
    m.plate(f, slab(w, y0, y1), [hole], -0.22, 0, s, true);
    m.trim(f, jambs(hole).slice(0, -1), [[0, 0], [0, 0.05], [0.07, 0.05], [0.09, 0]], s);
    const a = p[k]; m.rod(V(a[0], y0, a[1]), V(a[0], y1, a[1]), 0.13, s, 6);
  }
  m.course(p, [[0.2, 0], [0.2, 0.1], [0.08, 0.22], [0, 0.3]], y0, s); m.course(p, [[0, 0], [0.08, 0.06], [0.12, 0.2], [0.3, 0.32], [0.32, 0.44], [-0.4, 0.5]], y1 - 0.32, s);
}

/** zlacená koule a dvojramenný kříž s paprsky */
function cross(m: Mason, x: number, z: number, y: number, h: number, r: number): void {
  m.ball(x, y, z, r, GOLD, 22, 0.92); m.rod(V(x, y + r * 0.8, z), V(x, y + h, z), 0.05, GOLD, 6);
  m.fine(() => {
    for (const [t, l] of [[0.62, 0.62], [0.8, 0.4]]) { const yy = y + h * t; m.rod(V(x - l, yy, z), V(x + l, yy, z), 0.045, GOLD, 6); for (const e of [-1, 1]) for (const [dx, dy] of [[0.1, 0], [0, 0.09], [0, -0.09]]) m.ball(x + e * (l + dx), yy + dy, z, 0.065, GOLD, 6); }
    for (const [dx, dy] of [[0, 0.1], [0.09, 0], [-0.09, 0]]) m.ball(x + dx, y + h + dy, z, 0.065, GOLD, 6);
    for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * Math.PI * 2; m.rod(V(x, y + h * 0.62, z), V(x + Math.cos(a) * 0.38, y + h * 0.62 + Math.sin(a) * 0.38, z), 0.018, GOLD, 4, 0.004); }
  });
}

function tower(m: Mason, st: Statues, x: number): void {
  // sokl zvonice s rámovanými poli
  const b = 4.45, y0 = EAVE + 0.1, y1 = 23.35, plan = rect(x, TZ, b * 2, b * 2);
  m.prism(plan, y0 - 0.5, y1, STUCCO); m.course(plan, [[0.12, 0], [0.12, 0.35], [0, 0.45]], y0 + 0.25, TRIM); m.course(plan, [[0, 0], [0.08, 0.05], [0.14, 0.16], [0.36, 0.24], [0.38, 0.36], [0, 0.45]], y1 - 0.4, TRIM);
  for (let i = 0; i < 4; i++) m.fine(() => {
    const f = at(x, 0, TZ, i * Math.PI / 2).multiply(at(0, 0, b)), q: P2[] = [[-1.7, 21.1], [1.7, 21.1], [1.7, 21.5], [1.95, 21.75], [1.7, 22.0], [1.7, 22.4], [-1.7, 22.4], [-1.7, 22.0], [-1.95, 21.75], [-1.7, 21.5]];
    m.trim(f, q, [[0, 0], [0, 0.06], [0.09, 0.06], [0.12, 0]], TRIM, true);
    for (const e of [-1, 1]) m.trim(f, shift(slab(1.2, 21.1, 22.4), e * 3.2, 0), [[0, 0], [0, 0.05], [0.07, 0.05], [0.1, 0]], TRIM, true);
  });
  // zvonicové patro: hlavní stěny s oknem a římsou vzedmutou do oblouku, zkosená nároží
  const h = 4.05, c = 1.5, W = 2 * (h - c), Y = 33.0, bump = (u: number) => (Math.abs(u) < 1.75 ? 1.25 * Math.cos(u / 1.75 * Math.PI / 2) ** 1.4 : 0);
  const arc: P2[] = Array.from({ length: 19 }, (_, i) => { const u = 1.75 - i / 18 * 3.5; return [u, Y + bump(u)] as P2; }), line: P2[] = [[W / 2 + 0.2, Y], ...arc, [-W / 2 - 0.2, Y]];
  const crown: Profile = [[-1.05, 0], [-1.05, 0.08], [-0.85, 0.12], [-0.6, 0.12], [-0.55, 0.22], [-0.35, 0.3], [-0.3, 0.6], [-0.1, 0.64], [0, 0.78], [0.1, 0.78], [0.14, 0.3], [0.1, -0.6]];
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2, f = at(x, 0, TZ, a).multiply(at(0, 0, h)), win = shift(roundArch(1.9, 4.9, 14), 0, 24.6);
    m.wall(f, [[-W / 2, y1], [W / 2, y1], [W / 2, Y], ...arc, [-W / 2, Y]], [win], STUCCO);
    opening(m, f, win, 0.5, false, LOUVRE);
    m.fine(() => { for (let k = 0; k < 22; k++) { const y = 24.7 + k * 0.23, q = [V(-0.93, y, -0.3), V(0.93, y, -0.3), V(0.93, y + 0.15, -0.45), V(-0.93, y + 0.15, -0.45)].map((v) => v.applyMatrix4(f)); m.quad(q[0], q[1], q[2], q[3], { color: '#4a4038', layer: LAYER.wood }); } cartouche(m, tr(f, 0, 30.75, 0.12), 0.5); m.trim(f, [[-1.35, 24.5], [1.35, 24.5]], [[-0.05, 0], [0, 0.3], [0.12, 0.3], [0.25, 0]], TRIM); });
    pediment(m, tr(f, 0, 31.05), 2.5, 0.6, true, 0.42);
    for (const e of [-1, 1]) pilaster(m, f, e * (W / 2 - 0.42), 0.66, 23.45, 32.0, Y - 0.95, 0.17);
    m.trim(f, line, crown, TRIM);
    // plechový hřbet vzedmuté římsy zapuštěný do báně
    for (let k = 0; k + 1 < arc.length; k++) { const [p, q] = [arc[k], arc[k + 1]]; m.quad(V(p[0], p[1] + 0.12, 0.72).applyMatrix4(f), V(p[0], p[1] + 0.12, -2.2).applyMatrix4(f), V(q[0], q[1] + 0.12, -2.2).applyMatrix4(f), V(q[0], q[1] + 0.12, 0.72).applyMatrix4(f), COPPER); m.quad(V(q[0], q[1] + 0.12, 0.72).applyMatrix4(f), V(q[0], q[1] + 0.12, -2.2).applyMatrix4(f), V(p[0], p[1] + 0.12, -2.2).applyMatrix4(f), V(p[0], p[1] + 0.12, 0.72).applyMatrix4(f), COPPER); }
    // nároží
    const g = at(x, 0, TZ, a + Math.PI / 4).multiply(at(0, 0, (2 * h - c) / Math.SQRT2)), cw = c * Math.SQRT2;
    m.wall(g, slab(cw, y1, Y), [], STUCCO); m.trim(g, [[cw / 2 + 0.25, Y], [-cw / 2 - 0.25, Y]], crown, TRIM);
    for (const e of [-1, 1]) pilaster(m, g, e * (cw / 2 - 0.36), 0.56, 23.45, 32.0, Y - 0.95, 0.15);
    // sochy na nárožích soklu
    if (i !== 2) m.fine(() => { const k = 3.98, sx = x + Math.sin(a + Math.PI / 4) * k * Math.SQRT2, sz = TZ + Math.cos(a + Math.PI / 4) * k * Math.SQRT2; m.box(sx, sz, 0.8, 0.8, y1 - 0.05, y1 + 0.35, TRIM, Math.PI / 4); stand(m, st, ['kniha', 'svetice', 'kniha', 'biskup'][i], sx, y1 + 0.33, sz, a + Math.PI / 4, 1.12); });
  }
  // prohnutá měděná báň, černozelená lucerna, cibule, zlatá koule s křížem
  shell(m, [[oct(x, TZ, h + 0.62, c + 0.3), 33.08], [oct(x, TZ, h + 0.35, c + 0.35), 33.6], [oct(x, TZ, 3.8, 1.75), 34.5], [oct(x, TZ, 3.25), 35.5], [oct(x, TZ, 2.7), 36.25], [oct(x, TZ, 2.4), 36.8]], COPPER, 3);
  shell(m, rings(x, TZ, [[2.4, 36.8], [2.62, 36.85], [2.66, 37.05], [2.4, 37.25], [2.2, 37.6], [2.25, 37.75], [2.05, 37.9]]), BLACK);
  lantern(m, x, TZ, 1.88, 37.9, 41.9, BLACK);
  shell(m, rings(x, TZ, [[2.2, 41.98], [1.85, 42.25], [1.5, 42.42], [1.46, 42.55], [1.72, 42.75], [1.92, 43.1], [1.96, 43.4], [1.82, 43.75], [1.45, 44.1], [1.0, 44.35], [0.72, 44.6], [0.6, 44.85]]), COPPER, 2);
  shell(m, rings(x, TZ, [[0.6, 44.82], [0.75, 44.9], [0.72, 45.0], [0.42, 45.25], [0.22, 45.8], [0.1, 46.3]]), BLACK);
  cross(m, x, TZ, 46.4, 2.3, 0.33);
}

function dome(m: Mason): void {
  const h = 7.6, p = oct(DX, DZ, h), Y = 32.9;
  for (let k = 0; k < 8; k++) {
    const { m: f, w } = side(p[k], p[(k + 1) % 8]), win = shift(roundArch(2.1, 4.4, 14, 0.7), 0, 25.6);
    m.wall(f, slab(w, 19, Y + 0.3), [win], STUCCO); opening(m, f, win, 0.5, false);
    m.fine(() => { for (let i = 1; i < 6; i++) m.rod(V(-1.05, 25.6 + i * 0.85, -0.35).applyMatrix4(f), V(1.05, 25.6 + i * 0.85, -0.35).applyMatrix4(f), 0.025, IRON, 5); for (const e of [-0.35, 0.35]) m.rod(V(e, 25.6, -0.35).applyMatrix4(f), V(e, 30.6, -0.35).applyMatrix4(f), 0.025, IRON, 5); m.trim(f, [[-1.5, 25.45], [1.5, 25.45]], [[-0.05, 0], [0, 0.3], [0.12, 0.3], [0.25, 0]], TRIM); });
    pediment(m, tr(f, 0, 31.15), 2.7, 0.6, true, 0.4);
    for (const e of [-1, 1]) pilaster(m, f, e * (w / 2 - 0.62), 0.78, 23.6, 32.0, Y + 0.05, 0.18);
    if (k % 2 === 0) pediment(m, tr(f, 0, Y + 1.0, 0.1), w - 1.2, 1.2, false, 0.6);
  }
  m.course(p, [[0, 0], [0.07, 0.03], [0.1, 0.22], [0.2, 0.3], [0.24, 0.42], [0.55, 0.5], [0.58, 0.66], [0.7, 0.82], [0.68, 0.95], [-0.5, 1.0]], Y, TRIM); m.course(p, [[0, 0], [0.1, 0.05], [0.14, 0.2], [0, 0.35]], 23.2, TRIM);
  shell(m, rings(DX, DZ, [[8.35, 33.82], [7.95, 34.35], [7.45, 34.85], [7.15, 35.3], [7.2, 35.45], [6.95, 35.95], [6.3, 36.75], [5.3, 37.6], [4.0, 38.4], [2.9, 38.95], [2.45, 39.3], [2.4, 39.5]]), COPPER, 5);
  lantern(m, DX, DZ, 1.95, 39.45, 43.0, TRIM);
  shell(m, rings(DX, DZ, [[2.35, 43.12], [2.0, 43.45], [1.55, 43.75], [1.0, 43.95], [0.5, 44.15], [0.3, 44.5], [0.12, 44.9]]), COPPER, 2);
  cross(m, DX, DZ, 45.0, 1.9, 0.27);
}

function roofs(m: Mason): void {
  hipRoof(m, -13.1, -3.7, 14.2, 17.0, 4.5, 20.4, 24.9, TILE, true); hipRoof(m, 9.9, -3.2, 11.6, 19.0, 8, 20.4, 24.9, TILE, true);
  // valba nad obloukem apsidy
  const top = V(13.6, 25.5, -0.7);
  for (let i = 0; i + 1 < curve.length; i++) { const k = (p: P2, y: number, q: number) => V(p[0] + (top.x - p[0]) * q, y, p[1] + (top.z - p[1]) * q); m.quad(k(curve[i + 1], 20.25, 0.03), k(curve[i], 20.25, 0.03), k(curve[i], 23.4, 0.5), k(curve[i + 1], 23.4, 0.5), TILE); m.tri(k(curve[i + 1], 23.4, 0.5), k(curve[i], 23.4, 0.5), top, TILE); }
  // sanktusník
  const x = 14.2, z = -0.7; shell(m, rings(x, z, [[1.05, 24.2], [0.95, 25.7], [1.05, 25.8], [0.8, 26.05]]), BLACK); lantern(m, x, z, 0.72, 26.05, 28.2, BLACK);
  shell(m, rings(x, z, [[1.0, 28.35], [0.95, 28.6], [0.8, 29.1], [0.5, 29.5], [0.28, 29.75], [0.34, 29.9], [0.12, 30.6], [0.05, 31.2]]), COPPER, 2); cross(m, x, z, 31.35, 1.4, 0.2);
}
