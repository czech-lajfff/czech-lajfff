// Průjezdy historických domů v Ultra: valená klenba, kamenný portál s klenákem a lucerna na řetězu.
// Doplněk leží těsně před stěnami a pod stropem ze základní sítě; otvor, kolize i ostatní úrovně zůstávají.
import * as THREE from 'three';
import { buildingStyle } from '../buildingGeometry';
import { facadeStyle } from '../facade';
import { inPassage, PASSAGE_EPS as EPS, PASSAGE_FIXTURE, PASSAGE_H, PASSAGE_PLASTER, type PassagePlan } from '../passageShape';
import type { BuildingInfo } from '../Buildings';
import { toneTable } from './houseTones';

type P2 = readonly [number, number];
type P3 = readonly [number, number, number];
/** druh povrchu v aGab.z (facadeShader.ts, `uVault`) */
export const PASSAGE_SURFACE = { plaster: -1, stone: -2, metal: -3, glass: -4 } as const;
/** vrchol klenby pod rovným stropem základní sítě; zakryje i její svítidlo */
const CROWN_DROP = 0.26;
const MIN_W = 1.5, MAX_W = 5.5, SEG = 12, STEP = 1.6;
/** kamenný portál: šířka ostění, vyložení před fasádu, přesah desky nad otvorem */
const JAMB = 0.3, OUT = 0.11, HEAD = 0.34;
/** omítnutý oblouk: líc těsně před zdí, šířka a vyložení rámu */
const FLUSH = 0.015, TRIM = 0.16, TRIM_OUT = 0.045;
/** Podélný náklon normály ve vrcholu klenby: světlo lamp normalizuje její vodorovnou složku a ta nesmí být nulová. */
export const CROWN_TILT = 0.04;

/** hladký kamenný, omítnutý v rovině průčelí s úzkým rámem, bosovaný z hrubých kvádrů */
type Portal = 'stone' | 'plaster' | 'rustic';
/** Ungelt podle fotografií: z Týnské ulice bosovaná brána, z Malé Štupartské omítnutý oblouk v rovině domu */
const KNOWN: ReadonlyMap<number, Portal> = new Map([[315625887, 'rustic'], [179183368, 'plaster']]);

/**
 * Průčelí nad branou z fotografie (Ungelt, Týnská ulice): v obou patrech trojdílné okno s kamenným rámem, dolní s římsou.
 * `out` = strana do ulice, `eave` = okap pod vrcholem štítu (m).
 */
const FRONTS: ReadonlyMap<number, { out: P2; eave: number }> = new Map([[315625887, { out: [-1, 0], eave: 1.25 }]]);

/** osa průjezdu: dvojice bodů na levé a pravé stěně, `y` = výška rovného stropu */
export interface VaultRow { l: P2; r: P2; yl: number; yr: number; s: number }
export interface Vault { rows: VaultRow[]; ends: { l: P2; r: P2; yl: number; yr: number; out: P2; wall: boolean }[] }

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Průjezd se dvěma podélnými stěnami a dvěma vjezdy. Křižovatky a kapsy s ostrůvky (null) si nechají rovný strop. */
export function planVault(floor: ArrayLike<number>[], walls: PassagePlan['walls'], covered: (x: number, z: number) => boolean = () => false): Vault | null {
  if (floor.length !== 1) return null;
  const p = floor[0], n = p.length / 2, at = (i: number): P2 => [p[(i % n) * 2], p[(i % n) * 2 + 1]];
  const same = (a: P2, b: ArrayLike<number>): boolean => Math.abs(a[0] - b[0]) < EPS * 10 && Math.abs(a[1] - b[1]) < EPS * 10;
  const side = Array.from({ length: n }, (_, i) => {
    const a = at(i), b = at(i + 1);
    for (const w of walls) { if (same(a, w.a) && same(b, w.b)) return [w.ay, w.by]; if (same(a, w.b) && same(b, w.a)) return [w.by, w.ay]; }
    return null;
  });
  const first = side.findIndex((s, i) => s && !side[(i + n - 1) % n]);
  if (first < 0) return null;
  // souvislé stěny po obvodu, mezi nimi vjezdy
  const chains: { p: P2; y: number }[][] = [];
  for (let k = 0; k < n; k++) {
    const i = (first + k) % n, s = side[i];
    if (!s) continue;
    if (!k || !side[(i + n - 1) % n]) chains.push([{ p: at(i), y: s[0] }]);
    chains[chains.length - 1].push({ p: at(i + 1), y: s[1] });
  }
  if (chains.length !== 2) return null;
  const along = (c: { p: P2; y: number }[]) => {
    const d = [0];
    for (let i = 1; i < c.length; i++) d.push(d[i - 1] + Math.hypot(c[i].p[0] - c[i - 1].p[0], c[i].p[1] - c[i - 1].p[1]));
    const len = d[d.length - 1];
    return { len, marks: d.map((v) => v / len), at: (t: number) => {
      let i = 1; while (i < d.length - 1 && d[i] < t * len) i++;
      const f = Math.min(1, Math.max(0, (t * len - d[i - 1]) / Math.max(1e-6, d[i] - d[i - 1]))), a = c[i - 1], b = c[i];
      return { p: [lerp(a.p[0], b.p[0], f), lerp(a.p[1], b.p[1], f)] as P2, y: lerp(a.y, b.y, f) };
    } };
  };
  const L = along(chains[0]), R = along([...chains[1]].reverse()), len = (L.len + R.len) / 2;
  if (Math.min(L.len, R.len) < 1 || Math.max(L.len, R.len) > Math.min(L.len, R.len) * 1.6 + 2) return null;
  const marks = [...L.marks, ...R.marks, ...Array.from({ length: Math.max(1, Math.ceil(len / STEP)) }, (_, i) => i * STEP / len).filter((t) => t < 1)].sort((a, b) => a - b);
  const rows: VaultRow[] = [];
  for (const t of marks) {
    if (rows.length && t * len - rows[rows.length - 1].s < 0.05) { if (t < 1 || rows.length < 2) continue; rows.pop(); }
    const a = L.at(t), b = R.at(t), w = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]);
    if (w < MIN_W || w > MAX_W) return null;
    rows.push({ l: a.p, r: b.p, yl: a.y, yr: b.y, s: t * len });
  }
  // rohy u vnitřní strany lomu: příčné řezy se nesmějí křížit
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i], dx = (b.l[0] + b.r[0] - a.l[0] - a.r[0]) / 2, dz = (b.l[1] + b.r[1] - a.l[1] - a.r[1]) / 2;
    if ((b.l[0] - a.l[0]) * dx + (b.l[1] - a.l[1]) * dz < -1e-6 || (b.r[0] - a.r[0]) * dx + (b.r[1] - a.r[1]) * dz < -1e-6) return null;
  }
  const end = (r: VaultRow, q: VaultRow) => {
    const dx = r.r[0] - r.l[0], dz = r.r[1] - r.l[1], w = Math.hypot(dx, dz), ax = (r.l[0] + r.r[0] - q.l[0] - q.r[0]) / 2, az = (r.l[1] + r.r[1] - q.l[1] - q.r[1]) / 2;
    const s = Math.sign(-dz * ax + dx * az) || 1, out: P2 = [-dz / w * s, dx / w * s];
    // za vjezdem může pokračovat průjezd sousedního domu: tam portál nepatří
    return { l: r.l, r: r.r, yl: r.yl, yr: r.yr, out, wall: !covered((r.l[0] + r.r[0]) / 2 + out[0] * 0.4, (r.l[1] + r.r[1]) / 2 + out[1] * 0.4) };
  };
  return { rows, ends: [end(rows[0], rows[1]), end(rows[rows.length - 1], rows[rows.length - 2])] };
}

/** oblouk v příčném řezu: podíl šířky 0–1 a pokles pod vrchol klenby (m) */
export function vaultArc(w: number): { f: number; drop: number; nx: number; ny: number }[] {
  const rise = Math.min(1.45, w * 0.46), half = w / 2;
  return Array.from({ length: SEG + 1 }, (_, i) => {
    const a = Math.PI * i / SEG, c = Math.cos(a), s = Math.sin(a), nx = c / half, ny = -s / rise, l = Math.hypot(nx, ny);
    return { f: (1 - c) / 2, drop: rise * (1 - s), nx: nx / l, ny: ny / l };
  });
}

export class Mesh {
  readonly pos: number[] = []; readonly nor: number[] = []; readonly col: number[] = []; readonly fac: number[] = []; readonly gab: number[] = []; readonly index: number[] = [];
  private readonly c = new THREE.Color(); private kind: number = PASSAGE_SURFACE.plaster; private code: readonly [number, number] = PASSAGE_PLASTER;
  paint(color: THREE.ColorRepresentation, kind: number, k = 1, code = PASSAGE_PLASTER): void { this.c.set(color).multiplyScalar(k); this.kind = kind; this.code = code; }
  vert(p: P3, n: P3, u: number, v: number): number {
    this.pos.push(...p); this.nor.push(...n); this.col.push(this.c.r, this.c.g, this.c.b);
    this.fac.push(...this.code, 0, 0); this.gab.push(u, v, this.kind, 0);
    return this.pos.length / 3 - 1;
  }
  /** trojúhelník otočený lícem ke své normále */
  tri(a: number, b: number, c: number): void {
    const P = this.pos, N = this.nor, d = (i: number, j: number, k: number) => P[i * 3 + k] - P[j * 3 + k];
    const x = d(b, a, 1) * d(c, a, 2) - d(b, a, 2) * d(c, a, 1), y = d(b, a, 2) * d(c, a, 0) - d(b, a, 0) * d(c, a, 2), z = d(b, a, 0) * d(c, a, 1) - d(b, a, 1) * d(c, a, 0);
    if (x * x + y * y + z * z < 1e-12) return;
    if (x * N[a * 3] + y * N[a * 3 + 1] + z * N[a * 3 + 2] < 0) this.index.push(a, c, b); else this.index.push(a, b, c);
  }
  quad(q: readonly [P3, P3, P3, P3], n: P3, uv: readonly [P2, P2, P2, P2]): void {
    const i = q.map((p, k) => this.vert(p, n, ...uv[k]));
    this.tri(i[0], i[1], i[2]); this.tri(i[0], i[2], i[3]);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), put = (name: string, a: number[], s: number) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, s));
    put('position', this.pos, 3); put('normal', this.nor, 3); put('color', this.col, 3); put('aFac', this.fac, 4); put('aGab', this.gab, 4);
    put('aGabEnds', new Array<number>(this.pos.length).fill(0), 3);
    g.setIndex(this.index);
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

export const STONE = '#9a9080', PLASTER = '#d8d2c3';
const SANDSTONE = '#6f665a', IRON = '#26241f', GLASS = '#d9b98a', FRAME = '#5d5247', WOOD = '#5a3a26', PANE = '#1d2226';

function addVault(m: Mesh, v: Vault): void {
  m.paint(PLASTER, PASSAGE_SURFACE.plaster);
  let prev: number[] | null = null;
  for (const { l, r, yl, yr, s } of v.rows) {
    const dx = r[0] - l[0], dz = r[1] - l[1], w = Math.hypot(dx, dz), arc = vaultArc(w);
    let u = 0, last: P2 | null = null;
    const tilt = Math.hypot(1, CROWN_TILT), tx = -dz / w * CROWN_TILT / tilt, tz = dx / w * CROWN_TILT / tilt;
    const row = arc.map(({ f, drop, nx, ny }) => {
      const y = lerp(yl, yr, f) - CROWN_DROP - drop, q: P2 = [f * w, y];
      if (last) u += Math.hypot(q[0] - last[0], q[1] - last[1]);
      last = q;
      return m.vert([l[0] + dx * f, y, l[1] + dz * f], [dx / w * nx / tilt + tx, ny / tilt, dz / w * nx / tilt + tz], u, s);
    });
    // omítnuté stěny pod patou klenby těsně před základní sítí
    const wall = ([0, SEG] as const).map((k) => {
      const f = k ? 1 - 0.015 / w : 0.015 / w, ceil = k ? yr : yl, n: P3 = [dx / w * (k ? -1 : 1), 0, dz / w * (k ? -1 : 1)], x = l[0] + dx * f, z = l[1] + dz * f, foot = ceil - PASSAGE_H;
      return [m.vert([x, foot - 0.3, z], n, s, -0.3), m.vert([x, ceil - CROWN_DROP - arc[k].drop, z], n, s, PASSAGE_H - CROWN_DROP - arc[k].drop)];
    }).flat();
    const now = [...row, ...wall];
    if (prev) {
      for (let k = 0; k < SEG; k++) { m.tri(prev[k], now[k], now[k + 1]); m.tri(prev[k], now[k + 1], prev[k + 1]); }
      for (const k of [SEG + 1, SEG + 3]) { m.tri(prev[k], now[k], now[k + 1]); m.tri(prev[k], now[k + 1], prev[k + 1]); }
    }
    prev = now;
  }
}

/** čelo klenby a kamenný portál; `wall` = vjezd do ulice nebo dvora, jinak jen čelo mezi dvěma průjezdy */
function addPortal(m: Mesh, e: Vault['ends'][number], kind: Portal, house: THREE.ColorRepresentation): void {
  if (e.wall && kind === 'plaster') { addFlushArch(m, e, house); return; }
  const { l, r, yl, yr, out } = e, dx = r[0] - l[0], dz = r[1] - l[1], w = Math.hypot(dx, dz), ex = dx / w, ez = dz / w, arc = vaultArc(w);
  const d = e.wall ? OUT : 0, n: P3 = [out[0], 0, out[1]];
  const ceil = (u: number): number => lerp(yl, yr, Math.min(1, Math.max(0, u / w))), P = (u: number, y: number, o: number): P3 => [l[0] + ex * u + out[0] * o, y, l[1] + ez * u + out[1] * o];
  const smooth = !e.wall, rustic = e.wall && kind === 'rustic', side = rustic ? 0.42 : JAMB;
  m.paint(smooth ? PLASTER : rustic ? SANDSTONE : STONE, smooth ? PASSAGE_SURFACE.plaster : PASSAGE_SURFACE.stone, rustic ? 0.55 : 1);
  const face = (u0: number, a0: number, b0: number, u1: number, a1: number, b1: number, o: number) => m.quad([P(u0, a0, o), P(u1, a1, o), P(u1, b1, o), P(u0, b0, o)], n,
    [[u0, a0 - ceil(u0)], [u1, a1 - ceil(u1)], [u1, b1 - ceil(u1)], [u0, b0 - ceil(u0)]]);
  const top = rustic ? 0.52 : HEAD, head = e.wall ? top : 0, pts = arc.map(({ f, drop, nx, ny }) => ({ u: f * w, y: ceil(f * w) - CROWN_DROP - drop, nx, ny }));
  for (let k = 0; k < SEG; k++) {
    const a = pts[k], b = pts[k + 1];
    face(a.u, a.y, ceil(a.u) + head, b.u, b.y, ceil(b.u) + head, d);
    if (d) { // podhled oblouku od líce portálu ke klenbě
      const na: P3 = [ex * a.nx, a.ny, ez * a.nx], nb: P3 = [ex * b.nx, b.ny, ez * b.nx];
      const i = [m.vert(P(a.u, a.y, 0), na, a.u, 0), m.vert(P(b.u, b.y, 0), nb, b.u, 0), m.vert(P(b.u, b.y, d), nb, b.u, d), m.vert(P(a.u, a.y, d), na, a.u, d)];
      m.tri(i[0], i[1], i[2]); m.tri(i[0], i[2], i[3]);
    }
  }
  if (!e.wall) return;
  const box = (u0: number, u1: number, y0: number, y1: number, o: number) => {
    const c0 = ceil(u0), c1 = ceil(u1);
    face(u0, c0 + y0, c0 + y1, u1, c1 + y0, c1 + y1, o);
    for (const [u, c, s] of [[u0, c0, -1], [u1, c1, 1]] as const) m.quad([P(u, c + y0, 0), P(u, c + y0, o), P(u, c + y1, o), P(u, c + y1, 0)], [ex * s, 0, ez * s], [[0, y0], [o, y0], [o, y1], [0, y1]]);
    for (const [y, s] of [[y0, -1], [y1, 1]] as const) m.quad([P(u0, c0 + y, 0), P(u1, c1 + y, 0), P(u1, c1 + y, o), P(u0, c0 + y, o)], [0, s, 0], [[u0, 0], [u1, 0], [u1, o], [u0, o]]);
  };
  const spring = pts[0].y - ceil(0), low = -PASSAGE_H - 0.3;
  for (const u0 of [-side, w]) {
    const u1 = u0 + side, a = u0 < 0 ? 0.03 : 0, b = 0.03 - a;
    box(u0, u1, low, top, d);
    if (!rustic) {
      box(u0 - a, u1 + b, spring - 0.16, spring, d + 0.05); // patka oblouku
      box(u0 - a, u1 + b, low, -PASSAGE_H + 0.42, d + 0.05); // sokl
    }
  }
  if (rustic) addBlocks(m, P, ceil, box, w, side, top, spring, d, n);
  m.paint(rustic ? SANDSTONE : STONE, PASSAGE_SURFACE.stone);
  box(-side - 0.08, w + side + 0.08, top, top + 0.13, d + 0.1); // římsa
  // nárazníky u paty ostění
  m.paint(SANDSTONE, PASSAGE_SURFACE.stone, 1.2);
  for (const u of [-0.1, w + 0.1]) addGuard(m, P(u, ceil(u) - PASSAGE_H, d + 0.06));
  if (rustic) return;
  m.paint(STONE, PASSAGE_SURFACE.stone);
  // klenák
  const c = w / 2, y0 = -CROWN_DROP - 0.03, o = d + 0.07, K = (u: number, y: number, q: number) => P(c + u, ceil(c) + y, q);
  m.quad([K(-0.13, y0, o), K(0.13, y0, o), K(0.2, HEAD, o), K(-0.2, HEAD, o)], n, [[0, 0], [0.26, 0], [0.33, 0.6], [-0.07, 0.6]]);
  for (const s of [-1, 1]) m.quad([K(0.13 * s, y0, d), K(0.13 * s, y0, o), K(0.2 * s, HEAD, o), K(0.2 * s, HEAD, d)], [ex * s, 0, ez * s], [[0, 0], [0.07, 0], [0.07, 0.6], [0, 0.6]]);
  m.quad([K(-0.13, y0, d), K(0.13, y0, d), K(0.13, y0, o), K(-0.13, y0, o)], [0, -1, 0], [[0, 0], [0.26, 0], [0.26, 0.07], [0, 0.07]]);
}

/** Omítnutý vjezd v rovině průčelí: výplň nad obloukem v barvě domu, úzký rám kolem otvoru a malý klenák. */
function addFlushArch(m: Mesh, { l, r, yl, yr, out }: Vault['ends'][number], house: THREE.ColorRepresentation): void {
  const dx = r[0] - l[0], dz = r[1] - l[1], w = Math.hypot(dx, dz), ex = dx / w, ez = dz / w, n: P3 = [out[0], 0, out[1]];
  const ceil = (u: number): number => lerp(yl, yr, Math.min(1, Math.max(0, u / w))), P = ([u, y]: P2, o: number): P3 => [l[0] + ex * u + out[0] * o, y, l[1] + ez * u + out[1] * o];
  const inner: P2[] = [], outer: P2[] = [], low = -PASSAGE_H - 0.3;
  inner.push([0, yl + low]); outer.push([-TRIM, yl + low]);
  for (const { f, drop, nx, ny } of vaultArc(w)) {
    const u = f * w, y = ceil(u) - CROWN_DROP - drop;
    inner.push([u, y]); outer.push([u - nx * TRIM, y - ny * TRIM]);
  }
  inner.push([w, yr + low]); outer.push([w + TRIM, yr + low]);
  const flat = (q: readonly P2[], o: number) => { const [a, b, c, d] = q; m.quad([P(a, o), P(b, o), P(c, o), P(d, o)], n, [a, b, c, d]); };
  const side = (a: P2, b: P2, o0: number, o1: number, sign: number) => {
    const c = b[0] - a[0], y = b[1] - a[1], k = Math.hypot(c, y); if (k < 1e-6) return;
    // obrys jde zleva přes vrchol doprava, ven z otvoru je vlevo od směru
    m.quad([P(a, o0), P(b, o0), P(b, o1), P(a, o1)], [-y / k * sign * ex, c / k * sign, -y / k * sign * ez], [[0, o0], [k, o0], [k, o1], [0, o1]]);
  };
  for (let i = 1; i < inner.length; i++) {
    const a = inner[i - 1], b = inner[i];
    m.paint(house, PASSAGE_SURFACE.plaster);
    if (i > 1 && i < inner.length - 1) flat([a, b, [b[0], ceil(b[0]) + 0.02], [a[0], ceil(a[0]) + 0.02]], FLUSH);
    m.paint(house, PASSAGE_SURFACE.plaster, 0.88);
    flat([a, b, outer[i], outer[i - 1]], TRIM_OUT);
    side(a, b, 0, TRIM_OUT, -1);
    side(outer[i - 1], outer[i], 0, TRIM_OUT, 1);
  }
  const c = w / 2, top = ceil(c), y0 = top - CROWN_DROP - 0.03, y1 = top - 0.01, o = TRIM_OUT + 0.05;
  const key: P2[] = [[c - 0.1, y0], [c - 0.14, y1], [c + 0.14, y1], [c + 0.1, y0]];
  flat(key, o);
  key.forEach((a, i) => side(a, key[(i + 1) % 4], TRIM_OUT, o, 1));
}

/** Pole omítky v barvě domu přes jednoosé průčelí nad branou a na něm dvě široká trojdílná okna s kamenným rámem. */
function addFront(m: Mesh, { l, r, yl, yr, out }: Vault['ends'][number], eave: number, house: THREE.ColorRepresentation): void {
  const dx = r[0] - l[0], dz = r[1] - l[1], w = Math.hypot(dx, dz), ex = dx / w, ez = dz / w, n: P3 = [out[0], 0, out[1]], mx = (l[0] + r[0]) / 2, mz = (l[1] + r[1]) / 2;
  const P = (u: number, y: number, o: number): P3 => [mx + ex * u + out[0] * o, y, mz + ez * u + out[1] * o];
  const face = (u0: number, u1: number, y0: number, y1: number, o: number) => m.quad([P(u0, y0, o), P(u1, y0, o), P(u1, y1, o), P(u0, y1, o)], n, [[u0, y0], [u1, y0], [u1, y1], [u0, y1]]);
  const BACK = 0.03, box = (u0: number, u1: number, y0: number, y1: number, o: number) => {
    face(u0, u1, y0, y1, o);
    for (const [u, s] of [[u0, -1], [u1, 1]] as const) m.quad([P(u, y0, BACK), P(u, y0, o), P(u, y1, o), P(u, y1, BACK)], [ex * s, 0, ez * s], [[0, y0], [o, y0], [o, y1], [0, y1]]);
    for (const [y, s] of [[y0, -1], [y1, 1]] as const) m.quad([P(u0, y, BACK), P(u1, y, BACK), P(u1, y, o), P(u0, y, o)], [0, s, 0], [[u0, 0], [u1, 0], [u1, o], [u0, o]]);
  };
  const ceil = Math.max(yl, yr), half = w / 2 + 0.19;
  m.paint(house, PASSAGE_SURFACE.plaster);
  face(-half, half, Math.min(yl, yr) + 0.5, eave - 0.04, BACK);
  const W = 1.12, SIDE = 0.17, POST = 0.075, light = (2 * (W - SIDE) - 4 * POST) / 3;
  for (const [y0, y1, cornice] of [[ceil + 1.15, ceil + 3.15, true], [eave - 2.75, eave - 1.0, false]] as const) {
    for (let i = 0; i < 3; i++) {
      const u0 = SIDE - W + i * (light + 2 * POST), u1 = u0 + light, a = y0 + SIDE, b = y1 - SIDE, cross = a + (b - a) * 0.62, c = (u0 + u1) / 2;
      m.paint(WOOD, PASSAGE_SURFACE.metal);
      face(u0, u1, a, b, 0.045);
      m.paint(PANE, PASSAGE_SURFACE.glass);
      for (const [p, q] of [[u0 + 0.05, c - 0.025], [c + 0.025, u1 - 0.05]]) { face(p, q, a + 0.05, cross - 0.03, 0.06); face(p, q, cross + 0.03, b - 0.05, 0.06); }
    }
    m.paint(FRAME, PASSAGE_SURFACE.stone);
    for (const u of [-W, W - SIDE]) box(u, u + SIDE, y0, y1, 0.13);
    for (const s of [-1, 1]) box(s * (light / 2 + POST) - POST, s * (light / 2 + POST) + POST, y0 + SIDE, y1 - SIDE, 0.12);
    box(SIDE - W, W - SIDE, y1 - SIDE, y1, 0.13);
    box(SIDE - W, W - SIDE, y0, y0 + SIDE, 0.13);
    if (cornice) { box(-W - 0.1, W + 0.1, y1, y1 + 0.11, 0.24); box(-W - 0.14, W + 0.14, y0 - 0.1, y0, 0.22); }
  }
}

/** bosáž: kvádry ostění střídavě dlouhé a krátké a klenáky, které se rozbíhají od středu oblouku */
function addBlocks(m: Mesh, P: (u: number, y: number, o: number) => P3, ceil: (u: number) => number, box: (u0: number, u1: number, y0: number, y1: number, o: number) => void,
  w: number, side: number, top: number, spring: number, d: number, n: P3): void {
  const GAP = 0.034, rows = Math.max(3, Math.round((spring + PASSAGE_H) / 0.46)), rh = (spring + PASSAGE_H) / rows, rough = (i: number) => 0.055 * Math.abs(Math.sin(i * 7.31 + 1.7)), tone = (i: number) => m.paint(SANDSTONE, PASSAGE_SURFACE.stone, 0.88 + 0.26 * (Math.sin(i * 12.9898) * 43758.5453 % 1 + 1) / 2);
  for (const u0 of [-side, w]) for (let i = 0; i < rows; i++) {
    const cut = i % 2 ? 0.15 : 0, a = u0 < 0 ? cut : GAP * 0.5, b = u0 < 0 ? GAP * 0.5 : cut;
    tone(i + (u0 < 0 ? 0 : 40));
    box(u0 + a, u0 + side - b, i * rh - PASSAGE_H + GAP, (i + 1) * rh - PASSAGE_H, d + 0.07 + rough(i + (u0 < 0 ? 0 : 40)));
  }
  // klenáky: vnitřní hrana na oblouku, vnější na obdélném rámu portálu
  const N = 9, half = w / 2, rise = -CROWN_DROP - spring, U = half + side, H = top - spring;
  const inner = (t: number): P2 => [-Math.cos(t) * (half + 0.01), Math.sin(t) * (rise + 0.01)];
  const outer = (t: number): P2 => { const x = -Math.cos(t) * half, y = Math.sin(t) * rise, k = Math.min(U / Math.max(1e-6, Math.abs(x)), H / Math.max(1e-6, y)); return [x * k, y * k]; };
  const corner = Math.atan2(H / rise, U / half);
  for (let i = 0; i < N; i++) {
    const t0 = Math.PI * i / N + 0.014, t1 = Math.PI * (i + 1) / N - 0.014, o = d + 0.08 + rough(i + 90), tm = (t0 + t1) / 2;
    const rim: P2[] = [inner(t0), inner(tm), inner(t1), outer(t1)];
    for (const c of [Math.PI - corner, corner]) if (c > t0 && c < t1) rim.push(outer(c));
    rim.push(outer(t0));
    tone(i + 90);
    const at = ([x, y]: P2, q: number): P3 => { const u = half + x; return P(u, ceil(u) + spring + y, q); };
    const f = rim.map((q) => m.vert(at(q, o), n, q[0], q[1]));
    // hvězda ze středu: obrys s oblou vnitřní hranou není konvexní
    const mid: P2 = [(inner(tm)[0] + outer(tm)[0]) / 2, (inner(tm)[1] + outer(tm)[1]) / 2], c = m.vert(at(mid, o), n, mid[0], mid[1]);
    for (let k = 0; k < rim.length; k++) {
      const a = rim[k], b = rim[(k + 1) % rim.length];
      m.tri(c, f[k], f[(k + 1) % rim.length]);
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 1e-4) continue;
      let nx = (b[1] - a[1]) / l, ny = -(b[0] - a[0]) / l;
      if (((a[0] + b[0]) / 2 - mid[0]) * nx + ((a[1] + b[1]) / 2 - mid[1]) * ny < 0) { nx = -nx; ny = -ny; }
      const p0 = P(0, 0, 0), p1 = P(1, 0, 0);
      m.quad([at(a, d), at(b, d), at(b, o), at(a, o)], [(p1[0] - p0[0]) * nx, ny, (p1[2] - p0[2]) * nx], [[0, 0], [l, 0], [l, 0.08], [0, 0.08]]);
    }
  }
}

/** nízký kamenný nárazník, který chránil roh před koly vozů */
function addGuard(m: Mesh, [x, y, z]: P3): void {
  const N = 8, rings = [[0.17, -0.3], [0.16, 0.16], [0.11, 0.38], [0.02, 0.46]] as const;
  for (let j = 0; j + 1 < rings.length; j++) for (let i = 0; i < N; i++) {
    const [r0, y0] = rings[j], [r1, y1] = rings[j + 1], a = i / N * Math.PI * 2, b = (i + 1) / N * Math.PI * 2, t = (r0 - r1) / (y1 - y0), l = Math.hypot(1, t);
    const q = (r: number, k: number, h: number) => m.vert([x + Math.cos(k) * r, y + h, z + Math.sin(k) * r], [Math.cos(k) / l, t / l, Math.sin(k) / l], k * 0.16, h);
    const v = [q(r0, a, y0), q(r0, b, y0), q(r1, b, y1), q(r1, a, y1)];
    m.tri(v[0], v[1], v[2]); m.tri(v[0], v[2], v[3]);
  }
}

/** šestiboká lucerna zavěšená pod klenbou; `y` = zem pod ní */
export function addLantern(m: Mesh, x: number, z: number, y: number, crown: number): void {
  const N = 6, top = Math.min(crown - 0.3, y + 3.0);
  const ring = (r0: number, y0: number, r1: number, y1: number) => {
    for (let i = 0; i < N; i++) {
      const a = i / N * Math.PI * 2, b = (i + 1) / N * Math.PI * 2, c = (a + b) / 2, h = Math.max(1e-3, Math.abs(y1 - y0)), t = (r0 - r1) / h, l = Math.hypot(1, t);
      const q = (r: number, k: number, yy: number): P3 => [x + Math.cos(k) * r, yy, z + Math.sin(k) * r];
      m.quad([q(r0, a, y0), q(r0, b, y0), q(r1, b, y1), q(r1, a, y1)], [Math.cos(c) / l, t / l * Math.sign(y1 - y0), Math.sin(c) / l], [[0, 0], [r0, 0], [r1, h], [0, h]]);
    }
  };
  m.paint(IRON, PASSAGE_SURFACE.metal);
  ring(0.012, top, 0.012, crown + 0.03);
  ring(0.17, top - 0.13, 0.03, top);
  ring(0.17, top - 0.16, 0.17, top - 0.13);
  ring(0.1, top - 0.47, 0.12, top - 0.44);
  m.paint(GLASS, PASSAGE_SURFACE.metal, 1, PASSAGE_FIXTURE);
  ring(0.11, top - 0.44, 0.15, top - 0.16);
  for (let i = 0; i < N; i++) { // dno
    const a = i / N * Math.PI * 2, b = (i + 1) / N * Math.PI * 2, n: P3 = [0, -1, 0], q = (k: number): P3 => [x + Math.cos(k) * 0.1, top - 0.47, z + Math.sin(k) * 0.1];
    m.tri(m.vert([x, top - 0.47, z], n, 0, 0), m.vert(q(a), n, 0, 0), m.vert(q(b), n, 0, 0));
  }
}

/** výška vrcholu klenby nad bodem uvnitř průjezdu */
function crownAt(v: Vault, x: number, z: number): number {
  let best = Infinity, y = 0;
  const mid = (r: VaultRow): P3 => [(r.l[0] + r.r[0]) / 2, (r.yl + r.yr) / 2 - CROWN_DROP, (r.l[1] + r.r[1]) / 2];
  for (let i = 1; i < v.rows.length; i++) {
    const a = mid(v.rows[i - 1]), b = mid(v.rows[i]), dx = b[0] - a[0], dz = b[2] - a[2];
    const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[2]) * dz) / Math.max(1e-9, dx * dx + dz * dz))), d = Math.hypot(a[0] + dx * t - x, a[2] + dz * t - z);
    if (d < best) { best = d; y = lerp(a[1], b[1], t); }
  }
  return y;
}

/** Klenby a portály průjezdů jedné dlaždice. */
export function addPassages(m: Mesh, infos: readonly BuildingInfo[]): void {
  const plans = infos.flatMap((b) => b.passage ? [b.passage] : []);
  for (const b of infos) {
    const plan = b.passage;
    if (!plan || plan.plain || !historical(b)) continue;
    for (const floor of plan.floors) {
      const v = planVault(floor, plan.walls, (x, z) => plans.some((p) => inPassage(p, x, z)));
      if (!v || v.rows.some((r) => Math.max(r.yl, r.yr) + 0.6 > b.top)) continue;
      addVault(m, v);
      for (const e of v.ends) addPortal(m, e, portalOf(b), houseColor(b));
      const front = FRONTS.get(b.rec.id), street = front && v.ends.find((e) => e.wall && e.out[0] * front.out[0] + e.out[1] * front.out[1] > 0.7);
      if (front && street && b.top - front.eave > Math.max(street.yl, street.yr) + 6) addFront(m, street, b.top - front.eave, houseColor(b));
      for (const l of plan.lights) if (inPassage({ ...plan, floors: [floor] }, l.x, l.z)) addLantern(m, l.x, l.z, l.y, crownAt(v, l.x, l.z));
    }
  }
}

/** Jen průjezdy v jedné geometrii; null = žádný vhodný. */
export function passageVaults(infos: readonly BuildingInfo[]): THREE.BufferGeometry | null {
  const m = new Mesh();
  addPassages(m, infos);
  return m.index.length ? m.build() : null;
}

/** zděný dům se zdobeným průčelím; panelové a kancelářské domy si nechají rovný průjezd */
export function historical({ rec }: BuildingInfo): boolean {
  return facadeStyle(rec, rec.roof ?? 'gabled') > 0 || (Math.hypot(rec.p[0], rec.p[1]) < 900 && rec.h < 30 && !/office|commercial|retail|industrial|garage/.test(rec.t ?? ''));
}

/** barva omítky domu tak, jak ji kreslí Ultra (houseTones.ts) */
export function houseColor({ rec }: BuildingInfo): THREE.Color {
  const c = new THREE.Color(buildingStyle(rec).facade), byte = (v: number) => Math.round(v * 255), tone = toneTable.get(byte(c.r) << 16 | byte(c.g) << 8 | byte(c.b));
  return tone === undefined ? c : c.setRGB((tone >> 16) / 255, (tone >> 8 & 255) / 255, (tone & 255) / 255);
}

/** Doložené brány, jinak bosáž u domů s bosovaným přízemím; ostatní mají portál kamenný, nebo omítnutý v rovině průčelí. */
function portalOf({ rec }: BuildingInfo): Portal {
  return KNOWN.get(rec.id) ?? (facadeStyle(rec, rec.roof ?? 'gabled') === 2 ? 'rustic' : rec.id % 2 ? 'stone' : 'plaster');
}
