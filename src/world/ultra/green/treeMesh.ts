// Geometrie stromu Ultra z kostry: dřevo jako trubky s kůrou, větvičky jako prohnuté pásy s texturou druhu. Tři úrovně:
// 0 zblízka (všechny větve, zkřížené pásy), 1 ulice (silnější větve, větší větvičky), 2 dálka (kmen a hlavní větve).
import type { TreeKind } from '../../treeKinds';
import { TREE_SHAPE } from '../../treeShapes';
import { growTree, type Branch, type Skeleton, type Twig } from './treeGrow';
import { growHedge, HEDGE_KINDS } from './hedge';
import { TWIG_COLS, TWIG_ROWS, twigCell } from './twigAtlas';

/** pole atributů: position, normal, uv a aTree (viz woodMesh, twigMesh) */
export interface TreeMeshData { position: Float32Array; normal: Float32Array; uv: Float32Array; tree: Float32Array; index: Uint32Array }

class Out {
  p: number[] = []; n: number[] = []; u: number[] = []; t: number[] = []; i: number[] = [];
  get count(): number { return this.p.length / 3; }
  data(): TreeMeshData { return { position: Float32Array.from(this.p), normal: Float32Array.from(this.n), uv: Float32Array.from(this.u), tree: Float32Array.from(this.t), index: Uint32Array.from(this.i) }; }
}

/** ohebnost: kmen u země pevný, koruna se kýve víc, konce větví ještě víc */
const sway = (kind: TreeKind, y: number, out: number): number => { const t = Math.max(0, y / TREE_SHAPE[kind].height); return t * t * 0.55 + out * 0.45 * t; };

interface WoodLevel { minR: number; sides: (r: number) => number; skip: number }
const WOOD: WoodLevel[] = [
  { minR: 0, sides: (r) => (r > 0.15 ? 14 : r > 0.07 ? 9 : r > 0.03 ? 6 : r > 0.014 ? 4 : 3), skip: 0 },
  { minR: 0.02, sides: (r) => (r > 0.12 ? 7 : r > 0.05 ? 4 : 3), skip: 1 },
  { minR: 0.055, sides: (r) => (r > 0.12 ? 5 : 3), skip: 3 },
];

/** Dřevo: uv = (otáčky kolem větve × opakování, délka v opakováních kůry po metru); aTree = ohebnost, fáze, poloměr, výška 0–1.
 * `rooted` = první větev je kmen stojící v zemi a má kořenové náběhy. */
export function woodMesh(kind: TreeKind, s: Skeleton, level: number, rooted = level < 2): TreeMeshData {
  const o = new Out(), L = WOOD[level], height = TREE_SHAPE[kind].height;
  s.branches.forEach((b, i) => { if (i === 0 || maxRadius(b) >= L.minR) tube(o, kind, b, L, height, i === 0 && rooted); });
  return o.data();
}
const maxRadius = (b: Branch): number => { let r = 0; for (let i = b.p.length > 8 ? 7 : 3; i < b.p.length; i += 4) r = Math.max(r, b.p[i]); return r; };

function tube(o: Out, kind: TreeKind, b: Branch, L: WoodLevel, height: number, trunk: boolean): void {
  const n = b.p.length / 4, keep: number[] = [];
  for (let i = 0; i < n; i++) if (i === 0 || i === n - 1 || (L.skip ? i % (L.skip + 1) === 0 : true)) if (!(L.minR && b.p[i * 4 + 3] < L.minR * 0.4 && i < n - 1)) keep.push(i);
  // pata kmene: kořenové náběhy potřebují hustší body, jen pod dalším bodem kmene, jinak by se nízký kmen přeložil
  const pts: number[] = [];
  if (trunk) for (const y of [-0.5, 0, 0.12, 0.3]) if (y < b.p[keep[1] * 4 + 1] - 0.02) pts.push(b.p[0], y, b.p[2], b.p[3]);
  for (const i of keep) if (!trunk || i > 0) pts.push(...b.p.slice(i * 4, i * 4 + 4));
  const m = pts.length / 4;
  if (m < 2) return;
  // zblízka má i tenký kmen dost stěn na kořenové náběhy
  const r0 = Math.max(pts[3], pts[7]), sides = trunk && !L.skip ? Math.max(18, L.sides(r0)) : L.sides(r0), wraps = Math.max(1, Math.round((r0 * 6.283) / 1.05));
  // tenký kmen nemá kořenové náběhy starého stromu: do země vchází skoro rovně
  const flare = 0.4 + 0.6 * Math.min(1, Math.max(0, (r0 - 0.1) / 0.2));
  // rám posouvaný po větvi, aby se kůra nekroutila
  let ux = 0, uy = 0, uz = 0, len = b.phase * 3, first = o.count;
  for (let i = 0; i < m; i++) {
    const a = Math.max(0, i - 1), c = Math.min(m - 1, i + 1);
    let tx = pts[c * 4] - pts[a * 4], ty = pts[c * 4 + 1] - pts[a * 4 + 1], tz = pts[c * 4 + 2] - pts[a * 4 + 2];
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl; ty /= tl; tz /= tl;
    if (i === 0) { if (Math.abs(ty) > 0.9) ux = 1; else uy = 1; }
    const d = ux * tx + uy * ty + uz * tz;
    ux -= tx * d; uy -= ty * d; uz -= tz * d;
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    const vx = ty * uz - tz * uy, vy = tz * ux - tx * uz, vz = tx * uy - ty * ux;
    const [x, y, z, r] = pts.slice(i * 4, i * 4 + 4);
    if (i) len += Math.hypot(x - pts[i * 4 - 4], y - pts[i * 4 - 3], z - pts[i * 4 - 2]);
    const out = Math.min(1, Math.hypot(x, z) / TREE_SHAPE[kind].radius), w = sway(kind, y, out);
    for (let k = 0; k <= sides; k++) {
      const q = (k / sides) * Math.PI * 2, cs = Math.cos(q), sn = Math.sin(q), nx = ux * cs + vx * sn, ny = uy * cs + vy * sn, nz = uz * cs + vz * sn;
      let R = r;
      if (trunk && y < 1.6) R *= 1 + Math.exp(-Math.max(0, y) / 0.32) * flare * (0.42 + 0.3 * Math.sin(q * 5 + b.phase * 6) + 0.16 * Math.sin(q * 3 + b.phase * 11));
      o.p.push(x + nx * R, y + ny * R, z + nz * R);
      o.n.push(nx, ny, nz);
      o.u.push((k / sides) * wraps, len);
      o.t.push(w, b.phase, r, Math.min(1, y / height));
    }
  }
  // líc ven: materiál kreslí jen přední stranu a v = t × u obíhá osu proti směru
  for (let i = 0; i < m - 1; i++) for (let k = 0; k < sides; k++) { const a = first + i * (sides + 1) + k, c = a + sides + 1; o.i.push(a, a + 1, c, a + 1, c + 1, c); }
}

interface TwigLevel { every: number; grow: number; cross: boolean; segments: (droop: number) => number }
const TWIG: TwigLevel[] = [
  { every: 1, grow: 1, cross: true, segments: (d) => (d > 0.8 ? 4 : d > 0.15 ? 2 : 1) },
  { every: 2, grow: 1.3, cross: false, segments: (d) => (d > 0.8 ? 2 : 1) },
  { every: 10, grow: 2.6, cross: false, segments: () => 1 },
];

/** Větvičky: uv = výřez atlasu; aTree = ohebnost, fáze, pořadí 0–1 (opad a řídnutí), 0 střed – 1 okraj koruny. */
export function twigMesh(kind: TreeKind, s: Skeleton, level: number): TreeMeshData {
  const o = new Out(), [cx, cy] = twigCell(kind);
  let L = TWIG[level];
  // řidší plot drží zastřiženou stěnu jen s většími větvičkami
  if (level === 1 && HEDGE_KINDS.includes(kind)) L = { ...L, grow: 1.5 };
  // krátké kartáče na hřbetu větví smrku jsou vidět jen zblízka
  const twigs = level ? s.twigs.filter((t) => !t.near) : s.twigs;
  twigs.forEach((t, i) => {
    if (i % L.every) return;
    const order = (i * 0.61803) % 1, roll = i * 2.39996;
    strip(o, kind, t, L, roll, order, cx, cy);
    if (L.cross) strip(o, kind, t, L, roll + Math.PI / 2, (order + 0.37) % 1, cx, cy);
  });
  return o.data();
}

function strip(o: Out, kind: TreeKind, t: Twig, L: TwigLevel, roll: number, order: number, cx: number, cy: number): void {
  // špička smrku nesmí s hrubší úrovní povyrůst
  const top = kind === 'smrk' && t.dy > 0.2 ? (TREE_SHAPE[kind].height + 0.42 - t.y) / t.dy : Infinity;
  const n = L.segments(t.droop), len = Math.min(t.len * L.grow, top), half = len * (t.droop > 0.8 && t.len > 2 ? 0.3 : kind === 'smrk' ? (L.cross ? 0.4 : 0.62) : 0.5), first = o.count;
  let { x, y, z, dx, dy, dz } = t;
  // osa napříč: vodorovná, otočená kolem větvičky
  let sx = -dz, sy = 0, sz = dx;
  const sl = Math.hypot(sx, sz);
  if (sl < 0.05) { sx = 1; sz = 0; } else { sx /= sl; sz /= sl; }
  const bx = dy * sz - dz * sy, by = dz * sx - dx * sz, bz = dx * sy - dy * sx, c = Math.cos(roll), q = Math.sin(roll);
  sx = sx * c + bx * q; sy = sy * c + by * q; sz = sz * c + bz * q;
  for (let i = 0; i <= n; i++) {
    const v = i / n, nx = sy * dz - sz * dy, ny = sz * dx - sx * dz, nz = sx * dy - sy * dx, out = Math.min(1, Math.hypot(x, z) / TREE_SHAPE[kind].radius);
    for (const e of [-1, 1]) {
      o.p.push(x + sx * half * e, y + sy * half * e, z + sz * half * e);
      o.n.push(nx, ny, nz);
      o.u.push((cx + 0.5 + e * 0.498) / TWIG_COLS, (cy + 0.002 + v * 0.996) / TWIG_ROWS);
      // špička se třepe víc než pata
      o.t.push(sway(kind, y, out) + v * (0.12 + t.droop * 0.25), (order * 7.3) % 1, order, t.out);
    }
    if (i === n) break;
    x += (dx * len) / n; y += (dy * len) / n; z += (dz * len) / n;
    dy -= (t.droop * 1.5) / n;
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l; dy /= l; dz /= l;
    // visící větvička nedosáhne na zem
    if (y < 1.1 && dy < 0 && TREE_SHAPE[kind].height > 5) dy *= 0.2;
  }
  for (let i = 0; i < n; i++) { const a = first + i * 2; o.i.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
}

export const LEVELS = 3, VARIANTS = 2;
export interface KindMeshes { kind: TreeKind; /** [varianta][úroveň] */ wood: TreeMeshData[][]; twig: TreeMeshData[][] }

export function buildKind(kind: TreeKind): KindMeshes {
  const wood: TreeMeshData[][] = [], twig: TreeMeshData[][] = [];
  for (let v = 0; v < VARIANTS; v++) {
    const s = HEDGE_KINDS.includes(kind) ? growHedge(kind, v) : growTree(kind, v), levels = Array.from({ length: LEVELS }, (_, l) => l);
    wood.push(levels.map((l) => woodMesh(kind, s, l)));
    twig.push(levels.map((l) => twigMesh(kind, s, l)));
  }
  return { kind, wood, twig };
}
