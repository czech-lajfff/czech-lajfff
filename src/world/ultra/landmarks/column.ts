// Mariánský sloup podrobně (rozměry a zdroje v world/marianColumn.ts): stupně, kuželková balustráda s koulemi, sokly
// s anděly v boji, podstavec s nápisem a mříží, dřík s korintskou hlavicí, Panna Marie se svatozáří z dvanácti hvězd.
import * as THREE from 'three';
import { ANGELS, COLUMN as C } from '../../marianColumn';
import { KIND, at, square, type Mason, type P2, type Profile, type Stone } from './mason';
import { ATTIC_BASE, BALUSTER, corinthian, lettering, star, turned } from './ornament';
import { place, type Statues } from './statues';

const STONE: Stone = { color: '#d8c9a6', rough: 0.86, soot: 0.12 }, BLOCK: Stone = { ...STONE, color: '#d2c29c' }, STEP: Stone = { color: '#a89d8a', kind: KIND.ashlar, soot: 0.2, rough: 0.82 };
const CAP: Stone = { color: '#c8b993', soot: 0.24 }, PINK: Stone = { color: '#d9b5a3', soot: 0.06, rough: 0.62 }, FIGURE: Stone = { color: '#e6dcc6', soot: 0.02 }, MARY: Stone = { color: '#b9a98a', soot: 0.22 };
const WING: Stone = { color: '#7a5848', kind: KIND.paint, metal: 0.55, rough: 0.5 }, GOLD: Stone = { color: '#d8b04a', kind: KIND.gold, metal: 1, rough: 0.3 }, INK: Stone = { color: '#7d3a26', kind: KIND.paint };
/** římsa podstavce: krček, vajíčkovec, deska */
const CORNICE: Profile = [[0, 0], [0.03, 0], [0.03, 0.03], [0.07, 0.05], [0.09, 0.09], [0.16, 0.1], [0.16, 0.17], [0.2, 0.2], [0.21, 0.23], [0.05, 0.26], [-0.1, 0.27]];
const FOOT: Profile = [[0.14, 0], [0.14, 0.12], [0.12, 0.14], [0.08, 0.16], [0.06, 0.2], [0, 0.23]];

export function column(m: Mason, statues: Statues): void {
  const base = C.steps * C.rise;
  for (let i = 0; i < C.steps; i++) {
    const w = C.side - i * C.tread * 2, y0 = i * C.rise, y1 = y0 + C.rise;
    m.prism(square(0, 0, w), i ? y0 : -m.under, y1 - 0.03, STEP, false);
    // oblá hrana stupně
    m.course(square(0, 0, w), [[0, 0], [0.012, 0.012], [0, 0.03], [-C.tread - 0.05, 0.03]], y1 - 0.03, STEP);
  }
  m.prism(square(0, 0, C.side - 2 * C.tread * C.steps + 0.7), base - 0.02, base, STEP);
  // balustráda: sokl, madlo, kuželky, sloupky s koulemi (nároží a dva v každé straně)
  const R = C.rail, foot: Profile = [[0.17, 0], [0.17, 0.1], [0.13, 0.13], [0.11, 0.15], [-0.11, 0.15], [-0.13, 0.13], [-0.17, 0.1], [-0.17, 0]];
  const hand: Profile = [[-0.08, 0], [0.08, 0], [0.1, 0.03], [0.16, 0.05], [0.17, 0.12], [0.13, 0.15], [-0.13, 0.15], [-0.17, 0.12], [-0.16, 0.05], [-0.1, 0.03], [-0.08, 0]];
  m.course(square(0, 0, R * 2), foot, base, STONE);
  m.course(square(0, 0, R * 2), hand, C.railTop - 0.15, CAP);
  const bh = C.railTop - 0.15 - base - 0.15;
  for (let s = 0; s < 4; s++) {
    const a = s * Math.PI / 2, P = (u: number): P2 => [Math.cos(a) * u + Math.sin(a) * R, -Math.sin(a) * u + Math.cos(a) * R];
    for (const u of [-R, -0.62, 0.62]) {
      const [x, z] = P(u);
      m.box(x, z, 0.4, 0.4, base, C.railTop + 0.02, BLOCK, a);
      m.course(square(x, z, 0.4, a), [[0, 0], [0.05, 0.03], [0.05, 0.08], [-0.2, 0.1]], C.railTop + 0.01, CAP);
      m.course(square(x, z, 0.4, a), [[0.04, 0], [0.04, 0.12], [0, 0.16]], base, CAP);
      turned(m, x, z, C.railTop + 0.08, [[0.1, 0], [0.1, 0.03], [0.055, 0.06], [0.05, 0.09]], CAP, 14);
      m.ball(x, C.railTop + 0.16 + C.ball, z, C.ball * 1.08, STONE, 20);
      for (let i = 0; i < 4; i++) m.fine(() => m.trim(at(x, base + 0.24, z, a + i * Math.PI / 2).multiply(at(0, 0, 0.2)), [[0.12, 0], [0.12, 0.62], [-0.12, 0.62], [-0.12, 0]], [[0, 0], [0, 0.012], [0.025, 0.012], [0.03, 0]], STONE, true));
    }
    m.fine(() => {
      for (const [from, to, n] of [[-R + 0.2, -0.82, 5], [-0.42, 0.42, 3], [0.82, R - 0.2, 5]]) for (let i = 0; i < n; i++) {
        const [x, z] = P(from + (to - from) * (i + 0.5) / n);
        turned(m, x, z, base + 0.15, BALUSTER, STONE, 14, bh);
      }
    });
  }
  // jádro a čtyři nárožní sokly s rámovanými poli
  const core = 2.5, corniced = (plan: P2[], y0: number, y1: number, s: Stone) => {
    m.prism(plan, y0, y1 - 0.24, s, false); m.course(plan, FOOT, y0, CAP); m.course(plan, CORNICE, y1 - 0.26, CAP); m.prism(plan, y1 - 0.02, y1, CAP);
  };
  corniced(square(0, 0, core), base, C.angelTop - 0.04, BLOCK);
  const frame = (x: number, z: number, yaw: number, w: number, y0: number, y1: number, half: number) => m.fine(() => {
    m.trim(at(x, 0, z, yaw).multiply(at(0, y0, half)), [[w / 2, 0], [w / 2, y1 - y0], [-w / 2, y1 - y0], [-w / 2, 0]], [[0, 0], [0.01, 0.025], [0.04, 0.03], [0.06, 0.012], [0.065, 0]], STONE, true);
  });
  for (const a of ANGELS) {
    const x = a.x * C.angel, z = a.z * C.angel;
    corniced(square(x, z, C.angelW), base, C.angelTop, BLOCK);
    for (const [i, nx, nz] of [[0, 0, 1], [1, 1, 0], [2, 0, -1], [3, -1, 0]]) if (nx * a.x > 0 || nz * a.z > 0) frame(x, z, i * Math.PI / 2, C.angelW - 0.3, base + 0.42, C.angelTop - 0.5, C.angelW / 2);
    // anděl proti ďáblu: čelem úhlopříčně ven
    const yaw = Math.atan2(a.x, a.z), id = a.arm === 'spear' ? 'andel-kopi' : a.arm === 'cross' ? 'andel-kriz' : 'andel-mec';
    m.box(x, z, 0.86, 0.86, C.angelTop - 0.01, C.angelTop + 0.09, FIGURE);
    const here = at(x, C.angelTop + 0.08, z, yaw), side = id === 'andel-kriz' ? -1 : 1;
    place(m, statues, id, here.clone().multiply(new THREE.Matrix4().makeScale(0.92, 0.92, 0.92)), FIGURE);
    place(m, statues, 'demon', here.clone().multiply(at(0.12 * side, 0, 0.2, side * 0.5)).multiply(new THREE.Matrix4().makeScale(0.82 * side, 0.82, 0.82)), FIGURE);
    metalWings(m, here, 1.25, WING, 0.85);
    // zbraň od zdvižené ruky k protivníkovi
    const p = (q: [number, number, number]) => new THREE.Vector3(...q).applyMatrix4(here), hand = p(statues.get(id)!.marks.hand.map((v) => v * 0.92) as [number, number, number]), lo = p([0.12 * side, 0.62, 0.42]), hi = hand.clone().lerp(lo, -0.3);
    if (a.arm === 'cross') {
      m.rod(lo, hi, 0.018, GOLD); const c = lo.clone().lerp(hi, 0.86), u = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(0.2);
      m.rod(c.clone().sub(u), c.clone().add(u), 0.018, GOLD);
    } else { m.rod(lo, hi, 0.016, WING); m.rod(lo, lo.clone().lerp(hi, -0.14), 0.045, WING, 4, 0.004); }
  }
  // zlatá mříž výklenku na obou čelech, po stranách rámovaná pole
  for (const s of [0, Math.PI]) {
    const g = at(0, base + 0.35, 0, s).multiply(at(0, 0, core / 2));
    m.panel(g, [[-0.42, 0], [0.42, 0], [0.42, 1.55], [-0.42, 1.55]], 0.004, { color: '#17130e', kind: KIND.paint });
    m.trim(g, [[0.42, 0], [0.42, 1.55], [-0.42, 1.55], [-0.42, 0]], [[0, 0], [0, 0.05], [0.07, 0.05], [0.09, 0]], CAP, true);
    m.fine(() => {
      const r = (ax: number, ay: number, bx: number, by: number, t = 0.011) => m.rod(new THREE.Vector3(ax, ay, 0.05).applyMatrix4(g), new THREE.Vector3(bx, by, 0.05).applyMatrix4(g), t, GOLD, 6);
      for (let i = -3; i <= 3; i++) r(i * 0.115, 0.02, i * 0.115, 1.53);
      for (const y of [0.08, 0.45, 1.05, 1.46]) r(-0.41, y, 0.41, y, 0.014);
      for (let i = -3; i < 3; i++) for (const [y, d] of [[0.75, 1], [1.05, 1]]) star(m, g.clone().multiply(at((i + 0.5) * 0.115, y, 0.05)), 0.055 * d, GOLD, 4, 0.5);
    });
  }
  // podstavec s nápisem
  corniced(square(0, 0, C.plinthW + 0.34), C.angelTop - 0.04, C.angelTop + 0.42, BLOCK);
  const P = square(0, 0, C.plinthW), py = C.angelTop + 0.38;
  m.prism(P, py, C.plinthTop - 0.24, STONE, false); m.course(P, FOOT, py, CAP);
  m.course(P, CORNICE.map(([a, b]) => [a * 1.1, b * 1.25] as P2), C.plinthTop - 0.34, CAP); m.prism(square(0, 0, C.plinthW + 0.2), C.plinthTop - 0.04, C.plinthTop, CAP);
  for (let i = 0; i < 4; i++) frame(0, 0, i * Math.PI / 2, C.plinthW - 0.3, py + 0.4, C.plinthTop - 0.55, C.plinthW / 2);
  m.fine(() => ['VIRGINI', 'GENITRICI', 'SINE', 'ORIGINIS LABE', 'CONCEPTAE', 'PROPUGNATAE', 'ET LIBERATAE', 'URBIS', 'ERGO CAESAR', 'PIUS ET JUSTUS', 'HANC STATUAM', 'PONIT'].forEach((t, i) =>
    lettering(m, at(0, C.plinthTop - 0.8 - i * 0.118, 0, Math.PI).multiply(at(0, 0, C.plinthW / 2)), t, 0.066, INK)));
  // sloup
  m.prism(square(0, 0, 1.18), C.plinthTop, C.plinthTop + 0.1, CAP);
  const r0 = C.r0, r1 = C.r1, y0 = C.plinthTop + 0.1;
  turned(m, 0, 0, y0, ATTIC_BASE, CAP, 40, r0);
  const shaft: P2[] = [];
  for (let i = 0; i <= 14; i++) { const t = i / 14; shaft.push([r0 + (r1 - r0) * t + 0.012 * Math.sin(Math.PI * t), y0 + 0.9 * r0 + (C.shaft1 - y0 - 0.9 * r0) * t]); }
  m.loft(0, 0, shaft, 48, PINK, 0, true);
  corinthian(m, 0, 0, C.shaft1 - 0.03, r1, C.capital - C.shaft1 + 0.03, CAP);
  m.prism(square(0, 0, 0.78), C.capital, C.foot - 0.08, CAP, true); m.course(square(0, 0, 0.7), [[0.04, 0], [0.04, 0.06], [-0.35, 0.08]], C.foot - 0.08, CAP);
  const mary = at(0, C.foot, 0, Math.PI);
  place(m, statues, 'marie', mary.clone().multiply(new THREE.Matrix4().makeScale(0.98, 0.98, 0.98)), MARY);
  batWings(m, mary);
  // svatozář: kruh za hlavou a dvanáct hvězd
  const halo = mary.clone().multiply(at(0, 1.6, -0.06));
  for (let i = 0; i < 28; i++) { const a = i / 28 * Math.PI * 2, b = (i + 1) / 28 * Math.PI * 2; if (Math.cos((a + b) / 2) < -0.82) continue; m.rod(new THREE.Vector3(Math.sin(a) * 0.36, Math.cos(a) * 0.36, 0).applyMatrix4(halo), new THREE.Vector3(Math.sin(b) * 0.36, Math.cos(b) * 0.36, 0).applyMatrix4(halo), 0.008, GOLD, 5); }
  for (let i = 0; i < 12; i++) { const a = (i / 11 - 0.5) * Math.PI * 1.62; star(m, halo.clone().multiply(at(Math.sin(a) * 0.36, Math.cos(a) * 0.36, 0.01)), 0.075, GOLD, 5, 0.42); }
}

/** kovová křídla z per na zádech anděla (rámec sochy, čelem k +z) */
export function metalWings(m: Mason, here: THREE.Matrix4, y: number, s: Stone = WING, size = 1): void {
  for (const k of [-1, 1]) {
    const root = new THREE.Vector3(k * 0.08, y, -0.3), knee = new THREE.Vector3(k * 0.34 * size, y + 0.42 * size, -0.5), tip = new THREE.Vector3(k * 0.62 * size, y + 0.98 * size, -0.62);
    m.rod(root.clone().applyMatrix4(here), knee.clone().applyMatrix4(here), 0.035, s, 8, 0.028); m.rod(knee.clone().applyMatrix4(here), tip.clone().applyMatrix4(here), 0.028, s, 8, 0.01);
    for (const [row, len, w, n] of [[0, 0.92, 0.1, 15], [1, 0.55, 0.1, 13], [2, 0.3, 0.09, 11]]) for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, p = t < 0.42 ? root.clone().lerp(knee, t / 0.42) : knee.clone().lerp(tip, (t - 0.42) / 0.58);
      const d = new THREE.Vector3(k * (0.1 + 0.75 * t * t), -1 + 0.95 * t * t, -0.12).normalize(), l = len * size * (0.55 + 0.5 * Math.sin(Math.PI * (0.2 + 0.6 * t)));
      const u = new THREE.Vector3(0, 0, 1).cross(d).normalize().multiplyScalar(w * size / 2), lift = 0.018 * (row as number) + 0.004 * (i % 2);
      p.z += lift;
      const q = (a: number, b: number, c: number) => p.clone().addScaledVector(d, l * a).addScaledVector(u, b).add(new THREE.Vector3(0, 0, c)).applyMatrix4(here);
      // pero s prohnutým brkem: dvě poloviny, líc i rub
      for (const [a, b, wa, wb] of [[0, 0.5, 0.7, 1], [0.5, 0.86, 1, 0.8], [0.86, 1, 0.8, 0.05]]) for (const e of [-1, 1]) {
        const v = [q(a, 0, 0.012), q(b, 0, 0.012), q(b, e * wb, 0), q(a, e * wa, 0)];
        if (e > 0) { m.quad(v[0], v[3], v[2], v[1], s); m.quad(v[0], v[1], v[2], v[3], s); } else { m.quad(v[0], v[1], v[2], v[3], s); m.quad(v[0], v[3], v[2], v[1], s); }
      }
    }
  }
}

/** kovová blanitá křídla draka u nohou Panny Marie */
function batWings(m: Mason, here: THREE.Matrix4): void {
  for (const k of [-1, 1]) {
    const root = new THREE.Vector3(k * 0.24, 0.14, -0.02), tips = [[0.98, 0.42, 0.1], [0.86, 0.14, 0.18], [0.66, 0.03, 0.2], [0.42, 0.02, 0.18]].map(([x, y, z]) => new THREE.Vector3(k * x, y, z));
    const w = (p: THREE.Vector3) => p.clone().applyMatrix4(here), knee = new THREE.Vector3(k * 0.62, 0.44, -0.02);
    m.rod(w(root), w(knee), 0.022, WING, 6, 0.016); for (const t of tips) m.rod(w(knee), w(t), 0.014, WING, 5, 0.004);
    m.rod(w(root), w(tips[3]), 0.014, WING, 5, 0.006);
    for (let i = 0; i < 3; i++) {
      const mid = tips[i].clone().lerp(tips[i + 1], 0.5).lerp(knee, 0.22);
      for (const [a, b] of [[tips[i], mid], [mid, tips[i + 1]]]) { m.tri(w(knee), w(a), w(b), WING); m.tri(w(knee), w(b), w(a), WING); }
    }
    m.tri(w(knee), w(tips[3]), w(root), WING); m.tri(w(knee), w(root), w(tips[3]), WING);
  }
}
