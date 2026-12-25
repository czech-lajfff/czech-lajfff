// Leopoldova a Táborská brána na Vyšehradě podrobně. Rozměry sdílí s běžným modelem (vysehradGatesPlan.ts); vnitřní líce
// bran nejsou doložené fotografií, mají jen hladké členění. Zvířata a maskaron jsou zjednodušená vlastní práce.
import * as THREE from 'three';
import { ends, lawn, offset, walkQuads, type Rampart, type XZ } from '../../rampart';
import { LEO, LEO_RAMPARTS, LEO_WALKS, TAB, TAB_RAMPARTS, TAB_WALKS, type Arch } from '../../vysehradGatesPlan';
import { IRON, shield, slab } from './gothic';
import { KIND, LAYER, at, ellipse, rect, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf, volute } from './ornament';
import { V, block, scaled, tr } from './palace';
import { TURF_STONE, tufts } from './turf';

const PATH: Stone = { color: '#c4b9a6', rough: 0.95 }, STONE: Stone = { color: '#aa9d80', soot: 0.2 }, BOSS: Stone = { color: '#a09273', soot: 0.26 }, TRIM: Stone = { color: '#b1a487', soot: 0.24 }, DARK: Stone = { color: '#5f584b', soot: 0.5 };
const BRICK: Stone = { color: '#937466', kind: KIND.rubble, soot: 0.22 }, ROLL: Stone = { color: '#6c655a', soot: 0.45 }, OAK: Stone = { color: '#3a3029', layer: LAYER.wood, rough: 0.75 }, HOLE: Stone = { color: '#1d1b19', kind: KIND.paint, rough: 0.9, ao: 0.4 };
const PLASTER: Stone = { color: '#d9d3c3', layer: LAYER.stucco, soot: 0.1 }, ASHLAR: Stone = { color: '#8f7d62', kind: KIND.ashlar, soot: 0.36 }, TILE: Stone = { color: '#b5603f', layer: LAYER.tile, rough: 0.8 }, CAP: Stone = { color: '#86604b', layer: LAYER.tile, rough: 0.85 };
const CORNICE: Profile = [[0, 0], [0.06, 0.04], [0.1, 0.18], [0.22, 0.24], [0.26, 0.36], [0.5, 0.42], [0.5, 0.56], [0.58, 0.62], [0.62, 0.7], [-0.4, 0.7]];
const small = (k: number): Profile => CORNICE.map(([a, b]) => [a * k, b * k] as P2);
const FRONT = at(LEO.hx, 0, 0, Math.PI / 2), BACK = at(-LEO.hx, 0, 0, -Math.PI / 2);
const opening = (a: Arch, y0: number, seg = 14): P2[] => { const p = roundArch(a.w, a.spring, seg, (a.crown - a.spring) / (a.w / 2)); p[0] = [-a.w / 2, y0]; p[1] = [a.w / 2, y0]; return p; };

/** klenáky kolem oblouku, prostřední vyšší a předsazený */
function voussoirs(m: Mason, f: THREE.Matrix4, a: Arch, n: number, depth: number, out: number, s: Stone, key = 1): void {
  const rise = a.crown - a.spring, p = (t: number, k: number): P2 => [(a.w / 2 + k) * Math.cos(t), a.spring + (rise + k) * Math.sin(t)];
  for (let i = 0; i < n; i++) {
    const t0 = Math.PI * i / n + 0.012, t1 = Math.PI * (i + 1) / n - 0.012, mid = i === (n - 1) / 2, d = mid ? depth * key : depth * (i % 2 ? 0.86 : 1), q: P2[] = [p(t0, 0), p(t0, d), p(t1, d), p(t1, 0)];
    m.plate(f, q, [], 0, mid ? out * 1.8 : out, s); m.reveal(f, [...q].reverse(), mid ? out * 1.8 : out, 0, s);
  }
}
/** bosovaný pilastr: střídavě hrubší a hladší kvádry mezi patkou a hlavicí */
function bossed(m: Mason, f: THREE.Matrix4, x0: number, x1: number, y0: number, y1: number, z: number, course = 0.72): void {
  const n = Math.round((y1 - y0) / course), h = (y1 - y0) / n;
  block(m, f, x0 + 0.05, x1 - 0.05, y0, y1, 0, z - 0.07, STONE);
  for (let i = 0; i < n; i++) block(m, f, x0, x1, y0 + i * h + 0.025, y0 + (i + 1) * h - 0.025, 0, i % 2 ? z : z + 0.06, i % 2 ? STONE : BOSS);
}
/** plochá deska zadaná obrysem s boky */
function relief(m: Mason, f: THREE.Matrix4, p: P2[], z: number, s: Stone): void { m.panel(f, p, z, s); m.reveal(f, p, z, 0, s); }

export function leopoldGate(m: Mason): void {
  const u = -3, { hx, hz, arch, door, attic: a } = LEO, main = opening(arch, u), side = (e: number): P2[] => shift([[-door.w / 2, u], [door.w / 2, u], [door.w / 2, door.h], [-door.w / 2, door.h]], e * door.z, 0), holes = [main, side(1), side(-1)];
  const face: P2[] = [[-hz, u], [hz, u], [hz, LEO.cornice], [-hz, LEO.cornice]];
  m.wall(FRONT, face, holes, STONE); m.wall(BACK, face, holes, STONE);
  for (const h of holes) m.reveal(FRONT, h, 0, -hx * 2, STONE);
  for (const e of [-1, 1]) m.wall(at(0, 0, e * hz, e > 0 ? 0 : Math.PI), slab(hx * 2, u, LEO.cornice), [], STONE);
  for (const [f, front] of [[FRONT, true], [BACK, false]] as const) {
    voussoirs(m, f, arch, 9, 0.95, front ? 0.12 : 0.05, front ? BOSS : STONE, 1.05);
    for (const e of [-1, 1]) {
      for (const [p, r] of LEO.pilasters) {
        const x0 = e > 0 ? p : -r, x1 = e > 0 ? r : -p;
        if (front) bossed(m, f, x0, x1, LEO.plinth, LEO.impost, 0.26); else block(m, f, x0, x1, LEO.plinth, LEO.impost, 0, 0.14, STONE);
        block(m, f, x0 - 0.08, x1 + 0.08, u, LEO.plinth - 0.2, 0, front ? 0.42 : 0.22, STONE); block(m, f, x0 - 0.05, x1 + 0.05, LEO.plinth - 0.2, LEO.plinth, 0, front ? 0.36 : 0.18, TRIM);
        const z = front ? 0.26 : 0.14; block(m, f, x0 - 0.05, x1 + 0.05, LEO.impost, LEO.impost + 0.1, 0, z + 0.06, TRIM); block(m, f, x0 - 0.12, x1 + 0.12, LEO.impost + 0.1, LEO.impost + 0.22, 0, z + 0.14, TRIM); block(m, f, x0 - 0.2, x1 + 0.2, LEO.impost + 0.22, LEO.frieze, 0, z + 0.24, TRIM);
        // předsazené kladí nad pilastrem
        block(m, f, x0, x1, LEO.frieze, LEO.cornice, 0, z, STONE);
      }
      // boční průchod: klínový trojklenák a zapuštěné pole nad ním
      const g = tr(f, e * door.z, door.h), k = front ? 0.12 : 0.04;
      for (const [q, o] of [[[[-0.2, 0], [0.2, 0], [0.36, 1.5], [-0.36, 1.5]], 1.7], [[[0.23, 0], [0.68, 0], [0.68, 0.62], [0.32, 1.05]], 1], [[[-0.68, 0], [-0.23, 0], [-0.32, 1.05], [-0.68, 0.62]], 1]] as [P2[], number][]) relief(m, g, q, k * o, BOSS);
      if (front) m.trim(tr(f, e * door.z, 0), [[0.62, 5], [0.62, 7.45], [-0.62, 7.45], [-0.62, 5], [0.62, 5]], [[0, 0], [0, 0.05], [0.07, 0.05], [0.09, 0]], TRIM);
    }
    const z = front ? 0.3 : 0.16;
    block(m, f, -hz, hz, LEO.architrave - 0.12, LEO.architrave - 0.02, 0, z, TRIM); block(m, f, -hz, hz, LEO.architrave - 0.02, LEO.architrave + 0.12, 0, z + 0.07, TRIM);
  }
  // dřevěná výplň oblouku s kováním
  const lun = main.map(([x, y]) => [x, Math.max(y, arch.spring - 0.1)] as P2), lf = tr(FRONT, 0, 0, -0.5);
  m.panel(lf, lun, 0, OAK); m.panel(tr(lf, 0, 0, -0.12).multiply(at(0, 0, 0, Math.PI)), lun, 0, OAK); block(m, lf, -arch.w / 2, arch.w / 2, arch.spring - 0.24, arch.spring - 0.06, -0.14, 0.08, OAK);
  m.fine(() => { for (let r = 0; r < 4; r++) for (let i = -7; i <= 7; i++) { const x = i * 0.28 + (r % 2) * 0.14, y = arch.spring + 0.12 + r * 0.34, k = x / (arch.w / 2); if (Math.abs(k) < 0.95 && y < arch.spring + (arch.crown - arch.spring) * Math.sqrt(1 - k * k) - 0.1) m.mesh(new THREE.ConeGeometry(0.035, 0.04, 5).rotateX(Math.PI / 2), tr(lf, x, y, 0.02), IRON); } });
  // hlavní římsa se zalomením a klínem uprostřed průčelí
  const F = hx + 0.28, H = hz + 0.02, i = LEO.pilasters[0][1], plan: P2[] = [[-F + 0.1, -H], [F - 0.1, -H], [F - 0.1, -i], [F + 0.14, -i], [F + 0.14, -0.72], [F + 0.75, 0], [F + 0.14, 0.72], [F + 0.14, i], [F - 0.1, i], [F - 0.1, H], [-F + 0.1, H]];
  m.course(plan, CORNICE, LEO.cornice, TRIM); m.prism(plan, LEO.deck - 0.15, LEO.deck - 0.01, STONE); m.prism(plan, LEO.cornice, LEO.cornice + 0.02, STONE, false, true);
  attic(m); mask(m, scaled(tr(FRONT, 0, 8.62, 0.36), 1.3));
  // hradby s náspem a opěrné zdi
  ramparts(m, LEO_RAMPARTS, LEO_WALKS);
  for (const [ax, az, bx, bz, t, h] of LEO.retaining) { const l = Math.hypot(bx - ax, bz - az), y = Math.atan2(-(bz - az), bx - ax); m.box((ax + bx) / 2, (az + bz) / 2, l, t, u, h, STONE, y); m.box((ax + bx) / 2, (az + bz) / 2, l + 0.1, t + 0.14, h, h + 0.12, TRIM, y); }
  for (const e of [-1, 1]) gateLeaf(m, e);
}

/** cihlová hradba s kamenným oblounem a trávou na náspu, u nároží kvádry */
function ramparts(m: Mason, list: Rampart[], walks: XZ[][]): void {
  // tráva na pěšině a těsně u ní neroste
  const bare = (x: number, z: number) => walks.some((w) => w.slice(1).some((b, i) => { const a = w[i], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < 0.95; }));
  for (const q of walkQuads(list, walks)) m.quad(V(q[0], q[1], q[2]), V(q[3], q[4], q[5]), V(q[6], q[7], q[8]), V(q[9], q[10], q[11]), PATH);
  for (const r of list) {
    const inner = offset(r.line, 0.7);
    r.line.slice(1).forEach((b, i) => {
      const a = r.line[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]), ox = (b[1] - a[1]) / l, oz = -(b[0] - a[0]) / l, n = Math.max(1, Math.round(l / 6));
      const P = (t: number, o: number, y: number) => V(a[0] + (b[0] - a[0]) * t + ox * o, r.top[i] + (r.top[i + 1] - r.top[i]) * t + y, a[1] + (b[1] - a[1]) * t + oz * o), F = (t: number) => P(t, 0, 0).setY(r.foot);
      for (let j = 0; j < n; j++) {
        const s = j / n, e = (j + 1) / n, strip = (o0: number, y0: number, o1: number, y1: number, c: Stone) => m.quad(P(s, o0, y0), P(s, o1, y1), P(e, o1, y1), P(e, o0, y0), c);
        if (!r.open) m.quad(F(s), P(s, 0, -0.42), P(e, 0, -0.42), F(e), BRICK);
        const q: P2[] = [[0, -0.42], [0.1, -0.4], [0.17, -0.31], [0.17, -0.21], [0.1, -0.12], [0.04, -0.1], [0.12, -0.08], [0.12, 0.06], [-0.75, 0.08]];
        for (let c = 1; c < q.length; c++) strip(q[c - 1][0], q[c - 1][1], q[c][0], q[c][1], ROLL);
      }
      // koruna na pokos pod deskami: v rozích bez mezery mezi zdí a trávou
      m.quad(V(a[0], r.top[i], a[1]), V(inner[i][0], r.top[i] + 0.06, inner[i][1]), V(inner[i + 1][0], r.top[i + 1] + 0.06, inner[i + 1][1]), V(b[0], r.top[i + 1], b[1]), ROLL);
      // spáry krycích desek
      m.fine(() => { const c = Math.round(l / 1.6); for (let j = 1; j < c; j++) m.rod(P(j / c, 0.125, 0.065), P(j / c, -0.6, 0.085), 0.012, DARK, 3); });
    });
    for (const q of lawn(r)) m.quad(V(q[0], q[1] + 0.03, q[2]), V(q[3], q[4], q[5]), V(q[6], q[7], q[8]), V(q[9], q[10] + 0.03, q[11]), TURF_STONE);
    tufts(m, lawn(r), 5_000, (x, z) => bare(x, z) ? 0 : 1, 1413);
    if (!r.open) ends(r).forEach((q, e) => { const v = e ? r.line.length - 1 : 0, p = [[r.line[v][0], r.top[v], r.line[v][1]], ...q]; for (let i = 1; i < p.length; i++) { const [a, b] = e ? [p[i - 1], p[i]] : [p[i], p[i - 1]]; m.quad(V(a[0], r.foot, a[2]), V(a[0], a[1], a[2]), V(b[0], b[1], b[2]), V(b[0], r.foot, b[2]), BRICK); } });
  }
}

/** otevřené křídlo železné mříže před bránou */
function gateLeaf(m: Mason, e: number): void {
  m.fine(() => {
    const a = V(LEO.hx + 0.6, 0, e * 7.35), n = 17, L = 3.3, dir = V(0.95, 0, e * 0.31), p = (t: number, y: number) => a.clone().addScaledVector(dir, t * L).setY(y);
    for (let i = 0; i <= n; i++) { const t = i / n, y = 3.1 - 0.35 * Math.sin(Math.PI * t); m.rod(p(t, 0.12), p(t, y), 0.022, IRON, 5); m.rod(p(t, y), p(t, y + 0.2), 0.04, IRON, 5, 0.004); }
    for (const y of [0.25, 1.15, 2.55]) m.rod(p(0, y), p(1, y), 0.035, IRON, 6);
    for (const t of [0, 1]) m.rod(p(t, -0.3), p(t, 3.4), 0.06, IRON, 8);
    m.rod(p(0, 1.15), p(1, 0.25), 0.025, IRON, 5); m.rod(p(0, 1.2), p(1, 2.5), 0.025, IRON, 5);
  });
}

function attic(m: Mason): void {
  const { attic: a, hx } = LEO, y0 = LEO.deck, f = FRONT, back = tr(FRONT, 0, 0, -a.t).multiply(at(0, 0, 0, Math.PI));
  const half: P2[] = [[a.lion[1], y0], [a.lion[1], a.lionTop - 0.1], [a.lion[0], a.lionTop - 0.1]];
  // konkávní křídlo voluty od podstavce lva k římse
  for (let i = 0; i <= 8; i++) { const t = i / 8 * Math.PI / 2; half.push([a.half + 0.05 + 0.92 * (1 - Math.sin(t)), 13.25 - 2.25 * Math.cos(t)]); }
  half.push([a.half, a.top]);
  const line: P2[] = [...half, [0, a.apex], ...half.map(([x, y]) => [-x, y] as P2).reverse()];
  m.wall(f, line, [], STONE); m.wall(back, line, [], STONE); m.reveal(f, [...line], 0, -a.t, STONE);
  m.reveal(f, line.map(([x, y]) => [x, y + 0.001] as P2), 0.001, -a.t, TRIM);
  for (const e of [-1, 1]) {
    const x0 = e > 0 ? a.pilaster : -a.half, x1 = e > 0 ? a.half : -a.pilaster;
    bossed(m, f, x0, x1, y0, a.eave, 0.2, 0.55); block(m, back, x0, x1, y0, a.eave, 0, 0.1, STONE);
    // římsa nad pilastrem, obíhá i boky nástavce
    for (const [y, h, o] of [[0, 0.12, 0.1], [0.12, 0.12, 0.24], [0.24, 0.16, 0.4]] as const) block(m, f, e > 0 ? x0 - 0.1 : x0 - o, e > 0 ? x1 + o : x1 + 0.1, a.eave + y, a.eave + y + h, -a.t - o * 0.5, 0.2 + o, TRIM);
    // podstavec lva
    const px = e * (a.lion[0] + a.lion[1]) / 2; block(m, f, px - 0.68, px + 0.68, a.lionTop - 0.14, a.lionTop, -a.t - 0.05, 0.12, TRIM); block(m, f, px - 0.62, px + 0.62, y0, y0 + 0.25, 0, 0.08, TRIM);
    lion(m, scaled(tr(f, px - e * 0.05, a.lionTop, -0.62).multiply(at(0, 0, 0, e * 1.3)), 0.92));
    m.fine(() => m.trim(f, half.slice(3, 12).map(([x, y]) => [e * x, y] as P2)[e > 0 ? 'slice' : 'reverse'](), [[0, 0], [0.02, 0.09], [-0.1, 0.09], [-0.12, 0]], TRIM));
    const r = Math.atan2(a.apex - a.top, a.half), L = Math.hypot(a.half + 0.45, a.apex - a.top + 0.15);
    // šikmá římsa štítu
    const g = tr(f, 0, a.apex + 0.12).multiply(new THREE.Matrix4().makeRotationZ(-e * r)); for (const [y, h, o] of [[-0.42, 0.12, 0.12], [-0.3, 0.14, 0.26], [-0.16, 0.18, 0.42]] as const) block(m, g, e > 0 ? 0 : -L, e > 0 ? L : 0, y, y + h, -a.t - o * 0.4, o, TRIM);
    // koule na podstavci
    const q = V(hx - 0.5, 0, -e * a.ball), y = a.apex - (a.apex - a.top) * a.ball / a.half + 0.1; m.box(q.x, q.z, 0.72, 0.72, y - 0.3, y + 0.55, TRIM); m.box(q.x, q.z, 0.86, 0.86, y + 0.55, y + 0.68, TRIM); m.loft(q.x, q.z, [[0.3, y + 0.68], [0.18, y + 0.8], [0.2, y + 0.86]], 12, DARK); m.ball(q.x, y + 1.24, q.z, 0.43, DARK, 20);
    cartouche(m, tr(f, e * 1.52, 12.7, 0.03), 1.05, '#8b8069', false);
  }
  cartouche(m, tr(f, 0, 14.2, 0.03), 1.15, '#8b8069', true);
  // strážní arkýř klínového půdorysu se střílnami
  const prow = (w: number, d: number): P2[] => [[hx - 0.05, -w], [hx + 0.12, -w], [hx + d, 0], [hx + 0.12, w], [hx - 0.05, w]];
  m.prism(prow(0.8, 1.05), y0, y0 + 0.28, TRIM); m.prism(prow(0.68, 0.86), y0 + 0.28, 12.2, { ...TRIM, color: '#c9bb95' }); m.prism(prow(0.8, 1.05), 12.2, 12.42, TRIM);
  { const p = prow(0.8, 1.05), top = V(hx, 12.9, 0); for (let i = 1; i < 3; i++) m.tri(V(p[i][0], 12.42, p[i][1]), top, V(p[i + 1][0], 12.42, p[i + 1][1]), TRIM); }
  for (const e of [-1, 1]) { const A = V(hx + 0.86, 0, 0), B = V(hx + 0.12, 0, e * 0.68), c = A.clone().add(B).multiplyScalar(0.5), yaw = Math.atan2(0.68, e * 0.74); m.panel(at(c.x, 11.55, c.z, yaw), slab(0.13, -0.32, 0.32), 0.012, HOLE); m.trim(at(c.x, 11.55, c.z, yaw), [[0.065, -0.32], [0.065, 0.32], [-0.065, 0.32], [-0.065, -0.32], [0.065, -0.32]], [[0, 0], [0, 0.03], [0.05, 0.03], [0.05, 0]], TRIM); }
  // podstavec a orel na vrcholu
  const ex = hx - 0.55; m.box(ex, 0, 0.95, 0.95, a.apex - 0.35, a.apex + 0.2, TRIM); m.box(ex, 0, 0.75, 0.75, a.apex + 0.2, a.apex + 0.62, TRIM); m.box(ex, 0, 0.9, 0.9, a.apex + 0.62, a.apex + 0.74, TRIM);
  eagle(m, at(ex, a.apex + 0.74, 0, Math.PI / 2));
}

/** oválný štít v zavinuté kartuši; prostřední nese korunu */
function cartouche(m: Mason, f: THREE.Matrix4, w: number, colour: string, crown: boolean): void {
  const h = w * 1.35, S: Stone = { color: colour, soot: 0.45 };
  relief(m, f, ellipse(0, 0, w * 0.5, h * 0.52, 20), 0.07, DARK); m.panel(f, ellipse(0, 0, w * 0.34, h * 0.36, 20), 0.11, S);
  m.trim(tr(f, 0, 0, 0.07), ellipse(0, 0, w * 0.34, h * 0.36, 20), [[0, 0], [0, 0.08], [w * 0.08, 0.1], [w * 0.1, 0]], DARK, true);
  m.fine(() => {
    for (const e of [-1, 1]) { volute(m, tr(f, e * w * 0.4, h * 0.42, 0.06), w * 0.17, 0.1, DARK, 1.4, e); volute(m, tr(f, e * w * 0.42, -h * 0.36, 0.06), w * 0.14, 0.09, DARK, 1.3, e); leaf(m, tr(f, e * w * 0.5, -h * 0.12, 0.05).multiply(new THREE.Matrix4().makeRotationZ(-e * 0.35)), w * 0.24, h * 0.42, 0.12, DARK); }
    leaf(m, tr(f, 0, -h * 0.42, 0.06).multiply(new THREE.Matrix4().makeRotationZ(Math.PI)), w * 0.36, h * 0.24, 0.1, DARK);
    if (!crown) { leaf(m, tr(f, 0, h * 0.42, 0.08), w * 0.4, h * 0.24, 0.12, DARK); return; }
    shield(m, tr(f, 0, 0, 0.12), w * 0.36, '#8b8069', '#5f584b', 3);
    const y = h * 0.56; block(m, f, -w * 0.3, w * 0.3, y, y + 0.13, 0, 0.26, DARK);
    for (let i = -2; i <= 2; i++) { const p = V(i * w * 0.14, y + 0.13, 0.16).applyMatrix4(f), q = V(i * w * 0.1, y + 0.42 - Math.abs(i) * 0.05, 0.16).applyMatrix4(f); m.rod(p, q, 0.06, DARK, 6, 0.04); m.ball(q.x, q.y, q.z, 0.06, DARK, 8); }
    const t = V(0, y + 0.56, 0.14).applyMatrix4(f); m.ball(t.x, t.y, t.z, 0.1, DARK, 10);
  });
}

/** protáhlý elipsoid v místním rámci zvířete */
const blob = (m: Mason, f: THREE.Matrix4, x: number, y: number, z: number, rx: number, ry: number, rz: number, s = DARK, seg = 14, tilt = 0): void => m.mesh(new THREE.SphereGeometry(1, seg, seg >> 1), tr(f, x, y, z).multiply(new THREE.Matrix4().makeRotationX(tilt)).multiply(new THREE.Matrix4().makeScale(rx, ry, rz)), s, true, (_, p) => [Math.atan2(p.x, p.z) * rx, p.y * ry]);

/** ležící lev, čelem k +z */
function lion(m: Mason, f: THREE.Matrix4): void {
  const P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(f);
  blob(m, f, 0, 0.33, -0.35, 0.27, 0.27, 0.62); blob(m, f, 0, 0.44, 0.2, 0.29, 0.36, 0.34); blob(m, f, 0, 0.82, 0.33, 0.33, 0.36, 0.28); blob(m, f, 0, 0.9, 0.5, 0.2, 0.22, 0.22);
  m.fine(() => {
    blob(m, f, 0, 0.81, 0.69, 0.12, 0.1, 0.12, DARK, 10);
    for (const e of [-1, 1]) {
      blob(m, f, e * 0.25, 0.24, -0.62, 0.15, 0.24, 0.32, DARK, 10); m.rod(P(e * 0.17, 0.28, 0.35), P(e * 0.17, 0.08, 0.85), 0.1, DARK, 8, 0.08); blob(m, f, e * 0.17, 0.07, 0.9, 0.1, 0.07, 0.14, DARK, 8); m.rod(P(e * 0.27, 0.07, -0.55), P(e * 0.29, 0.07, -0.18), 0.08, DARK, 7);
      blob(m, f, e * 0.17, 1.1, 0.4, 0.07, 0.08, 0.05, DARK, 8);
    }
    // prameny hřívy
    for (let i = 0; i < 11; i++) { const t = -0.4 + i / 10 * (Math.PI + 0.8), g = tr(f, Math.cos(t) * 0.24, 0.84 + Math.sin(t) * 0.26, 0.42).multiply(new THREE.Matrix4().makeRotationZ(t - Math.PI / 2)); leaf(m, g, 0.17, 0.26, 0.09, DARK); }
    for (let i = 0; i < 6; i++) m.rod(P(0.1 + 0.22 * Math.sin(i * 0.5), 0.1, -0.9 + i * 0.11), P(0.1 + 0.22 * Math.sin((i + 1) * 0.5), 0.1, -0.79 + i * 0.11), 0.045, DARK, 6);
  });
}

/** orel s pozdviženými křídly, čelem k +z */
function eagle(m: Mason, f: THREE.Matrix4): void {
  const P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(f);
  blob(m, f, 0, 0.42, 0, 0.27, 0.43, 0.27); m.rod(P(0, 0.72, 0.06), P(0, 1.22, 0.12), 0.14, DARK, 9, 0.085); blob(m, f, 0, 1.3, 0.16, 0.11, 0.12, 0.15, DARK, 10); m.rod(P(0, 1.3, 0.26), P(0, 1.2, 0.42), 0.05, DARK, 6, 0.012);
  for (const e of [-1, 1]) { blob(m, f, e * 0.37, 0.52, -0.05, 0.17, 0.44, 0.13); m.fine(() => { for (let i = 0; i < 6; i++) leaf(m, tr(f, e * (0.27 + i * 0.055), 0.72 - i * 0.03, 0.09 - i * 0.02).multiply(new THREE.Matrix4().makeRotationZ(Math.PI + e * (0.08 + i * 0.04))), 0.14, 0.7 - i * 0.03, 0.05, DARK); m.rod(P(e * 0.1, 0.12, 0.12), P(e * 0.13, 0, 0.2), 0.05, DARK, 6); }); }
}

/** maskaron na hlavním klenáku */
function mask(m: Mason, f: THREE.Matrix4): void {
  relief(m, tr(f, 0, 0, -0.3), [[-0.42, -0.75], [0.42, -0.75], [0.56, 0.62], [-0.56, 0.62]], 0.34, TRIM);
  blob(m, f, 0, 0.02, 0.04, 0.4, 0.52, 0.24); m.panel(f, ellipse(0, -0.24, 0.23, 0.13, 14), 0.255, HOLE);
  m.fine(() => {
    blob(m, f, 0, 0, 0.28, 0.08, 0.14, 0.1, DARK, 10);
    for (const e of [-1, 1]) { blob(m, f, e * 0.16, 0.15, 0.23, 0.07, 0.05, 0.05, DARK, 8); blob(m, f, e * 0.17, 0.25, 0.23, 0.14, 0.05, 0.07, DARK, 8); blob(m, f, e * 0.22, -0.06, 0.2, 0.11, 0.1, 0.09, DARK, 8); volute(m, tr(f, e * 0.38, 0.42, 0.05), 0.2, 0.12, DARK, 1.5, e); leaf(m, tr(f, e * 0.42, -0.1, 0.04).multiply(new THREE.Matrix4().makeRotationZ(-e * 1.1)), 0.22, 0.32, 0.1, DARK); leaf(m, tr(f, e * 0.13, -0.38, 0.14).multiply(new THREE.Matrix4().makeRotationZ(Math.PI + e * 0.2)), 0.2, 0.36, 0.1, DARK); }
    leaf(m, tr(f, 0, -0.42, 0.16).multiply(new THREE.Matrix4().makeRotationZ(Math.PI)), 0.2, 0.42, 0.1, DARK);
    for (let i = -3; i <= 3; i++) m.panel(tr(f, i * 0.055, -0.16, 0.262), [[-0.02, 0], [0, -0.05], [0.02, 0]].reverse() as P2[], 0, TRIM);
  });
}

export function taborGate(m: Mason): void {
  const u = -3, { x0, x1, hz, arch, bastion: b } = TAB, xm = (x0 + x1) / 2, L = x1 - x0, F = at(x1, 0, 0, Math.PI / 2), B = at(x0, 0, 0, -Math.PI / 2), hole = opening(arch, u, 18), s = TAB.stone;
  // kamenný líc průjezdu s klenáky, po stranách omítka
  for (const [f, front] of [[F, true], [B, false]] as const) {
    m.wall(f, slab(s * 2, u, TAB.floor), [hole], ASHLAR); voussoirs(m, f, arch, 13, 0.55, 0.05, ASHLAR, 1);
    for (const e of [-1, 1]) m.wall(f, [[e * s, u], [e * hz, u], [e * hz, TAB.floor], [e * s, TAB.floor]], [], PLASTER);
    upper(m, f, front);
  }
  m.reveal(F, hole, 0, -L, { ...ASHLAR, kind: KIND.rubble, color: '#8b7b66' });
  for (const e of [-1, 1]) {
    const f = at(xm, 0, e * hz, e > 0 ? 0 : Math.PI); m.wall(f, slab(L, u, TAB.eave), [], PLASTER);
    // parapet přetažený na boky
    m.box(x1 - 1.6, e * (hz - 0.25), 2.1, 0.5, TAB.eave, TAB.gap + 0.4, PLASTER); m.quad(...([V(x1 - 2.75, TAB.gap + 0.42, e * hz + e * 0.08), V(x1 - 0.7, TAB.gap + 0.42, e * hz + e * 0.08), V(x1 - 0.7, TAB.gap + 0.75, e * (hz - 0.6)), V(x1 - 2.75, TAB.gap + 0.75, e * (hz - 0.6))][e > 0 ? 'slice' : 'reverse']() as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]), CAP);
  }
  m.course(rect(xm, 0, L, hz * 2), [[0, 0], [0.12, 0.04], [0.18, 0.12], [0.18, 0.2], [0, 0.28]], TAB.floor - 0.12, DARK);
  // valbová střecha
  const o = 0.28, E = TAB.eave, R = V(TAB.hip, TAB.ridge, 0), Q = V(TAB.ridgeEnd, TAB.ridge, 0), xb = x0 - o, xf = x1 - 0.7, z = hz + o;
  m.quad(V(xb, E, z), V(xf, E, z), Q, R, TILE); m.quad(V(xf, E, -z), V(xb, E, -z), R, Q, TILE); m.tri(V(xb, E, -z), V(xb, E, z), R, TILE); m.tri(V(xf, E, z), V(xf, E, -z), Q, TILE);
  m.box((xb + xf) / 2, 0, xf - xb, z * 2, E - 0.14, E, PLASTER);
  m.fine(() => { m.rod(R, Q, 0.12, TILE, 7); for (const e of [-1, 1]) { m.rod(V(xb, E + 0.03, e * z), R, 0.11, TILE, 6); m.rod(V(xf, E + 0.03, e * z), Q, 0.11, TILE, 6); } });
  m.box(-1.6, 1.5, 0.62, 0.62, E + 1.2, TAB.ridge + 0.75, PLASTER); m.box(-1.6, 1.5, 0.78, 0.78, TAB.ridge + 0.75, TAB.ridge + 0.88, CAP);
  battlement(m, F);
  bastions(m, b); ramparts(m, TAB_RAMPARTS, TAB_WALKS);
}

/** patro: v průčelí polosloupy, střílny a slepý oblouk, uvnitř jen dvě okna */
function upper(m: Mason, f: THREE.Matrix4, front: boolean): void {
  const y0 = TAB.floor, holes: P2[][] = [], cut = (x: number, y: number, p: P2[], depth: number, back: Stone, splay = 0) => { const g = tr(f, x, y); m.reveal(g, p, 0, -depth, PLASTER, splay); m.panel(g, splay ? p.map(([a, b]) => [a * (1 - splay * 1.9), b * (1 - splay * 0.9) + splay * 0.4] as P2) : p, -depth + 0.002, back); holes.push(shift(p, x, y)); };
  for (const e of [-1, 1]) {
    if (front) {
      cut(e * TAB.small.z, TAB.small.y, roundArch(TAB.small.w, TAB.small.h - TAB.small.w / 2, 8), 0.35, HOLE);
      cut(e * TAB.loop.z, TAB.loop.y, roundArch(TAB.loop.w, TAB.loop.h - 0.28, 8, 0.53), 0.5, { ...PLASTER, color: '#a9a293' }, 0.1);
      const g = tr(f, e * TAB.loop.z, TAB.loop.y, -0.47); m.panel(g, slab(0.34, 0.2, 0.78), 0.012, HOLE);
    } else cut(e * 2.4, TAB.small.y, roundArch(0.8, 0.95, 8, 0.4), 0.3, HOLE);
  }
  if (front) cut(0, TAB.blind.y + 0.2, roundArch(TAB.blind.w, TAB.blind.h - 0.75, 12, 0.6), 0.16, PLASTER);
  m.wall(f, slab(TAB.hz * 2, y0, TAB.eave), holes, PLASTER);
  if (!front) { block(m, f, -TAB.hz, TAB.hz, TAB.eave - 0.4, TAB.eave - 0.14, 0, 0.18, PLASTER); return; }
  for (const x of TAB.columns) {
    const p = V(x, 0, 0.06).applyMatrix4(f), b = y0 + 0.16;
    m.loft(p.x, p.z, [[0.34, b], [0.34, b + 0.12], [0.3, b + 0.16], [0.31, b + 0.24], [0.25, b + 0.28], [0.25, b + 0.6], [0.22, TAB.order - 0.42], [0.27, TAB.order - 0.4], [0.27, TAB.order - 0.34], [0.22, TAB.order - 0.32], [0.22, TAB.order - 0.24], [0.32, TAB.order - 0.12]], 16, PLASTER, 0, true); m.box(p.x, p.z, 0.68, 0.68, TAB.order - 0.12, TAB.order, PLASTER);
  }
  block(m, f, -TAB.hz - 0.05, TAB.hz + 0.05, TAB.order, TAB.order + 0.16, 0, 0.34, PLASTER);
  m.course([[TAB.x1 - 0.02, -TAB.hz], [TAB.x1 + 0.3, -TAB.hz - 0.04], [TAB.x1 + 0.3, TAB.hz + 0.04], [TAB.x1 - 0.02, TAB.hz]], small(0.42), TAB.order + 0.12, PLASTER, false);
}

/** cimbuří s prolomenými střílnami a pultovými stříškami z prejzů */
function battlement(m: Mason, f: THREE.Matrix4): void {
  const t = 0.75, g = tr(f, 0, 0, 0), y0 = TAB.eave, y1 = TAB.merlon, w = TAB.gapW / 2, xs = [-TAB.hz, ...TAB.gaps, TAB.hz];
  block(m, g, -TAB.hz, TAB.hz, y0, TAB.gap, -t, 0, PLASTER); m.wall(tr(g, 0, 0, -t).multiply(at(0, 0, 0, Math.PI)), slab(TAB.hz * 2, y0, TAB.gap), [], PLASTER);
  for (let i = 0; i + 1 < xs.length; i++) {
    const a = xs[i] + (i ? w : 0), b = xs[i + 1] - (i + 2 < xs.length ? w : 0), top = y1 - 0.38, P = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(g);
    block(m, g, a, b, TAB.gap, top, -t, 0, PLASTER); m.wall(tr(g, (a + b) / 2, 0, -t).multiply(at(0, 0, 0, Math.PI)), slab(b - a, TAB.gap, y1 - 0.02), [], PLASTER);
    m.quad(P(a - 0.04, top - 0.04, 0.12), P(b + 0.04, top - 0.04, 0.12), P(b + 0.04, y1, -t - 0.08), P(a - 0.04, y1, -t - 0.08), CAP); m.quad(P(a - 0.04, top - 0.12, 0.1), P(b + 0.04, top - 0.12, 0.1), P(b + 0.04, top - 0.04, 0.12), P(a - 0.04, top - 0.04, 0.12), CAP);
    for (const [x, e] of [[a, -1], [b, 1]] as const) { const q = [P(x, top, 0), P(x, top, -t), P(x, y1 - 0.02, -t)]; if (e > 0) m.tri(q[0], q[1], q[2], PLASTER); else m.tri(q[1], q[0], q[2], PLASTER); }
    m.fine(() => { const n = Math.max(2, Math.round((b - a) / 0.2)); for (let j = 0; j < n; j++) { const x = a + (j + 0.5) * (b - a) / n; m.rod(P(x, top, 0.13), P(x, y1 + 0.03, -t - 0.08), 0.055, CAP, 5); } });
  }
}

/** cihlová bašta s tunelem pro pěší */
function bastions(m: Mason, b: typeof TAB.bastion): void {
  const u = -4, { door: d } = b, zm = (b.z0 + b.z1) / 2, w = b.z1 - b.z0, F = at(b.x1, 0, zm, Math.PI / 2), B = at(b.x0, 0, zm, -Math.PI / 2), wall = slab(w, u, b.top), dx = -(d.z - zm);
  // nahoře zúžený vstup s překladem
  const hole = (e: number): P2[] => [[e * dx - d.w / 2, u], [e * dx + d.w / 2, u], [e * dx + d.w / 2 - 0.16, d.h], [e * dx - d.w / 2 + 0.16, d.h]];
  m.wall(F, wall, [hole(1)], BRICK); m.wall(B, wall, [hole(-1)], BRICK); m.reveal(F, hole(1), 0, b.x0 - b.x1, BRICK); block(m, F, dx - d.w / 2 - 0.3, dx + d.w / 2 + 0.3, d.h, d.h + 0.42, 0, 0.07, TRIM);
  for (const [z, yaw] of [[b.z0, Math.PI], [b.z1, 0]] as const) m.wall(at((b.x0 + b.x1) / 2, 0, z, yaw), slab(b.x1 - b.x0, u, b.top), [], BRICK);
  // kamenná nároží
  m.fine(() => { for (const [x, z, sz, top] of [[b.x1, b.z0, 1, b.top], [9.6, -2.5, -1, 5.3]] as const) for (let y = -0.6, i = 0; y < top - 0.9; y += 0.42, i++) { const L = i % 2 ? 0.75 : 0.42, W = i % 2 ? 0.42 : 0.75; m.box(x - L / 2 + 0.03, z + sz * (W / 2 - 0.03), L, W, y, y + 0.39, ASHLAR); } });
}
