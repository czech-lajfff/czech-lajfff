// Kostra stromu Ultra: větve a místa větviček podle druhu. Listnáče rostou ke světlu uvnitř obrysu koruny (space
// colonization), jehličnany v přeslenech. Tloušťky větví se sčítají ke kmeni. Rozměry drží TREE_SHAPE, takže strom stojí
// i stíní tam co v ostatních úrovních. Čistá deterministická logika, běží ve workeru (test tests/unit/ultraTrees.test.ts).
import { TREE_KINDS, type TreeKind } from '../../treeKinds';
import { mulberry32 } from '../../../core/util';
import { TREE_SHAPE } from '../../treeShapes';
import { HEDGE_KINDS } from './hedge';

/** větev: body [x, y, z, poloměr] od paty ke špičce */
export interface Branch { p: number[]; /** vzdálenost paty od země po větvích (m), pro kývání */ from: number; phase: number }
/** místo větvičky s listy: poloha, směr, délka a velikost svěšení 0–1 */
export interface Twig { x: number; y: number; z: number; dx: number; dy: number; dz: number; len: number; droop: number; /** 0 střed koruny, 1 okraj */ out: number; /** jen v podrobné úrovni */ near?: boolean }
export interface Skeleton { branches: Branch[]; twigs: Twig[] }

interface Habit {
  /** poloměr koruny ve výšce 0–1 (násobek TREE_SHAPE.radius) */
  crown: number[];
  /** kam v koruně sahá průběžný kmen (0 = kmen se u spodku koruny rozdělí) */
  leader: number;
  /** růst vzhůru (záporný dolů) */
  up: number;
  /** pokřivenost větví */
  gnarl: number;
  /** cílů růstu v koruně */
  goals: number;
  /** krok růstu (m) */
  step: number;
  twig: number;
  droop: number;
  /** přeslenů na metr; jen jehličnany */
  whorls?: number;
  /** kmínků od země (keř) */
  stems?: number;
  /** plochých pater jehličí, mezi kterými je vidět kmen (borovice) */
  tiers?: number;
}
const HABIT: Partial<Record<TreeKind, Habit>> = {
  lipa: { crown: [0.45, 0.9, 1, 0.94, 0.76, 0.5, 0.12], leader: 0.62, up: 0.2, gnarl: 0.16, goals: 1100, step: 0.36, twig: 0.95, droop: 0.28 },
  jirovec: { crown: [0.5, 0.92, 1, 0.97, 0.84, 0.58, 0.16], leader: 0.45, up: 0.1, gnarl: 0.18, goals: 850, step: 0.44, twig: 1.05, droop: 0.2 },
  platan: { crown: [0.4, 0.8, 0.98, 1, 0.9, 0.66, 0.2], leader: 0.42, up: 0.14, gnarl: 0.26, goals: 1150, step: 0.48, twig: 1.15, droop: 0.25 },
  javor: { crown: [0.5, 0.92, 1, 0.96, 0.8, 0.52, 0.14], leader: 0.36, up: 0.24, gnarl: 0.14, goals: 1100, step: 0.36, twig: 0.9, droop: 0.1 },
  dub: { crown: [0.42, 0.86, 1, 0.99, 0.88, 0.62, 0.2], leader: 0.34, up: 0.05, gnarl: 0.38, goals: 1050, step: 0.42, twig: 0.9, droop: 0.05 },
  topol: { crown: [0.6, 0.86, 1, 0.98, 0.88, 0.62, 0.14], leader: 0.9, up: 1.1, gnarl: 0.06, goals: 1150, step: 0.42, twig: 1, droop: 0 },
  briza: { crown: [0.55, 0.95, 1, 0.86, 0.66, 0.42, 0.1], leader: 0.88, up: 0.35, gnarl: 0.1, goals: 850, step: 0.32, twig: 1.15, droop: 0.95 },
  vrba: { crown: [0.75, 0.96, 1, 1, 0.9, 0.66, 0.2], leader: 0.24, up: 0.3, gnarl: 0.24, goals: 700, step: 0.42, twig: 2.6, droop: 1 },
  ovocny: { crown: [0.6, 0.95, 1, 0.98, 0.84, 0.5, 0.15], leader: 0.1, up: 0.1, gnarl: 0.34, goals: 520, step: 0.2, twig: 0.55, droop: 0.12 },
  tresen: { crown: [0.55, 0.92, 1, 0.98, 0.84, 0.54, 0.15], leader: 0.2, up: 0.34, gnarl: 0.14, goals: 620, step: 0.24, twig: 0.62, droop: 0.05 },
  akat: { crown: [0.4, 0.74, 0.95, 1, 0.9, 0.62, 0.18], leader: 0.4, up: 0.24, gnarl: 0.3, goals: 750, step: 0.42, twig: 1, droop: 0.12 },
  jinan: { crown: [0.6, 0.95, 1, 0.86, 0.66, 0.42, 0.1], leader: 0.92, up: 0.3, gnarl: 0.08, goals: 750, step: 0.38, twig: 0.85, droop: 0 },
  borovice: { crown: [0.5, 0.85, 1, 1, 0.98, 0.88, 0.6], leader: 0.72, up: 0.18, gnarl: 0.32, goals: 720, step: 0.36, twig: 0.72, droop: 0, tiers: 13 },
  tis: { crown: [0.92, 1, 0.94, 0.8, 0.6, 0.38, 0.1], leader: 0.7, up: 0.25, gnarl: 0.18, goals: 800, step: 0.24, twig: 0.62, droop: 0.25 },
  kulovity: { crown: [0.62, 0.92, 1, 1, 0.92, 0.7, 0.24], leader: 0.1, up: 0.2, gnarl: 0.2, goals: 420, step: 0.15, twig: 0.46, droop: 0.05 },
  ker: { crown: [0.55, 0.9, 1, 0.98, 0.88, 0.62, 0.2], leader: 0, up: 0.3, gnarl: 0.24, goals: 420, step: 0.15, twig: 0.42, droop: 0.15, stems: 8 },
  smrk: { crown: [1, 0.86, 0.71, 0.56, 0.4, 0.22, 0.03], leader: 1, up: 0, gnarl: 0.05, goals: 0, step: 0.3, twig: 0.8, droop: 0.8, whorls: 1.72 },
  modrin: { crown: [0.92, 1, 0.84, 0.64, 0.44, 0.24, 0.03], leader: 1, up: 0, gnarl: 0.09, goals: 0, step: 0.3, twig: 0.85, droop: 0.5, whorls: 2 },
};
/** druhy, které Ultra kreslí jako stromy (živé ploty skládá z dílů, hedge.ts) */
export const ULTRA_KINDS = TREE_KINDS.filter((k) => HABIT[k]);
/** stromy i živé ploty: pořadí shodné s TREE_KINDS, shader jím čte i tabulku období */
export const LEAF_KINDS: TreeKind[] = TREE_KINDS.filter((k) => HABIT[k] || HEDGE_KINDS.includes(k));
/** podmínka v shaderu: druh `tk` je živý plot */
export const HEDGE_GLSL = `(${HEDGE_KINDS.map((k) => `tk == ${LEAF_KINDS.indexOf(k)}`).join(' || ')})`;

const lerpAt = (a: number[], t: number): number => { const x = Math.min(0.9999, Math.max(0, t)) * (a.length - 1), i = Math.floor(x); return a[i] + (a[i + 1] - a[i]) * (x - i); };
/** poloměr koruny dospělého stromu ve výšce y (m) */
export function crownRadius(kind: TreeKind, y: number): number {
  const s = TREE_SHAPE[kind], t = (y - s.base) / (s.height - s.base);
  return t < 0 || t > 1 ? 0 : s.radius * lerpAt(HABIT[kind]!.crown, t);
}

/** nejtenčí větev, dál pokračuje větvička z textury (m) */
const TIP = 0.007;

export function growTree(kind: TreeKind, variant = 0): Skeleton {
  const h = HABIT[kind]!, rnd = mulberry32(TREE_KINDS.indexOf(kind) * 977 + variant * 131 + 5);
  return h.whorls ? conifer(kind, h, rnd) : broadleaf(kind, h, rnd);
}

interface Nodes { x: number[]; y: number[]; z: number[]; parent: number[]; kids: number[][]; r: number[] }

function broadleaf(kind: TreeKind, h: Habit, rnd: () => number): Skeleton {
  const s = TREE_SHAPE[kind], H = s.height, B = s.base, n: Nodes = { x: [], y: [], z: [], parent: [], kids: [], r: [] };
  const add = (x: number, y: number, z: number, parent: number): number => {
    const i = n.x.length;
    n.x.push(x); n.y.push(y); n.z.push(z); n.parent.push(parent); n.kids.push([]); n.r.push(0);
    if (parent >= 0) n.kids[parent].push(i);
    return i;
  };
  const step = h.step;
  // nesouměrná koruna: v každém směru trochu jiný dosah
  const lob = [rnd() * 6.28, rnd() * 6.28, 0.07 + rnd() * 0.07, 0.05 + rnd() * 0.06];
  const reach = (a: number, y: number) => crownRadius(kind, y) * (0.93 + lob[2] * Math.sin(a * 2 + lob[0] + y * 0.35) + lob[3] * Math.sin(a * 3 + lob[1] - y * 0.6));
  // cíle růstu: víc u povrchu koruny, uvnitř řídce
  const gx: number[] = [], gy: number[] = [], gz: number[] = [];
  if (h.tiers) tierGoals(kind, h, rnd, reach, gx, gy, gz);
  else for (let k = 0; gx.length < h.goals && k < h.goals * 6; k++) {
    const t = rnd(), y = B + t * (H - B), a = rnd() * Math.PI * 2, R = reach(a, y);
    if (rnd() * s.radius > R) continue;
    const q = Math.pow(rnd(), 0.42) * R;
    gx.push(Math.cos(a) * q); gy.push(y); gz.push(Math.sin(a) * q);
  }
  // kmen, u keře několik kmínků ze země
  const wx = rnd() * 6.28, wz = rnd() * 6.28, bend = h.gnarl * 0.55;
  if (h.stems) for (let i = 0; i < h.stems; i++) {
    const a = (i / h.stems) * 6.28 + rnd() * 0.6, lean = 0.25 + rnd() * 0.5;
    let p = add(Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08, -1);
    for (let j = 1; j <= 5; j++) p = add(Math.cos(a) * (0.08 + lean * j * step * 0.75), j * step, Math.sin(a) * (0.08 + lean * j * step * 0.75), p);
  } else {
    let p = add(0, 0, 0, -1);
    const top = Math.max(B * 1.02, B + (H - B) * h.leader);
    for (let y = step; y <= top; y += step) {
      const k = Math.max(0, y - 0.6) / H;
      p = add(Math.sin(y * 0.55 + wx) * bend * k * 1.3 + Math.sin(y * 1.7 + wz) * bend * 0.22 * k, y, Math.cos(y * 0.47 + wz) * bend * k * 1.3 + Math.cos(y * 1.9 + wx) * bend * 0.22 * k, p);
    }
  }
  // růst: každý cíl přitahuje nejbližší uzel v dosahu, dosažené cíle mizí
  const alive = gx.map((_, i) => i), near = new Int32Array(gx.length).fill(-1), nd = new Float64Array(gx.length).fill(Infinity);
  const kill = (step * 1.7) ** 2, reach2 = (step * 13) ** 2;
  let seen = 0;
  for (let round = 0; round < 90 && alive.length && n.x.length < 3600; round++) {
    for (const g of alive) for (let i = seen; i < n.x.length; i++) {
      // uzly holého kmene pod korunou větve nezakládají
      if (n.y[i] < B * 0.86 && !h.stems) continue;
      const dx = gx[g] - n.x[i], dy = gy[g] - n.y[i], dz = gz[g] - n.z[i], d = dx * dx + dy * dy * 1.12 + dz * dz;
      if (d < nd[g]) { nd[g] = d; near[g] = i; }
    }
    seen = n.x.length;
    const pull = new Map<number, [number, number, number]>();
    for (let k = alive.length - 1; k >= 0; k--) {
      const g = alive[k];
      if (nd[g] < kill) { alive[k] = alive[alive.length - 1]; alive.pop(); continue; }
      if (nd[g] > reach2 && round > 12) continue;
      const i = near[g], d = Math.sqrt(nd[g]) || 1, v = pull.get(i) ?? [0, 0, 0];
      v[0] += (gx[g] - n.x[i]) / d; v[1] += (gy[g] - n.y[i]) / d; v[2] += (gz[g] - n.z[i]) / d;
      pull.set(i, v);
    }
    if (!pull.size) break;
    for (const [i, v] of pull) {
      if (n.kids[i].length > 3) continue;
      const l = Math.hypot(...v) || 1, q = n.parent[i];
      let dx = v[0] / l, dy = v[1] / l, dz = v[2] / l;
      if (q >= 0) {
        // setrvačnost: větev nezatáčí na místě; z kmene vyráží do strany
        const px = (n.x[i] - n.x[q]) / step, py = (n.y[i] - n.y[q]) / step, pz = (n.z[i] - n.z[q]) / step, keep = n.kids[i].length ? 0.15 : 0.75;
        dx += px * keep; dy += py * keep; dz += pz * keep;
      }
      dx += (rnd() - 0.5) * h.gnarl * 2; dy += (rnd() - 0.5) * h.gnarl * 2 + h.up * 0.5; dz += (rnd() - 0.5) * h.gnarl * 2;
      const m = step / (Math.hypot(dx, dy, dz) || 1), x = n.x[i] + dx * m, y = n.y[i] + dy * m, z = n.z[i] + dz * m;
      if (n.kids[i].some((c) => Math.hypot(n.x[c] - x, n.y[c] - y, n.z[c] - z) < step * 0.35)) { for (const g of alive) if (near[g] === i) { nd[g] = Infinity; near[g] = i; } continue; }
      add(x, Math.max(y, 0.15), z, i);
    }
  }
  thicken(n, s.trunk, h.stems ? 2.6 : 2.25);
  const branches = toBranches(n, rnd), twigs: Twig[] = [];
  // větvičky: na špičkách a střídavě po stranách tenkých větví
  for (const b of branches) {
    const count = b.p.length / 4;
    for (let i = 1; i < count; i++) {
      const [x, y, z, r] = b.p.slice(i * 4, i * 4 + 4), tip = i === count - 1;
      if (r > 0.034 || (y < B * 0.8 && !h.stems)) continue;
      let dx = x - b.p[i * 4 - 4], dy = y - b.p[i * 4 - 3], dz = z - b.p[i * 4 - 2];
      const l = Math.hypot(dx, dy, dz) || 1;
      dx /= l; dy /= l; dz /= l;
      const out = Math.min(1, Math.hypot(x, z) / Math.max(0.3, crownRadius(kind, y)));
      const put = (ax: number, ay: number, az: number, k: number) => { const q = Math.hypot(ax, ay, az) || 1; twigs.push({ x, y, z, dx: ax / q, dy: h.tiers ? ay / q * 0.45 + 0.1 : ay / q, dz: az / q, len: h.twig * k * (0.8 + rnd() * 0.4), droop: h.droop, out }); };
      if (tip) put(dx, dy + h.up * 0.2, dz, 1);
      if (!tip && r > 0.02 && rnd() < 0.45) continue;
      // do strany kolmo na větev, natočeně kolem ní po zlatém úhlu
      const a = i * 2.4 + b.phase * 6.28, sx = -dz, sz = dx, sl = Math.hypot(sx, sz) || 1, ca = Math.cos(a), sa = Math.sin(a);
      const ux = -dy * (dx / (sl || 1)), uz = -dy * (dz / (sl || 1)), uy = sl;
      put(dx * 0.75 + (sx / sl) * ca + ux * sa, dy * 0.75 + uy * sa + 0.12 + h.up * 0.25, dz * 0.75 + (sz / sl) * ca + uz * sa, 0.85);
      // patro borovice: hustý vějíř na obě strany větve, různě dlouhý, ať je okraj roztřepený
      if (h.tiers) for (const w of [-1, 1]) put(dx * 0.6 + (sx / sl) * w, dy, dz * 0.6 + (sz / sl) * w, 0.45 + rnd() * 0.6);
    }
  }
  return { branches, twigs };
}

/** Cíle růstu borovice: ploché vodorovné polštáře různé velikosti v nepravidelných výškách, mezi nimi volno. Poslední je na vrcholu. */
function tierGoals(kind: TreeKind, h: Habit, rnd: () => number, reach: (a: number, y: number) => number, gx: number[], gy: number[], gz: number[]): void {
  const s = TREE_SHAPE[kind], n = h.tiers!, pads: { x: number; y: number; z: number; r: number }[] = [];
  let turn = rnd() * 6.28;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.35 + rnd() * 0.5) / n, y = i === n - 1 ? s.height - 0.45 : s.base + t * (s.height - s.base) * 0.95, R = reach(turn, y);
    // níž delší větve s volným kmenem, u vrcholu polštáře splývají v plochou nepravidelnou korunu
    const r = Math.min(R * 0.62, s.radius * (0.3 + rnd() * 0.16)), d = i === n - 1 ? 0.25 : Math.max(0, R - r) * (0.72 + rnd() * 0.36);
    pads.push({ x: Math.cos(turn) * d, y, z: Math.sin(turn) * d, r });
    turn += 2.1 + rnd() * 1.1;
  }
  const area = pads.reduce((a, p) => a + p.r * p.r, 0);
  for (const p of pads) for (let k = Math.round((h.goals * p.r * p.r) / area); k > 0; k--) {
    const a = rnd() * 6.283, q = Math.sqrt(rnd()), w = p.r * q * (0.8 + 0.25 * Math.sin(a * 3 + p.y * 5));
    // polštář je nahoře klenutý a dole rovný
    gx.push(p.x + Math.cos(a) * w * 1.15); gy.push(Math.min(s.height, p.y + (rnd() * 0.5 - 0.1) * (1 - q * q * 0.8))); gz.push(p.z + Math.sin(a) * w * 1.15);
  }
}

/** tloušťky od špiček ke kmeni: r^k rodiče = součet r^k dětí, pak srovnat na poloměr kmene */
function thicken(n: Nodes, trunk: number, k: number): void {
  for (let i = n.x.length - 1; i >= 0; i--) {
    let sum = 0;
    for (const c of n.kids[i]) sum += n.r[c] ** k;
    n.r[i] = sum ? sum ** (1 / k) : TIP;
  }
  const top = Math.max(...n.r), f = (trunk - TIP) / Math.max(1e-6, top - TIP);
  // tenké větve zůstanou tenké, srovnává se hlavně kmen a hlavní větve
  for (let i = 0; i < n.r.length; i++) { const t = (n.r[i] - TIP) / Math.max(1e-6, top - TIP); n.r[i] = TIP + (n.r[i] - TIP) * (f < 1 ? f + (1 - f) * (1 - t) ** 3 * 0.5 : 1 + (f - 1) * Math.sqrt(t)); }
}

function toBranches(n: Nodes, rnd: () => number): Branch[] {
  const out: Branch[] = [], stack: { from: number; i: number; d: number }[] = [];
  for (let i = 0; i < n.x.length; i++) if (n.parent[i] < 0) stack.push({ from: -1, i, d: 0 });
  while (stack.length) {
    const { from, i: first, d } = stack.pop()!, p: number[] = [];
    // pata větve vychází ze středu mateřské, s vlastní tloušťkou
    if (from >= 0) p.push(n.x[from], n.y[from], n.z[from], Math.min(n.r[from], n.r[first] * 1.25));
    let i = first, len = d;
    for (;;) {
      p.push(n.x[i], n.y[i], n.z[i], n.r[i]);
      const kids = n.kids[i];
      if (!kids.length) break;
      let main = kids[0];
      for (const c of kids) if (n.r[c] > n.r[main]) main = c;
      for (const c of kids) if (c !== main) stack.push({ from: i, i: c, d: len });
      len += Math.hypot(n.x[main] - n.x[i], n.y[main] - n.y[i], n.z[main] - n.z[i]);
      i = main;
    }
    if (p.length > 4) out.push({ p, from: d, phase: rnd() });
  }
  return out;
}

function conifer(kind: TreeKind, h: Habit, rnd: () => number): Skeleton {
  const s = TREE_SHAPE[kind], H = s.height, branches: Branch[] = [], twigs: Twig[] = [], trunk: number[] = [];
  const wx = rnd() * 6.28, at = (y: number) => [Math.sin(y * 0.4 + wx) * 0.05 * (y / H), Math.cos(y * 0.33 + wx) * 0.05 * (y / H)];
  for (let y = 0; y < H; y += 0.8) trunk.push(...[at(y)[0], y, at(y)[1]], Math.max(0.012, s.trunk * (1 - y / H) ** 0.85));
  trunk.push(at(H)[0], H, at(H)[1], 0.008);
  branches.push({ p: trunk, from: 0, phase: rnd() });
  let turn = rnd() * 6;
  // volně rostoucí smrk je široký kužel větvený skoro od země: dolní větve sahají u patnáctimetrového 3 až 4 m od kmene
  const wide = kind === 'smrk' ? 1.18 : 1, base = kind === 'smrk' ? 0.55 : s.base;
  for (let y = base; y < H - 0.25; y += (1 / h.whorls!) * (0.75 + rnd() * 0.5) * (1.1 - 0.45 * (y / H))) {
    const t = (y - base) / (H - base), R = crownRadius(kind, Math.max(y, s.base)) * wide, count = Math.round(4 + 2.5 * rnd());
    turn += 0.9 + rnd() * 0.5;
    for (let i = 0; i < count; i++) {
      const a = turn + ((i + (rnd() - 0.5) * 0.5) / count) * 6.283, L = Math.max(0.2, R * (0.72 + rnd() * 0.36)), y0 = y + (rnd() - 0.5) * 0.3, [cx, cz] = at(y0);
      const ca = Math.cos(a), sa = Math.sin(a), p: number[] = [], n = Math.max(3, Math.ceil(L / 0.34)), r0 = 0.008 + 0.011 * L;
      // spodní větve klesají a špičkou se zvedají, horní míří šikmo vzhůru
      const rise = -0.42 + t * 1.15 + (rnd() - 0.5) * 0.12, tipUp = 0.32 * (1 - t);
      const curve = (u: number) => y0 + L * (rise * u + (tipUp - rise * 0.35) * u * u * 0.9);
      for (let j = 0; j <= n; j++) { const u = j / n, w = Math.sin(u * 5 + i) * 0.04 * L * h.gnarl * 4; p.push(cx + ca * L * u - sa * w, curve(u), cz + sa * L * u + ca * w, r0 * (1 - u) + 0.005); }
      branches.push({ p, from: y0, phase: rnd() });
      for (let j = 1; j <= n; j++) {
        const u = j / n, x = p[j * 4], yy = p[j * 4 + 1], z = p[j * 4 + 2], dy = (p[j * 4 + 1] - p[j * 4 - 3]) / (L / n);
        const put = (side: number, k: number, hang = true, near = false) => { const q = Math.hypot(1, side); twigs.push({ x, y: yy, z, dx: (ca - sa * side) / q, dy: dy + (!hang ? 0.12 : kind === 'smrk' ? -0.4 : -0.08), dz: (sa + ca * side) / q, len: h.twig * k * (0.8 + rnd() * 0.4), droop: hang ? h.droop : 0, out: 0.35 + 0.65 * u, near }); };
        if (j === n) put(0, kind === 'smrk' ? 0.62 : 0.9);
        else {
          const k = Math.min(1, 0.3 + (1 - u) * L * 0.42), long = kind !== 'smrk' || k > 0.85;
          put(1.15, k, long); put(-1.15, k, long);
          // smrk má jehličí i shora: krátký kartáč leží na větvi a zakryje její hřbet, u kmene je hustší
          if (kind === 'smrk') { put((j % 2 ? 1 : -1) * 0.22, 0.6, false, true); if (u < 0.45) put((j % 2 ? -1 : 1) * 0.7, 0.55, false, true); }
        }
      }
    }
  }
  twigs.push({ x: at(H)[0], y: H - 0.55, z: at(H)[1], dx: 0, dy: 1, dz: 0, len: 0.75, droop: 0, out: 1 });
  return { branches, twigs };
}
