// Černá věž, předhradba s ochozem a východní brána Hradu v Ultra (#1411, docs/ultra-hrad.md): lomové zdivo s nárožními kvádry,
// tašky s hřebenáči, dřevěný ochoz a bosovaná brána s klenáky. Plášť stojí 0,34 m před hmotami z castle/blackTowerPlan.ts.
//
// Rámec úseku jako v castle.ts: x = u − střed, z = v − střed, y = výška nad hladinou. Bez vlajek, znaků a pruhů strážních budek.
import * as THREE from 'three';
import { EAST, EAST_RING, FORE, FORE_EAVE, FORE_WALL, SPIRE_RINGS, TOWER, TOWER_RING, TOWER_WINDOWS, forewall } from '../../castle/blackTowerPlan';
import { eastGatePortals } from '../../castle/castleMesh';
import { CASTLE_ULTRA, type P2 as Plan, type P3 as Point } from '../../castle/castlePlan';
import { archway, band, box2, face, field, hatch, paint, proud, raise, runs, sash, stucco, tr, V, type Run } from './castle';
import { KIND, LAYER, at, type Mason, type P2, type Stone } from './mason';

const D = 0.34, [CU, CV] = CASTLE_ULTRA.hradCernaVez.c;
const OPUKA: Stone = { color: '#a89f88', kind: KIND.rubble, rough: 0.92, soot: 0.32 }, QUOIN: Stone = { color: '#b3a88e', kind: KIND.plain, rough: 0.9, soot: 0.3 };
const RUSTIC: Stone = { color: '#8f8472', kind: KIND.plain, rough: 0.9, soot: 0.4 }, BLOCK: Stone = { ...RUSTIC, color: '#978b77' }, BED: Stone = { ...RUSTIC, color: '#6f6657' };
const LIME = stucco('#dbd3c1', KIND.plain, 0.12), CREAM = stucco('#dcd3ba', KIND.plain, 0.2);
const TILE: Stone = { color: '#a44a30', layer: LAYER.tile, rough: 0.85 }, COPPER: Stone = { color: '#6f9b8a', layer: LAYER.copper, rough: 0.55 };
const TIMBER: Stone = { color: '#4b3a2b', layer: LAYER.wood, rough: 0.85 }, DARK = paint('#1b1a19', 0.8), FRAME = paint('#6a4a2e');

const local = (p: readonly Plan[]): P2[] => p.map(([u, v]): P2 => [u - CU, v - CV]);
/** úseky uzavřeného obrysu s pokosy ve všech nárožích */
const loop = (p: readonly Plan[]): Run[] => { const q = local(p); return runs([q[q.length - 1], ...q, q[0], q[1]]).slice(1, -1); };
/** střešní rovina nad hmotou: tašky po obrysu, zvednuté o pár centimetrů, a okapová hrana */
function tiles(m: Mason, p: readonly Point[], lift = 0.07): void {
  for (const t of THREE.ShapeUtils.triangulateShape(p.map(([u, v]) => new THREE.Vector2(u, v)), [])) {
    const [a, b, c] = t.map((i) => V(p[i][0] - CU, p[i][2] + lift, p[i][1] - CV)), up = b.clone().sub(a).cross(c.clone().sub(a)).y > 0;
    if (up) m.tri(a, b, c, TILE); else m.tri(a, c, b, TILE);
  }
}
/** nárožní kvádry, střídavě dlouhé a krátké, na obou koncích líce */
function quoins(m: Mason, r: Run, y0: number, y1: number, h: number, s: Stone, long = 0.85, short = 0.5, out = 0.02): void {
  const n = Math.round((y1 - y0) / h), k = (y1 - y0) / n;
  for (const end of [0, 1]) for (let i = 0; i < n; i++) {
    const w = (i + end) % 2 ? long : short, a = end ? r.x1 - w : r.x0, b = end ? r.x1 + out : r.x0 + w;
    raise(m, r.f, end ? a : a - out, b, y0 + i * k + 0.012, y0 + (i + 1) * k - 0.012, D - 0.02, D + out, s);
  }
}

/** Věž: zdivo s okénky, jehlan s vikýřky a makovicí. */
function tower(m: Mason): void {
  const { eave: E, apex } = TOWER, list = loop(TOWER_RING), [low, bend] = SPIRE_RINGS, lift = 0.07;
  list.forEach((r, k) => {
    const holes = TOWER_WINDOWS[k].map(([s, y, hw, hh]) => box2(r.len / 2 + s - hw, r.len / 2 + s + hw, y - hh, y + hh));
    m.wall(r.f, box2(r.x0, r.x1, 52.5, E), holes, OPUKA, D);
    for (const h of holes) {
      m.reveal(r.f, h, D, 0.07, QUOIN); m.panel(r.f, h, 0.07, DARK);
      const [[x0, y0], , [x1, y1]] = h;
      if (y1 - y0 < 1.2) continue;
      // kamenné ostění s překladem a parapetem, v otvoru dřevěný rám
      for (const [a, b, c, d] of [[x0 - 0.18, x0, y0, y1], [x1, x1 + 0.18, y0, y1], [x0 - 0.26, x1 + 0.26, y1, y1 + 0.24], [x0 - 0.22, x1 + 0.22, y0 - 0.16, y0]]) raise(m, r.f, a, b, c, d, D - 0.02, D + 0.03, QUOIN);
      m.fine(() => { for (const [a, b, c, d] of [[x0, x0 + 0.07, y0, y1], [x1 - 0.07, x1, y0, y1], [x0, x1, y1 - 0.08, y1], [x0, x1, (y0 + y1) / 2 - 0.03, (y0 + y1) / 2 + 0.03]]) raise(m, r.f, a, b, c, d, 0.08, 0.14, TIMBER); });
    }
    m.fine(() => quoins(m, r, k === 2 ? 71 : 56.5, E - 0.4, 0.42, QUOIN));
  });
  // korunní římsa, okapová hrana tašek
  const plan = local(TOWER_RING).reverse();
  m.course(plan, [[D, -0.42], [D + 0.06, -0.38], [D + 0.08, -0.26], [D + 0.14, -0.21]], E, QUOIN); m.course(plan, [[0.5, -0.24], [0.62, -0.2], [0.63, -0.04], [0.45, 0.02]], E, TILE);
  const P = ([u, v]: Plan, y: number) => V(u - CU, y + lift, v - CV), top = V((low.p[0][0] + low.p[2][0]) / 2 - CU, apex + lift, (low.p[0][1] + low.p[2][1]) / 2 - CV);
  top.x = 361.05 - CU; top.z = -3.2 - CV;
  low.p.forEach((_, i) => {
    const j = (i + 1) % 4, a = P(low.p[i], low.y), b = P(low.p[j], low.y), c = P(bend.p[j], bend.y), d = P(bend.p[i], bend.y);
    m.quad(a, b, c, d, TILE); m.tri(d, c, top, TILE);
    m.rod(a, d, 0.11, TILE, 6); m.rod(d, top, 0.11, TILE, 6, 0.08);
    // vikýřek uprostřed roviny
    const dx = low.p[j][0] - low.p[i][0], dz = low.p[j][1] - low.p[i][1], l = Math.hypot(dx, dz), mid = d.clone().add(c).multiplyScalar(0.5), t = (87.45 - bend.y) / (apex - bend.y), h = mid.lerp(top, t);
    const run = Math.hypot((d.x + c.x) / 2 - top.x, (d.z + c.z) / 2 - top.z);
    hatch(m, h.x + dz * -0.06 / l, h.z + dx * 0.06 / l, 87.52, Math.atan2(-dz, dx), (apex - bend.y) / run, 1.05, TILE);
  });
  // makovice s korouhvičkou
  m.loft(top.x, top.z, [[0.3, apex - 0.45], [0.2, apex + 0.1], [0.09, apex + 0.55]], 10, COPPER, 0, true); m.ball(top.x, apex + 0.92, top.z, 0.37, COPPER, 16);
  m.rod(V(top.x, apex + 1.2, top.z), V(top.x, TOWER.top + 0.1, top.z), 0.045, COPPER, 6);
  m.fine(() => m.plate(at(top.x, TOWER.top - 0.75, top.z, 0.7), [[0.04, 0], [0.7, 0.05], [0.52, 0.24], [0.7, 0.44], [0.04, 0.5]], [], -0.015, 0.015, COPPER, true));
}

/** Předhradba: omítnuté křídlo, převislá střecha a dřevěný ochoz po západní straně věže. */
function foreWing(m: Mason): void {
  const { eave: E, deck } = FORE, list = runs(local(FORE_WALL)), [east, north, west] = list, B = 54.5;
  FORE.windows.forEach((x, i, all) => {
    const a = i ? (all[i - 1] + x) / 2 : east.x0, b = i < all.length - 1 ? (x + all[i + 1]) / 2 : east.x1;
    field(m, east.f, a, b, 64, E, sash(m, east.f, x, 66.4, 0.42, 0.7, LIME, { frame: FRAME, trim: QUOIN, bars: 2 }), LIME);
  });
  face(m, east.f, east.x0, east.x1, B, 64, D, LIME); face(m, north.f, north.x0, north.x1, B, E, D, LIME);
  const door = box2(3.45, 4.55, deck, deck + 2.1), hole = sash(m, west.f, 9.5, 66, 0.4, 0.6, LIME, { frame: FRAME, trim: QUOIN, bars: 1 });
  m.wall(west.f, box2(west.x0, west.x1, B, E), [door, hole], LIME, D); m.reveal(west.f, door, D, 0.12, QUOIN); m.panel(west.f, door, 0.12, TIMBER);
  m.fine(() => { for (let i = 1; i < 6; i++) face(m, west.f, 3.45 + i * 0.183 - 0.012, 3.45 + i * 0.183 + 0.012, deck, deck + 2.1, 0.135, DARK); });
  for (const s of forewall().slopes) tiles(m, s.eave);
  band(m, local(FORE_WALL).slice(0, 3), proud([[0, -0.36], [0.05, -0.32], [0.08, -0.16], [0.2, -0.1]]), E, LIME);
  // hřebenáče a nároží
  const R = (u: number, v: number, y: number) => V(u - CU, y + 0.1, v - CV), n = R(362.5, -17.2, FORE.ridge), [a, b] = FORE_WALL, [nw, sw] = FORE_EAVE;
  for (const [p, q] of [[n, R(361.2, -9, FORE.ridge)], [n, R(b[0], b[1], E)], [n, R(nw[0], nw[1], E)]] as const) m.rod(p, q, 0.11, TILE, 6);
  m.fine(() => {
    // okapy na východě a nad ochozem
    for (const [p, q] of [[a, b], [nw, sw]]) m.rod(R(p[0], p[1], E - 0.08).setX(p[0] - CU + (p === a ? 0.1 : -0.08)), R(q[0], q[1], E - 0.08).setX(q[0] - CU + (p === a ? 0.1 : -0.08)), 0.07, COPPER, 6);
    for (const [s, v] of [[0.35, -11.2], [0.35, -17.2]]) { const u = a[0] + (n.x + CU - a[0]) * s; hatch(m, u - CU, v - CV, E + (FORE.ridge - E) * s + 0.1, Math.PI / 2, (FORE.ridge - E) / (a[0] - 362), 1, TILE); }
  });
  // ochoz: trámy, sloupky s pásky, zábradlí s tyčkami a prkenná podlaha
  const [g] = runs(local(FORE_EAVE), 0), post = (x: number) => raise(m, g.f, x - 0.1, x + 0.1, deck, E - 0.2, -0.2, 0, TIMBER);
  raise(m, g.f, 0, g.len, deck - 0.28, deck + 0.02, -0.22, 0.03, TIMBER); raise(m, g.f, 0, g.len, E - 0.42, E - 0.2, -0.22, 0.02, TIMBER);
  raise(m, g.f, 0, g.len, deck + 0.94, deck + 1.05, -0.17, -0.03, TIMBER); raise(m, g.f, 0, g.len, deck + 0.14, deck + 0.22, -0.14, -0.06, TIMBER);
  const count = 7, step = g.len / count;
  for (let i = 0; i <= count; i++) post(Math.min(g.len - 0.1, Math.max(0.1, i * step)));
  m.fine(() => {
    const p = (x: number, y: number) => V(x, y, -0.1).applyMatrix4(g.f), bars = Math.round(g.len / 0.16);
    for (let i = 1; i < bars; i++) m.rod(p(i * g.len / bars, deck + 0.2), p(i * g.len / bars, deck + 0.96), 0.018, TIMBER, 4);
    for (let i = 0; i <= count; i++) for (const e of [-1, 1]) { const x = i * step; if (x + e * 0.7 > 0 && x + e * 0.7 < g.len) m.rod(p(x, E - 1.05), p(x + e * 0.62, E - 0.38), 0.05, TIMBER, 4); }
  });
  m.box(353.6 - CU, -1.7 - CV, 1.78, 1.78, deck - 0.28, E - 0.2, LIME, -0.2);
}

/** Bosované kvádry líce brány mimo otvory: vazba po řadách, u oblouku ustoupí klenákům. */
function rustication(m: Mason, r: Run, y0: number, y1: number, free: (x0: number, x1: number, y0: number, y1: number) => readonly [number, number][]): void {
  const n = Math.round((y1 - y0) / 0.52), h = (y1 - y0) / n;
  for (let i = 0; i < n; i++) for (const [a, b] of free(r.x0, r.x1, y0 + i * h, y0 + (i + 1) * h)) {
    const count = Math.max(1, Math.round((b - a) / 1.05)), w = (b - a) / count, odd = i % 2 && count > 1 ? w / 2 : 0;
    for (let j = 0; j <= count; j++) { const p = Math.max(a, a + j * w - odd), q = Math.min(b, a + (j + 1) * w - odd); if (q - p > 0.12) raise(m, r.f, p + 0.02, q - 0.02, y0 + i * h + 0.02, y0 + (i + 1) * h - 0.02, D, D + 0.07, (i + j) % 3 ? BLOCK : RUSTIC); }
  }
}

/** Východní brána: bosovaný přízemek s průjezdem a brankou, nad ním omítnutá poprseň s kamenným nárožím. */
function gate(m: Mason): void {
  const list = loop(EAST_RING), { stone: S, top: T, wicket: w } = EAST, portals = eastGatePortals(), base = 51.8;
  for (const k of [0, 1, 2, 4, 5]) {
    const r = list[k], q = portals.find((p) => p.seg === k), holes: P2[][] = [];
    let arch: P2[] | undefined;
    if (q) { arch = archway(m, r.f, q, { wall: BED, light: BLOCK, band: BED, low: BED }); holes.push(arch); }
    if (!k) { const door = box2(w.s - w.half, w.s + w.half, w.floor - 0.7, w.top); m.reveal(r.f, door, D, 0.07, BED); m.panel(r.f, door, 0.07, DARK); holes.push(door); }
    m.wall(r.f, box2(r.x0, r.x1, base, S), holes, BED, D); face(m, r.f, r.x0, r.x1, S, T, D, CREAM);
    const R = 1.62, spring = q ? q.crown - R : 0;
    if (q) m.fine(() => {
      // klenáky kolem oblouku, svorník níž a širší
      for (let i = 0; i < 13; i++) {
        const key = i === 6, a0 = Math.PI * (i + 0.03) / 13, a1 = Math.PI * (i + 0.97) / 13, out = key ? 2.42 : 2.24, at = (a: number, d: number): P2 => [q.u + Math.cos(a) * d, spring + 0.08 + Math.sin(a) * d];
        m.plate(r.f, [at(a0, R + 0.12), at(a0, out), at(a1, out), at(a1, R + 0.12)], [], D, D + (key ? 0.16 : 0.1), i % 2 ? BLOCK : RUSTIC);
      }
    });
    m.fine(() => rustication(m, r, base + 0.4, S - 0.12, (x0, x1, y0, y1) => {
      let spans: [number, number][] = [[x0, x1]];
      const cut = (a: number, b: number) => { spans = spans.flatMap(([p, q]): [number, number][] => (b <= p || a >= q ? [[p, q]] : [[p, a], [b, q]])).filter(([p, q]) => q - p > 0.12) as [number, number][]; };
      if (q) { const d = Math.max(0, y0 - spring), e = d < 2.32 ? Math.sqrt(2.32 ** 2 - d * d) : 0; if (e) cut(q.u - (y1 <= spring + 0.1 ? 1.95 : e), q.u + (y1 <= spring + 0.1 ? 1.95 : e)); }
      if (!k && y0 < w.top + 0.3) cut(w.s - w.half - 0.2, w.s + w.half + 0.2);
      return spans;
    }));
    if (!k) for (const [a, b, c, d] of [[w.s - w.half - 0.18, w.s - w.half, w.floor - 0.6, w.top], [w.s + w.half, w.s + w.half + 0.18, w.floor - 0.6, w.top], [w.s - w.half - 0.18, w.s + w.half + 0.18, w.top, w.top + 0.28]]) raise(m, r.f, a, b, c, d, D, D + 0.1, BLOCK);
    m.fine(() => quoins(m, r, S + 0.16, T - 0.14, 0.42, QUOIN, 0.6, 0.38, 0.03));
  }
  // římsa nad kvádry a krycí deska poprsně
  const path = local([...EAST_RING.slice(0, 4)]), inner = local(EAST_RING.slice(4));
  for (const p of [path, inner]) { band(m, p, proud([[0, -0.12], [0.1, -0.08], [0.12, 0], [0.06, 0.04], [0.06, 0.1], [0, 0.14]]), S, BLOCK); band(m, p, proud([[0, -0.14], [0.1, -0.1], [0.16, -0.04], [0.16, 0.06], [-0.36, 0.2]]), T, BED); }
}

export function blackTowerGate(m: Mason): void { tower(m); m.withoutFlood(() => { foreWing(m); gate(m); }); }
