// Zeleň rajského dvora Anežského kláštera v Ultra: starý ovocný strom, trávník, stálezelené keře, plůtky pod okny a břečťan.
// Podoba vychází z fotografií z let 2007, 2009 a 2018 (docs/ULTRA.md), rozměry a rozestavění jsou odhad pro menší dvůr hry.
import * as THREE from 'three';
import { at, type UltraBuilder } from '../../city/ultra/ultraBuilder';
import { groundSeason, leafState } from '../../world/seasons';
import { RING, TREE } from '../conventPlan';
import { growTree } from '../../world/ultra/green/treeGrow';
import { BLOOM, card, LITTER_CELL, PETAL_CELL, SPRAY } from './courtLeaves';

/** `aSurf.x` povrchů, které shader pozná a dokreslí (zoneCover v roomConvent.ts) */
export const LAWN = -0.99, BOX_LEAF = -0.97, SETTS = -1, BRICK = -0.955, PANTILE = -0.94, SPRIG = -0.925, BARK = -0.98;
/** půlky trávníku; stejná čísla i místo stromu a prstence čte stín a hlína ve shaderu */
export const GRASS = { x: 4.05, z: 3.95 };
/** směr ke slunci nad dvorem (strmější než v sálech, jinak by dvůr zůstal skoro celý ve stínu střech) a výška stínu holých větví: shader na ní trávníku ubere slunce */
export const YARD_SUN = new THREE.Vector3(-0.3, 0.84, 0.4).normalize(), TWIG_SHADE = 0.0175;
/** podíl olistění stromu pro jeho stín na trávníku; nastaví ho stavba dvora podle data */
export const crownShade = { value: 1 };

type P = readonly [number, number, number];
const linear = (hex: string): P => new THREE.Color(hex).toArray() as [number, number, number];
const mix = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** vrchol s hotovou normálou; stébla a listy jsou na maticové vkládání příliš početné */
function vertex(b: UltraBuilder, x: number, y: number, z: number, nx: number, ny: number, nz: number, c: P, k: number, kind: number, rough: number, u = 0, v = 0): number {
  const l = Math.hypot(nx, ny, nz) || 1;
  b.pos.push(x, y, z); b.nor.push(nx / l, ny / l, nz / l); b.uv.push(u, v); b.col.push(c[0] * k, c[1] * k, c[2] * k); b.surf.push(kind, rough, 0, 0);
  return b.pos.length / 3 - 1;
}

/** list od `p` ve směru `d` (délka je v něm), široký `w`, lícem k `n`; `round` = kreslí se i z rubu */
function leaf(b: UltraBuilder, p: P, d: P, w: number, n: P, c: P, k: number, round = false, kind = SPRIG, rough = 0.8): void {
  // šířka leží kolmo na směr i normálu
  let sx = d[1] * n[2] - d[2] * n[1], sy = d[2] * n[0] - d[0] * n[2], sz = d[0] * n[1] - d[1] * n[0]; const l = Math.hypot(sx, sy, sz) || 1; sx *= w / l; sy *= w / l; sz *= w / l;
  const spot = (t: number, s: number, m: number) => vertex(b, p[0] + d[0] * t + sx * s, p[1] + d[1] * t + sy * s, p[2] + d[2] * t + sz * s, n[0] + sx / w * s * 0.5, n[1] + sy / w * s * 0.5, n[2] + sz / w * s * 0.5, c, k * m, kind, rough);
  const foot = spot(0, 0, 0.75), a = spot(0.5, -0.5, 1), e = spot(0.5, 0.5, 1), tip = spot(1, 0, 1.1);
  b.idx.push(foot, e, a, a, e, tip); if (round) b.idx.push(foot, a, e, a, tip, e);
}

/** trsy stébel mimo prstenec a holou zem pod stromem; `shaded` = na místě leží stín holé větve, který by stébla jinak překryla */
function lawn(b: UltraBuilder, shaded: (x: number, z: number) => boolean): void {
  const tones = ['#5a7440', '#67803f', '#4d6a3a', '#7c8a4c'].map(linear);
  for (let i = 0; i < 3400; i++) {
    const cx = (b.rnd() * 2 - 1) * (GRASS.x - 0.04), cz = (b.rnd() * 2 - 1) * (GRASS.z - 0.04), bare = Math.hypot(cx - TREE.x, cz - TREE.z);
    if (bare < 0.5 + 2.1 * b.rnd() || Math.hypot(cx - RING.x, cz - RING.z) < RING.r + 0.25) continue;
    const c = tones[Math.floor(b.rnd() * 3.3)], tall = 0.03 + 0.05 * b.rnd() ** 2, dim = shaded(cx, cz) ? 0.42 : 1;
    for (let q = 0; q < 5; q++) {
      const a = b.rnd() * 6.283, px = cx + Math.cos(a) * 0.05 * b.rnd(), pz = cz + Math.sin(a) * 0.05 * b.rnd(), h = tall * (0.7 + 0.5 * b.rnd()), turn = b.rnd() * 6.283, wx = Math.cos(turn) * 0.005, wz = Math.sin(turn) * 0.005, lean = 0.6 * h * b.rnd(), k = (0.8 + 0.4 * b.rnd()) * dim;
      const l = vertex(b, px - wx, 0.005, pz - wz, 0, 1, 0, c, k * 0.7, LAWN, 0.9), r = vertex(b, px + wx, 0.005, pz + wz, 0, 1, 0, c, k * 0.7, LAWN, 0.9), t = vertex(b, px + Math.cos(a) * lean, h, pz + Math.sin(a) * lean, Math.cos(a) * 0.4, 1, Math.sin(a) * 0.4, c, k * 1.3, LAWN, 0.9);
      b.idx.push(l, r, t, l, t, r);
    }
  }
}

type Strip = readonly [x0: number, z0: number, x1: number, z1: number, r0: number, r1: number];
const px = (x: number) => TREE.x + x * 1.45, pz = (z: number) => TREE.z + z * 1.45, py = (y: number) => y < 1.3 ? y * 0.5 / 1.3 : 0.5 + (y - 1.3) * 1.13;

/** stín holých větví: proužky trávníku promítnuté proti slunci, o polostín širší než větev */
function branchStrips(s: ReturnType<typeof growTree>): Strip[] {
  const kx = YARD_SUN.x / YARD_SUN.y, kz = YARD_SUN.z / YARD_SUN.y, out: Strip[] = [], inside = (x: number, z: number) => Math.abs(x) < GRASS.x - 0.05 && Math.abs(z) < GRASS.z - 0.05;
  const strip = (x0: number, z0: number, x1: number, z1: number, r0: number, r1: number) => { if (inside(x0, z0) && inside(x1, z1) && Math.hypot(x1 - x0, z1 - z0) > 1e-3) out.push([x0, z0, x1, z1, r0, r1]); };
  const fall = (p: ArrayLike<number>, i: number) => [px(p[i]) - kx * py(p[i + 1]), pz(p[i + 2]) - kz * py(p[i + 1])];
  for (const { p } of s.branches) for (let i = 4; i < p.length; i += 4) { const [x0, z0] = fall(p, i - 4), [x1, z1] = fall(p, i); strip(x0, z0, x1, z1, 0.014 + p[i - 1] * 1.3, 0.014 + p[i + 3] * 1.3); }
  for (const g of s.twigs) { const [x, z] = fall([g.x, g.y, g.z], 0), len = g.len * 1.15, y = (g.dy - g.droop) * len; strip(x, z, x + g.dx * len - kx * y, z + g.dz * len - kz * y, 0.011, 0.006); }
  return out;
}

function branchShade(b: UltraBuilder, strips: readonly Strip[]): void {
  const c = linear('#4f6338');
  for (const [x0, z0, x1, z1, r0, r1] of strips) {
    const l = Math.hypot(x1 - x0, z1 - z0), ex = -(z1 - z0) / l, ez = (x1 - x0) / l, v = (x: number, z: number, r: number) => vertex(b, x + ex * r, TWIG_SHADE, z + ez * r, 0, 1, 0, c, 1, LAWN, 1);
    const i = v(x0, z0, r0), j = v(x0, z0, -r0), k = v(x1, z1, r1), m = v(x1, z1, -r1);
    b.idx.push(i, k, j, j, k, m);
  }
}

/** políčka 4 cm, přes která vede stín silnější větve */
function shadeCells(strips: readonly Strip[]): (x: number, z: number) => boolean {
  const cells = new Set<number>(), cell = (x: number, z: number) => Math.round(x / 0.04) * 1000 + Math.round(z / 0.04);
  for (const [x0, z0, x1, z1, r0] of strips) {
    if (r0 < 0.02) continue;
    const l = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(l / 0.03), ex = -(z1 - z0) / l, ez = (x1 - x0) / l;
    for (let i = 0; i <= n; i++) for (const e of [-1, 0, 1]) { const t = i / n; cells.add(cell(x0 + (x1 - x0) * t + ex * r0 * e, z0 + (z1 - z0) * t + ez * r0 * e)); }
  }
  return (x, z) => cells.has(cell(x, z));
}

/** starý ovocný strom: kostra druhu `ovocny` z Ultra zeleně, snížená a rozložená do šířky; listy, květy a plody podle data */
function tree(b: UltraBuilder, leaves: UltraBuilder, s: ReturnType<typeof growTree>, day: number): void {
  const bark = linear('#4b4038');
  s.branches.forEach(({ p }, id) => {
    let run = id * 7.3;
    const n = p.length / 4, thick = p[3], seg = thick > 0.05 ? 9 : thick > 0.02 ? 6 : 4, first = b.pos.length / 3;
    const spot = (i: number): P => [px(p[i * 4]), py(p[i * 4 + 1]), pz(p[i * 4 + 2])], t = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const a = spot(Math.max(0, i - 1)), c = spot(Math.min(n - 1, i + 1)), o = spot(i), flare = o[1] < 0.3 ? 1 + 1.6 * (0.3 - o[1]) : 1, r = p[i * 4 + 3] * 1.15 * flare;
      // kresba kůry běží podél větve a její měřítko je v poloměrech
      if (i) run += Math.hypot(o[0] - a[0], o[1] - a[1], o[2] - a[2]) / Math.max(r, 0.004);
      t.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]).normalize(); u.set(t.y, -t.x, 0.01 + t.z * 0.3).cross(t).normalize(); v.crossVectors(t, u);
      for (let q = 0; q <= seg; q++) { const w = q / seg * Math.PI * 2, e = Math.cos(w), f = Math.sin(w), nx = u.x * e + v.x * f, ny = u.y * e + v.y * f, nz = u.z * e + v.z * f; vertex(b, o[0] + nx * r, o[1] + ny * r, o[2] + nz * r, nx, ny, nz, bark, 0.8 + 0.3 * Math.sin(q * 2.6 + i), BARK, 0.95, w, run); }
      if (i) for (let q = 0; q < seg; q++) { const k = first + (i - 1) * (seg + 1) + q, j = k + seg + 1; b.idx.push(k, k + 1, j, k + 1, j + 1, j); }
    }
  });
  const fruit = day > 222 && day < 294, twig = linear('#5b4b40'), under = linear('#24301a'), pink = linear('#e3a3ac');
  s.twigs.forEach((g, i) => {
    const state = leafState('ovocny', day, i % 8), o: P = [px(g.x), py(g.y), pz(g.z)], len = g.len * 1.15, d: P = [g.dx * len, (g.dy - g.droop) * len, g.dz * len];
    // z dálky drží korunu pohromadě normála od jejího středu
    const out: P = [(o[0] - TREE.x) / TREE.r, (o[1] - 2) / 2.2 + 0.25, (o[2] - TREE.z) / TREE.r], light = 0.45 + 0.55 * Math.min(1, Math.hypot(...out)) * (0.75 + 0.25 * g.out);
    leaf(b, o, d, 0.016, out, twig, 0.9, true, -0.7);
    for (let q = 0; q < 3; q++) { const t = 0.25 + 0.22 * q, a = b.rnd() * 6.283; leaf(b, [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t], [d[0] * 0.3 + Math.cos(a) * 0.13, d[1] * 0.3 + 0.07, d[2] * 0.3 + Math.sin(a) * 0.13], 0.009, out, twig, 0.95, true, -0.7); }
    // karty vyrůstají z větvičky, listy a květy na nich mají obrys v textuře (courtLeaves.ts)
    const r = leaves.rnd, n = Math.round(18 * state.leaf * (1 - 0.45 * state.bloom)), at = (t: number, wide: number): P => [o[0] + d[0] * t + (r() - 0.5) * wide, o[1] + d[1] * t + (r() - 0.5) * wide * 0.8, o[2] + d[2] * t + (r() - 0.5) * wide];
    for (let k = 0; k < n; k++) {
      const a = r() * 6.283, l = SPRAY * (0.9 + 0.2 * r()), dir: P = [Math.cos(a) * l, l * (0.35 * r() - 0.3), Math.sin(a) * l], nor: P = [out[0] * 0.6 + (r() - 0.5) * 0.8, 0.6 + 0.5 * out[1] + (r() - 0.5) * 0.5, out[2] * 0.6 + (r() - 0.5) * 0.8];
      card(leaves, at(0.1 + r(), 0.2), dir, l, nor, mix(under, state.color as P, 0.35 + 0.5 * r()), light * (0.62 + 0.36 * r()), k % 3, SPRIG, 0.6);
    }
    // květy sedí ve shlucích těsně u větvičky, část poupat je růžovější
    const buds = Math.round(16 * state.bloom), white = state.bloomColor as P;
    for (let k = 0; k < buds; k++) {
      const a = r() * 6.283, l = BLOOM * (0.85 + 0.3 * r()), e = 0.15 + 0.85 * r(), q = Math.sqrt(1 - e * e), nor: P = [out[0] + (r() - 0.5) * 0.9, 0.35, out[2] + (r() - 0.5) * 0.9], dir: P = [Math.cos(a) * l * q, l * e, Math.sin(a) * l * q];
      card(leaves, at(0.08 + 0.95 * (k + r()) / buds, 0.05), dir, l, nor, r() < 0.25 ? mix(white, pink, 0.2 + 0.35 * r()) : white, 0.6 + 0.12 * r(), 3 + k % 3, SPRIG, 0.7);
    }
    if (fruit && i % 5 === 0) b.ball(o[0] + d[0] * 0.5, o[1] + d[1] * 0.5 - 0.07, o[2] + d[2] * 0.5, 0.034 + 0.01 * b.rnd(), { color: i % 3 ? '#a9ac4a' : '#c0b04c', wood: -0.3, rough: 0.55 }, 6);
  });
}

/** x, z, poloměr, výška, počet a délka listů; výšku a místo čte i sníh ve shaderu */
export const BUSHES = [[-0.8, 3.0, 0.72, 1.35, 1100, 0.15], [-3.25, 1.15, 0.62, 0.62, 800, 0.07], [-3.62, 3.5, 0.36, 0.4, 350, 0.07]] as const, HEDGE_TOP = 0.5;
const DARK_GREEN = ['#2c4425', '#36522d', '#456238'];
/** stálezelený keř: tmavé jádro s kresbou listí a listy, které ruší jeho obrys */
function bush(b: UltraBuilder, x: number, z: number, r: number, h: number, leaves: number, size: number): void {
  const tones = DARK_GREEN.map(linear), dark = linear('#1f2f1a'), seg = 16, rows = 9, first = b.pos.length / 3, seed = x * 5 + z;
  const spot = (a: number, t: number): { p: P; n: P } => {
    const e = t * Math.PI * 0.62, k = 1 + 0.13 * Math.sin(a * 3 + seed) + 0.1 * Math.sin(a * 5 + t * 7 + seed), w = Math.sin(e) * k;
    return { p: [x + Math.cos(a) * w * r, Math.max(0, h * (0.36 + 0.64 * Math.cos(e) * k)), z + Math.sin(a) * w * r], n: [Math.cos(a) * Math.sin(e), 0.15 + Math.cos(e), Math.sin(a) * Math.sin(e)] };
  };
  for (let i = 0; i <= seg; i++) for (let j = 0; j <= rows; j++) { const { p, n } = spot(i / seg * Math.PI * 2, j / rows); vertex(b, x + (p[0] - x) * 0.86, p[1] * 0.86, z + (p[2] - z) * 0.86, n[0], n[1], n[2], dark, 0.5 + 0.6 * p[1] / h, BOX_LEAF, 0.85); }
  for (let i = 0; i < seg; i++) for (let j = 0; j < rows; j++) { const a = first + i * (rows + 1) + j, c = a + rows + 1; b.idx.push(a, c, a + 1, a + 1, c, c + 1); }
  for (let i = 0; i < leaves; i++) {
    const { p, n } = spot(b.rnd() * 6.283, Math.sqrt(b.rnd())), j = () => b.rnd() - 0.5, l = size * (0.7 + 0.6 * b.rnd()), d: P = [n[0] * 0.8 + j(), n[1] * 0.5 + j() + 0.3, n[2] * 0.8 + j()], m = l / Math.hypot(...d);
    leaf(b, [x + (p[0] - x) * 0.9, p[1] * 0.9, z + (p[2] - z) * 0.9], [d[0] * m, d[1] * m, d[2] * m], l * 0.36, [n[0] + j() * 0.6, n[1] + 0.35, n[2] + j() * 0.6], tones[Math.floor(b.rnd() * 3)], (0.6 + 0.5 * p[1] / h) * (0.75 + 0.5 * b.rnd()), true, SPRIG, 0.5);
  }
}

/** nízký stříhaný plůtek podél zdi; matice má x podél ní a z do dvora */
export function hedge(b: UltraBuilder, m: THREE.Matrix4, len: number, h: number, thick: number): void {
  const dark = linear('#2b3d22'), tones = ['#3d5430', '#4a6238', '#5b7343'].map(linear), v = new THREE.Vector3(), w = new THREE.Vector3(), seed = m.elements[12] + m.elements[14];
  const spot = (s: number, t: number): { p: P; n: P } => {
    const a = t * Math.PI, end = (1 - Math.abs(2 * s - 1) ** 14) ** 0.5, e = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.4, wave = 0.018 * Math.sin(s * len * 9 + seed + t * 4) + 0.012 * Math.sin(s * len * 23 + t * 9);
    v.set((s - 0.5) * len, Math.sin(a) ** 0.45 * (h + wave) * (0.6 + 0.4 * end), e * (thick / 2 + wave) * end).applyMatrix4(m); w.set((2 * s - 1) ** 15 * 2, 0.15 + Math.sin(a), Math.cos(a)).transformDirection(m);
    return { p: [v.x, v.y, v.z], n: [w.x, w.y, w.z] };
  };
  const along = 20, round = 8, first = b.pos.length / 3;
  for (let i = 0; i <= along; i++) for (let j = 0; j <= round; j++) { const { p, n } = spot(i / along, j / round); vertex(b, ...p, ...n, dark, 0.5 + 0.7 * p[1] / h, BOX_LEAF, 0.85); }
  for (let i = 0; i < along; i++) for (let j = 0; j < round; j++) { const a = first + i * (round + 1) + j, c = a + round + 1; b.idx.push(a, c, a + 1, a + 1, c, c + 1); }
  for (let i = 0; i < 560; i++) {
    const { p, n } = spot(0.01 + 0.98 * b.rnd(), 0.04 + 0.92 * b.rnd()), j = () => (b.rnd() - 0.5) * 1.5, d: P = [n[0] * 0.5 + j(), n[1] * 0.5 + j(), n[2] * 0.5 + j()], l = (0.026 + 0.016 * b.rnd()) / (Math.hypot(...d) || 1);
    leaf(b, p, [d[0] * l, d[1] * l, d[2] * l], 0.019, [n[0] + j() * 0.4, n[1] + 0.2, n[2] + j() * 0.4], tones[Math.floor(b.rnd() * 3)], (0.55 + 0.6 * p[1] / h) * (0.75 + 0.5 * b.rnd()));
  }
}

/** břečťan v rohu zdi: hustý u rohu, výš se rozrůstá nad okna; `m` má z do dvora, roh je na záporném konci */
export function ivy(b: UltraBuilder, m: THREE.Matrix4, corner: number, top: number): void {
  const tones = ['#2f4a2b', '#3d5a36', '#4d6a44', '#7d8f6c'].map(linear), v = new THREE.Vector3(), w = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < 5200; i++) {
    const y = 0.5 + (top - 0.5) * b.rnd() ** 0.8, reach = y > 5.2 ? 2.5 + 0.9 * Math.sin(y * 2.3) - 0.35 * (y - 5.2) : 0.95 + 0.22 * Math.sin(y * 3.1), u = b.rnd() ** 1.25, along = u * reach;
    if (b.rnd() < (u - 0.72) * 2.6) continue;
    const l = 0.075 + 0.055 * b.rnd(), a = -Math.PI / 2 + (b.rnd() - 0.5) * 2.4;
    v.set(corner + along, y, 0.03 + 0.24 * (1 - u) * b.rnd() + 0.05 * b.rnd()).applyMatrix4(m); q.set(Math.cos(a) * l, Math.sin(a) * l, 0.35 * l).transformDirection(m).multiplyScalar(l); w.set((b.rnd() - 0.5) * 0.9, 0.25 + (b.rnd() - 0.5) * 0.7, 1).transformDirection(m);
    leaf(b, [v.x, v.y, v.z], [q.x, q.y, q.z], l * 0.95, [w.x, w.y, w.z], tones[Math.floor(b.rnd() * 3.35)], 0.4 + 0.5 * b.rnd(), false, SPRIG, 0.6);
  }
}

/** podíl okvětních lístků na zemi 0–1; `day` od 0, nejvíc 1. až 10. května */
export const fallenPetals = (day: number): number => Math.max(0, Math.min(1, (day - 112) / 8, (137 - day) / 8));

/** trávník se vším, co na něm roste; `day` = den v roce, `leaves` = listí, květy a opad s obrysem v textuře */
export function courtGreen(b: UltraBuilder, leaves: UltraBuilder, day: number): void {
  const s = growTree('ovocny', 3); crownShade.value = leafState('ovocny', day).leaf;
  const strips = crownShade.value < 0.7 ? branchStrips(s) : [];
  lawn(b, shadeCells(strips)); branchShade(b, strips); tree(b, leaves, s, day);
  for (const [x, z, r, h, leaves, size] of BUSHES) bush(b, x, z, r, h, leaves, size);
  // spadané listí
  const { litter } = groundSeason(day), tones = ['#8a6a30', '#a37f36', '#6b4a28'].map(linear);
  for (let i = 0; i < 420 * litter; i++) { const a = b.rnd() * 6.283, r = Math.sqrt(b.rnd()) * 3.6, x = TREE.x + Math.cos(a) * r, z = TREE.z + Math.sin(a) * r, t = b.rnd() * 6.283; if (Math.abs(x) < GRASS.x && Math.abs(z) < GRASS.z) card(leaves, [x, 0.024 + 0.02 * b.rnd(), z], [Math.cos(t) * 0.08, 0.02 * b.rnd(), Math.sin(t) * 0.08], 0.08, [0, 1, 0.1], tones[i % 3], 0.8 + 0.5 * b.rnd(), LITTER_CELL, 0, 0.8, true); }
  // opadané okvětní lístky: přibývají od konce dubna, do poloviny května zežloutnou a zmizí
  const petals = Math.round(520 * fallenPetals(day)), white = linear('#f6e6e4'), blush = linear('#e9b9bf');
  for (let i = 0; i < petals; i++) { const a = b.rnd() * 6.283, r = 0.25 + b.rnd() ** 0.7 * 3.2, x = TREE.x + Math.cos(a) * r, z = TREE.z + Math.sin(a) * r, t = b.rnd() * 6.283, l = 0.022 + 0.014 * b.rnd(); if (Math.abs(x) < GRASS.x && Math.abs(z) < GRASS.z) card(leaves, [x, 0.024 + 0.035 * b.rnd(), z], [Math.cos(t) * l, 0.008 * b.rnd(), Math.sin(t) * l], l, [0, 1, 0.1], mix(white, blush, 0.6 * b.rnd()), 0.85 + 0.15 * b.rnd(), PETAL_CELL, 0, 0.8, true); }
}

/** zem dvora: trávník, obrubník se žlábkem, drobná dlažba u zdí a nízký kamenný prstenec */
export function courtGround(b: UltraBuilder, x: number, z: number): void {
  const stone = { color: '#a9a498', wood: -0.65, rough: 0.85 }, gutter = { color: '#96928a', wood: -0.6, rough: 0.85 };
  b.add(new THREE.PlaneGeometry(x * 2, z * 2).rotateX(-Math.PI / 2), at(0, 0.002, 0), { color: '#8d877c', wood: SETTS, rough: 0.9 });
  b.add(new THREE.PlaneGeometry(GRASS.x * 2, GRASS.z * 2).rotateX(-Math.PI / 2), at(0, 0.012, 0), { color: '#4f6338', wood: LAWN, rough: 1 });
  for (const e of [-1, 1]) for (let i = 0; i < 9; i++) {
    const w = GRASS.x * 2 / 9, d = GRASS.z * 2 / 9;
    b.box(at((i - 4) * w, -0.01, e * (GRASS.z + 0.13)), w - 0.008, 0.05, 0.26, gutter); b.box(at(e * (GRASS.x + 0.13), -0.01, (i - 4) * d), 0.26, 0.05, d - 0.008, gutter);
  }
  const { r, h } = RING;
  b.lathe(at(RING.x, 0, RING.z), [[r + 0.18, 0], [r + 0.17, 0.025], [r, 0.03], [r, h - 0.02], [r - 0.02, h], [r - 0.12, h], [r - 0.14, h - 0.02], [r - 0.14, 0.22]], stone, 36);
  // výplň prstence na fotografiích vidět není, hlína je odhad
  b.lathe(at(RING.x, 0.27, RING.z), [[r - 0.13, 0], [r * 0.5, 0.035], [0, 0.05]], { color: '#3a2f25', wood: -0.9, rough: 1 }, 24);
  for (let i = 0; i < 90; i++) { const a = b.rnd() * 6.283, q = Math.sqrt(b.rnd()) * (r - 0.2), t = b.rnd() * 6.283, l = 0.02 + 0.03 * b.rnd(); leaf(b, [RING.x + Math.cos(a) * q, 0.3, RING.z + Math.sin(a) * q], [Math.cos(t) * l, 0.012, Math.sin(t) * l], l, [0.2, 1, 0], linear('#4a3929'), 0.6 + 0.8 * b.rnd(), true, -0.9); }
}
