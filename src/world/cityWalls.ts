// Hradební zdi (OSM barrier=city_wall: Hladová zeď, barokní bašty): tenké a dlouhé obrysy na svahu. Budova má vodorovnou
// korunu ve výšce nejvyššího terénu pod obrysem, u zdi dlouhé stovky metrů by to byl blok vysoký desítky metrů. Zeď se
// proto dělí na krátké úseky a její koruna kopíruje terén. Dělení a výšky sdílí geometrie (LOD0 i bloky) a kolize.

/** typ budovy v datech světa (tools/build-world.mjs) */
export const CITY_WALL = 'city_wall';
export const isCityWall = (b: { t?: string }): boolean => b.t === CITY_WALL;

export type HeightFn = (x: number, z: number) => number;

/** nejdelší úsek zdi (m): zblízka a v blocích na dálku */
export const WALL_STEP = 6, WALL_STEP_LOD = 24;
/** průchod pěšiny zdí: půlka šířky a výška nad terénem */
export const PASSAGE_HALF = 1.6, PASSAGE_H = 2.8;
/** okolí, ze kterého se bere terén pod zdí (tloušťka zdi a pata svahu za ní) */
const NEAR = 3;
/** nejmenší výška koruny nad terénem na vyšší straně: hradba drží val, z jeho strany zbývá poprseň */
const PARAPET = 1;

/** koruna zdi: výška `h` od paty na nižší straně, na straně valu aspoň poprseň */
export function wallTop(height: HeightFn, x: number, z: number, h: number): number {
  let lo = Infinity, hi = -Infinity;
  for (const [dx, dz] of [[0, 0], [NEAR, 0], [-NEAR, 0], [0, NEAR], [0, -NEAR]]) {
    const y = height(x + dx, z + dz);
    if (y < lo) lo = y;
    if (y > hi) hi = y;
  }
  return Math.max(lo + h, hi + PARAPET);
}

/**
 * Parametry 0…1 dělení hrany půlením, dokud je úsek delší než `step`. Body závisí jen na hraně, proto na sebe stěny
 * a koruna (`splitTriangle`) navazují bez spár.
 */
export function edgeParams(len: number, step: number): number[] {
  let n = 1;
  while (len / n > step) n *= 2;
  return Array.from({ length: n + 1 }, (_, i) => i / n);
}

/** trojúhelník koruny půlený přes nejdelší hranu, dokud má hranu delší než `step`; `out` = [x, z] × 3 za sebou */
export function splitTriangle(t: number[], step: number, out: number[][] = []): number[][] {
  const len = (i: number, j: number) => Math.hypot(t[j * 2] - t[i * 2], t[j * 2 + 1] - t[i * 2 + 1]);
  const l = [len(0, 1), len(1, 2), len(2, 0)];
  const i = l[0] >= l[1] && l[0] >= l[2] ? 0 : l[1] >= l[2] ? 1 : 2;
  if (l[i] <= step) { out.push(t); return out; }
  const j = (i + 1) % 3, k = (i + 2) % 3;
  const a = [t[i * 2], t[i * 2 + 1]], b = [t[j * 2], t[j * 2 + 1]], c = [t[k * 2], t[k * 2 + 1]];
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  splitTriangle([...a, ...m, ...c], step, out);
  return splitTriangle([...m, ...b, ...c], step, out);
}

export interface WallPassage {
  /** hrany obrysu na obou lících a poloha osy průchodu na nich (m od začátku hrany) */
  edges: [number, number]; at: [number, number];
}

/** průchody zdí: dvojice po sobě jdoucích průsečíků osy pěšiny s obrysem */
export function wallPassages(ring: ArrayLike<number>, lines: ArrayLike<number>[]): WallPassage[] {
  const out: WallPassage[] = [];
  const n = ring.length / 2;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, ring[i * 2]); x1 = Math.max(x1, ring[i * 2]); z0 = Math.min(z0, ring[i * 2 + 1]); z1 = Math.max(z1, ring[i * 2 + 1]); }
  for (const p of lines) {
    const hits: { s: number; edge: number; at: number }[] = [];
    for (let k = 0; k + 3 < p.length; k += 2) {
      const cx = p[k], cz = p[k + 1], dx = p[k + 2] - cx, dz = p[k + 3] - cz;
      if (Math.min(cx, cx + dx) > x1 || Math.max(cx, cx + dx) < x0 || Math.min(cz, cz + dz) > z1 || Math.max(cz, cz + dz) < z0) continue;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, ax = ring[i * 2], az = ring[i * 2 + 1], ex = ring[j * 2] - ax, ez = ring[j * 2 + 1] - az;
        const r = ex * dz - ez * dx;
        if (Math.abs(r) < 1e-9) continue;
        const t = ((cx - ax) * dz - (cz - az) * dx) / r, u = ((cx - ax) * ez - (cz - az) * ex) / r;
        if (t >= 0 && t < 1 && u >= 0 && u < 1) hits.push({ s: k / 2 + u, edge: i, at: t * Math.hypot(ex, ez) });
      }
    }
    hits.sort((a, b) => a.s - b.s);
    for (let i = 0; i + 1 < hits.length; i += 2) out.push({ edges: [hits[i].edge, hits[i + 1].edge], at: [hits[i].at, hits[i + 1].at] });
  }
  return out;
}

export interface WallOpening {
  /** otvor na obou lících: hrana obrysu, rozsah na ní (m) */
  faces: { edge: number; s0: number; s1: number }[];
  /** půdorys otvoru po obvodu: první líc a, b, druhý líc naproti b, naproti a */
  quad: number[];
  /** pata ostění a výška klenáku */
  y0: number; y: number;
}

/** otvory ve zdi pro pěšiny `lines`; sdílí je geometrie (ostění) a kolize (mezery a boky) */
export function wallOpenings(p: ArrayLike<number>, h: number, height: HeightFn, lines: ArrayLike<number>[]): WallOpening[] {
  const n = p.length / 2;
  return wallPassages(p, lines).map((w) => {
    const f = w.edges.map((e, k) => {
      const j = (e + 1) % n, ax = p[e * 2], az = p[e * 2 + 1], dx = p[j * 2] - ax, dz = p[j * 2 + 1] - az, len = Math.hypot(dx, dz);
      const s0 = Math.max(0, w.at[k] - PASSAGE_HALF), s1 = Math.min(len, w.at[k] + PASSAGE_HALF);
      const at = (s: number) => [ax + (dx * s) / len, az + (dz * s) / len];
      return { edge: e, s0, s1, a: at(s0), b: at(s1), mid: at(w.at[k]) };
    });
    const [q, r] = f;
    // protilehlé líce běží po obrysu opačně: začátek otvoru na jednom je naproti konci na druhém
    const same = (q.b[0] - q.a[0]) * (r.b[0] - r.a[0]) + (q.b[1] - q.a[1]) * (r.b[1] - r.a[1]) > 0;
    const quad = [...q.a, ...q.b, ...(same ? r.b : r.a), ...(same ? r.a : r.b)];
    const g = f.map((x) => height(x.mid[0], x.mid[1]));
    // klenák pod korunou, i když zeď drží val a z jeho strany zbývá jen poprseň
    const crown = Math.min(...[0, 2, 4, 6].map((o) => wallTop(height, quad[o], quad[o + 1], h)));
    return { faces: f.map(({ edge, s0, s1 }) => ({ edge, s0, s1 })), quad, y0: Math.min(...g) - 3, y: Math.min(Math.max(...g) + PASSAGE_H, crown - 0.2) };
  });
}

/** úseky hrany pro kolizi: krátké kusy s vlastní patou a korunou */
export function wallPieces(height: HeightFn, ax: number, az: number, bx: number, bz: number, h: number): { ax: number; az: number; bx: number; bz: number; base: number; top: number }[] {
  const ts = edgeParams(Math.hypot(bx - ax, bz - az), WALL_STEP);
  const pts = ts.map((t) => { const x = ax + (bx - ax) * t, z = az + (bz - az) * t; return { x, z, g: height(x, z), top: wallTop(height, x, z, h) }; });
  return pts.slice(1).map((q, i) => { const p = pts[i]; return { ax: p.x, az: p.z, bx: q.x, bz: q.z, base: Math.min(p.g, q.g) - 3, top: Math.max(p.top, q.top) }; });
}

/** kolize zdi: líce s mezerami v otvorech a boky otvorů (zeď je mezi lícemi dutá, z průchodu se do ní nesmí vejít) */
export function wallSegments(p: ArrayLike<number>, h: number, height: HeightFn, open: WallOpening[]): ReturnType<typeof wallPieces> {
  const n = p.length / 2, out: ReturnType<typeof wallPieces> = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], dx = p[j * 2] - ax, dz = p[j * 2 + 1] - az, len = Math.hypot(dx, dz);
    if (len < 1e-3) continue;
    const gaps = open.flatMap((o) => o.faces.filter((f) => f.edge === i)).sort((a, b) => a.s0 - b.s0);
    let u = 0;
    const add = (s0: number, s1: number) => {
      if (s1 - s0 > 0.02) out.push(...wallPieces(height, ax + (dx * s0) / len, az + (dz * s0) / len, ax + (dx * s1) / len, az + (dz * s1) / len, h));
    };
    for (const g of gaps) { add(u, g.s0); u = Math.max(u, g.s1); }
    add(u, len);
  }
  for (const { quad: q } of open) out.push(...wallPieces(height, q[0], q[1], q[6], q[7], h), ...wallPieces(height, q[2], q[3], q[4], q[5], h));
  return out;
}
