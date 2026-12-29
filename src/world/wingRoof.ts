import { triangulateBuildingShape } from './buildingTriangulation';

/** Bod střechy: x, z a vzdálenost od okapu dovnitř (m). Výška nad okapem je jejím násobkem. */
export type WingPoint = [x: number, z: number, d: number];
/** Rovina nad jednou hranou obrysu `eave` (ax, az, bx, bz); trojúhelníky mají v rovině x, z kladnou plochu. */
export interface WingFace { eave: [number, number, number, number]; points: WingPoint[]; tris: number[][] }
export interface WingRoof {
  faces: WingFace[];
  /** vodorovný vršek, když střecha nedojde až k hřebeni: vnější obrys a jeho dvory (x, z za sebou) */
  cap: number[][][];
  /** vodorovné proužky v úrovni okapu nad zuby, které vystupují před zjednodušený obrys */
  ledges: { points: [number, number][]; tris: number[][] }[];
  /** nejvyšší dosažená vzdálenost od okapu (m) */
  depth: number;
}

interface Edge { ax: number; az: number; bx: number; bz: number; ux: number; uz: number; nx: number; nz: number }
/** vrchol zmenšujícího se obrysu mezi hranami l (před ním) a r (za ním) */
interface Node { x: number; z: number; vx: number; vz: number; l: number; r: number; prev: Node; next: Node; from: number; live: boolean; reflex: boolean }

const EPS = 1e-6, MERGE = 1e-3, MIN_CAP = 0.05;
/** odřezky do téhle plochy (m²) nejsou vidět a zaokrouhlením by vyšly svislé */
const SLIVER = 2e-3;
/** Zuby obrysu do této hloubky (m) nedělají vlastní hřeben ani úžlabí: vystupující zakryje proužek
 * v úrovni okapu, přes zářez střecha o kousek přesahuje. */
const JOG = 1;
/** Zlomy hřebenů, nároží a úžlabí blíž u sebe (m) splynou v jeden: drobné plošky mezi nimi nejsou vidět. */
const CLOSE = 0.8;
/** kolikrát strmější smí po splynutí vyjít ploška; strmější by byla vidět jako klín, dům pak zůstane bez splynutí */
const STEEPER = 1.5;
/** jak vysokou škvíru (m) smí po splynutí nechat vynechaný odřezek nebo vrchol */
const GAP = 0.04;
/**
 * Pokusy [hloubka zubů, posun vrcholů, splynutí zlomů] (m). U souměrných domů se střetne víc hran v jednom bodě a pořadí střetů pak
 * rozhoduje zaokrouhlení; posun vrcholů o pár centimetrů takovou shodu rozbije a na střeše není vidět.
 */
const TRIES: readonly [number, number, number][] = [[JOG, 0, CLOSE], [JOG, 0, 0], [JOG, 0.02, 0], [JOG, 0.03, 0], [0.25, 0.02, 0]];

/**
 * Šikmá střecha nad libovolným obrysem s dvory: obrys se rovnoměrně zmenšuje, a kde se protne sám se sebou, rozdělí se
 * na křídla. Každé křídlo tak má vlastní hřeben, vyšší nad širším, a všechny roviny mají stejný sklon. Nad `limit`
 * metry od okapu je střecha uříznutá vodorovně. `null` = obrys se nepodařilo spolehlivě rozdělit (výsledek se vždy
 * kontroluje proti ploše obrysu).
 */
export function wingRoof(rings: ArrayLike<number>[], limit: number, keepEaves = false): WingRoof | null {
  if (keepEaves) return build(rings, limit, 0, 0, 0);
  for (const [jog, shift, close] of TRIES) {
    const roof = build(rings, limit, jog, shift, close);
    if (roof) return roof;
  }
  return null;
}

function build(rings: ArrayLike<number>[], limit: number, jog: number, shift: number, near: number): WingRoof | null {
  const edges: Edge[] = [], nodes: Node[] = [], points: WingPoint[] = [], arcs: [number, number][][] = [], ledges: WingRoof['ledges'] = [];
  let whole = 0;
  const point = (x: number, z: number, d: number): number => {
    for (let i = points.length - 1; i >= 0; i--) {
      const p = points[i];
      if (Math.abs(p[0] - x) < MERGE && Math.abs(p[1] - z) < MERGE && Math.abs(p[2] - d) < MERGE) return i;
    }
    return points.push([x, z, d]) - 1;
  };
  for (let ri = 0; ri < rings.length; ri++) {
    const full = oriented(rings[ri], ri === 0), kept = corners(full, jog), ring = kept.map((i): [number, number] => shift ? [full[i][0] + shift * Math.sin(i * 2.4 + 1), full[i][1] + shift * Math.cos(i * 3.7)] : full[i]), n = ring.length;
    if (n < 3) return null;
    const first = edges.length, start = nodes.length;
    for (let i = 0; i < n; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % n], len = Math.hypot(bx - ax, bz - az);
      whole += (ax * bz - bx * az) / 2;
      const ux = (bx - ax) / len, uz = (bz - az) / len;
      edges.push({ ax, az, bx, bz, ux, uz, nx: -uz, nz: ux });
      arcs.push([]);
      const skipped: [number, number][] = [];
      for (let k = (kept[i] + 1) % full.length; k !== kept[(i + 1) % n]; k = (k + 1) % full.length) skipped.push(full[k]);
      if (skipped.length) ledges.push(...ledgesOf([ring[i], ...skipped, ring[(i + 1) % n]], -uz, ux));
    }
    for (let i = 0; i < n; i++) nodes.push({ x: ring[i][0], z: ring[i][1], vx: 0, vz: 0, l: first + (i + n - 1) % n, r: first + i, live: true, reflex: false, from: point(ring[i][0], ring[i][1], 0) } as Node);
    for (let i = 0; i < n; i++) { nodes[start + i].prev = nodes[start + (i + n - 1) % n]; nodes[start + i].next = nodes[start + (i + 1) % n]; }
  }
  if (whole <= 0) return null;

  let time = 0;
  const arc = (from: number, to: number, l: number, r: number) => {
    if (from === to) return;
    arcs[l].push([from, to]);
    if (l !== r) arcs[r].push([from, to]);
  };
  /** zapíše hřeben, nároží nebo úžlabí od posledního zlomu vrcholu do jeho polohy */
  const close = (v: Node) => { arc(v.from, point(v.x, v.z, time), v.l, v.r); v.live = false; };
  /** směr pohybu vrcholu; protilehlé rovnoběžné hrany se už dotkly a společný úsek je hřeben */
  const settle = (v: Node): void => {
    while (v.live) {
      if (v.next === v || v.next === v.prev) {
        const w = v.next;
        close(v);
        if (w !== v) { close(w); arc(point(v.x, v.z, time), point(w.x, w.z, time), v.l, v.r); }
        return;
      }
      const a = edges[v.l], b = edges[v.r], dot = a.nx * b.nx + a.nz * b.nz;
      if (dot > -1 + 1e-7) {
        v.vx = (a.nx + b.nx) / (1 + dot); v.vz = (a.nz + b.nz) / (1 + dot);
        v.reflex = a.ux * b.uz - a.uz * b.ux < -1e-9;
        return;
      }
      const back = Math.hypot(v.prev.x - v.x, v.prev.z - v.z), ahead = Math.hypot(v.next.x - v.x, v.next.z - v.z);
      const w = back < ahead ? v.prev : v.next;
      close(v); close(w);
      arc(point(v.x, v.z, time), point(w.x, w.z, time), v.l, v.r);
      v = w === v.prev ? join(w.prev, w.l, v.r, v.next, w.x, w.z) : join(v.prev, v.l, w.r, w.next, w.x, w.z);
    }
  };
  const join = (prev: Node, l: number, r: number, next: Node, x: number, z: number): Node => {
    const v: Node = { x, z, vx: 0, vz: 0, l, r, prev, next, from: point(x, z, time), live: true, reflex: false };
    prev.next = v; next.prev = v;
    nodes.push(v);
    return v;
  };

  for (const v of [...nodes]) settle(v);
  for (let guard = edges.length * 3; ; guard--) {
    if (guard < 0) return null;
    const live = nodes.filter(v => v.live);
    if (!live.length) break;
    let best = limit - time, hit: Node | null = null, cut: Node | null = null;
    for (const v of live) {
      const e = edges[v.r], w = v.next;
      const len = (w.x - v.x) * e.ux + (w.z - v.z) * e.uz, grow = (w.vx - v.vx) * e.ux + (w.vz - v.vz) * e.uz;
      if (grow < -EPS) {
        const t = Math.max(0, -len / grow);
        if (t < best - 1e-9 || (cut && t <= best)) { best = t; hit = v; cut = null; }
      }
      if (!v.reflex) continue;
      for (const a of live) {
        if (a === v || a === v.prev || a.r === v.l || a.r === v.r) continue;
        const s = edges[a.r], b = a.next, speed = 1 - (v.vx * s.nx + v.vz * s.nz);
        if (speed < EPS) continue;
        const gap = (v.x - a.x) * s.nx + (v.z - a.z) * s.nz;
        if (gap < -MERGE) continue;
        const t = Math.max(0, gap / speed);
        if (t >= best - 1e-9) continue;
        const x = v.x + v.vx * t, z = v.z + v.vz * t;
        const u = (x - a.x - a.vx * t) * s.ux + (z - a.z - a.vz * t) * s.uz;
        const w2 = (b.x + b.vx * t - x) * s.ux + (b.z + b.vz * t - z) * s.uz;
        if (u < -EPS || w2 < -EPS) continue;
        best = t; hit = v; cut = a;
      }
    }
    for (const v of live) { v.x += v.vx * best; v.z += v.vz * best; }
    time += best;
    if (!hit) break;
    if (!cut) {
      const v = hit, w = v.next;
      close(v); close(w);
      settle(join(v.prev, v.l, w.r, w.next, (v.x + w.x) / 2, (v.z + w.z) / 2));
    } else {
      const v = hit, a = cut, b = a.next, prev = v.prev, next = v.next;
      close(v);
      const v1 = join(prev, v.l, a.r, b, v.x, v.z), v2 = join(a, a.r, v.r, next, v.x, v.z);
      settle(v1); settle(v2);
    }
  }

  // vodorovný vršek: zbylé obrysy, vnější mají kladnou plochu, dvory zápornou
  const loops: number[][] = [];
  for (const v of nodes) {
    if (!v.live) continue;
    const loop: number[] = [];
    for (let w = v; w.live; w = w.next) { close(w); loop.push(point(w.x, w.z, time)); arc(point(w.x, w.z, time), point(w.next.x, w.next.z, time), w.r, w.r); }
    loops.push(loop);
  }
  if (near) {
    const same = merged(points, near, loops.length ? time : Infinity);
    for (let i = 0; i < loops.length; i++) loops[i] = loops[i].map(k => same[k]).filter((k, j, l) => k !== l[(j + 1) % l.length]);
    for (let i = 0; i < arcs.length; i++) arcs[i] = collapsed(arcs[i], same);
  }
  const outer = loops.filter(l => l.length > 2 && area(l, points) > 0), courts = loops.filter(l => l.length > 2 && area(l, points) <= 0);
  const cap: WingRoof['cap'] = [];
  let covered = 0;
  for (const loop of outer) {
    const inside = courts.filter(c => contains(loop, points, points[c[0]]) && area(c, points) < -EPS);
    covered += triangulate([loop, ...inside], points).area;
    if (area(loop, points) > MIN_CAP) cap.push([loop, ...inside].map(l => l.flatMap(i => [points[i][0], points[i][1]])));
  }
  const faces: WingFace[] = [];
  for (let e = 0; e < edges.length; e++) {
    const { ax, az, bx, bz } = edges[e], a = point(ax, az, 0), b = point(bx, bz, 0);
    if (a === b) continue;
    const loop = chain(arcs[e], a, b);
    if (!loop) return null;
    const part = triangulate([loop], points);
    covered += part.area;
    if (near && part.gap > GAP) return null;
    if (!part.tris.length) continue;
    if (near && part.tris.some(t => steepness(t.map(i => part.points[i])) > STEEPER)) return null;
    faces.push({ eave: [ax, az, bx, bz], points: part.points, tris: part.tris });
  }
  if (!(Math.abs(covered - whole) <= Math.max(0.05, whole * 1e-3))) return null;
  return { faces, cap, ledges, depth: time };
}

/** ke každému bodu ten, do kterého splyne; okap zůstává na místě a okraj vodorovného vršku (`top`) splývá jen sám se sebou */
function merged(pts: WingPoint[], near: number, top: number): number[] {
  const same = pts.map((_, i) => i), kept: number[] = [], flat = (p: WingPoint) => p[2] >= top - MERGE;
  // od nejvyššího: hřeben domu zůstane ve své výšce
  for (const i of pts.map((_, k) => k).filter(k => pts[k][2] >= MERGE).sort((a, b) => pts[b][2] - pts[a][2])) {
    const p = pts[i], j = kept.find(k => flat(p) === flat(pts[k]) && Math.hypot(p[0] - pts[k][0], p[1] - pts[k][1], p[2] - pts[k][2]) < near);
    if (j === undefined) kept.push(i); else same[i] = j;
  }
  return same;
}

/** sklon plošky proti sklonu střechy (1 = stejný) */
function steepness([a, b, c]: WingPoint[]): number {
  const ux = b[0] - a[0], uz = b[1] - a[1], ud = b[2] - a[2], vx = c[0] - a[0], vz = c[1] - a[1], vd = c[2] - a[2];
  return Math.hypot(ud * vz - vd * uz, vd * ux - ud * vx) / Math.abs(ux * vz - uz * vx);
}

/** o kolik bod `p` míjí výškou spojnici a–b */
function bend(p: WingPoint, a: WingPoint, b: WingPoint): number {
  const dx = b[0] - a[0], dz = b[1] - a[1], len = dx * dx + dz * dz, t = len > 0 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / len)) : 0;
  return Math.abs(p[2] - a[2] - t * (b[2] - a[2]));
}

/** oblouky roviny po splynutí bodů: zmizelé a tam i zpátky projité úseky odpadnou */
function collapsed(arcs: [number, number][], same: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of arcs) {
    const p = same[a], q = same[b];
    if (p === q) continue;
    const i = out.findIndex(([x, y]) => (x === p && y === q) || (x === q && y === p));
    if (i < 0) out.push([p, q]); else out.splice(i, 1);
  }
  return out;
}

/** body obrysu bez opakování, vnější kladně orientovaný (x, z), dvory záporně */
function oriented(p: ArrayLike<number>, outer: boolean): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < p.length; i += 2) out.push([p[i], p[i + 1]]);
  let sum = 0;
  for (let i = 0; i < out.length; i++) { const a = out[i], b = out[(i + 1) % out.length]; sum += a[0] * b[1] - b[0] * a[1]; }
  if (sum > 0 !== outer) out.reverse();
  return out;
}

/** pořadí vrcholů, které zbudou po vynechání zubů do `jog` metrů; vynechané body leží u spojnice sousedů */
function corners(ring: [number, number][], jog: number): number[] {
  const n = ring.length, kept = ring.map((_, i) => i);
  while (jog > 0 && kept.length > 4) {
    let best = jog, at = -1;
    for (let i = 0; i < kept.length; i++) {
      const from = kept[(i + kept.length - 1) % kept.length], to = kept[(i + 1) % kept.length], [ax, az] = ring[from], [bx, bz] = ring[to];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < jog) continue;
      let off = 0;
      for (let k = (from + 1) % n; k !== to && off < best; k = (k + 1) % n) off = Math.max(off, Math.abs((ring[k][0] - ax) * (bz - az) - (ring[k][1] - az) * (bx - ax)) / len);
      if (off < best) { best = off; at = i; }
    }
    if (at < 0) break;
    kept.splice(at, 1);
  }
  return kept;
}

function area(loop: number[], pts: WingPoint[]): number {
  let sum = 0;
  for (let i = 0; i < loop.length; i++) { const a = pts[loop[i]], b = pts[loop[(i + 1) % loop.length]]; sum += a[0] * b[1] - b[0] * a[1]; }
  return sum / 2;
}

function contains(loop: number[], pts: WingPoint[], [x, z]: WingPoint): boolean {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = pts[loop[i]], b = pts[loop[j]];
    if (a[1] > z !== b[1] > z && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** části mezi obrysem a jeho spojnicí (vnitřní normála nx, nz), které leží venku */
function ledgesOf(line: [number, number][], nx: number, nz: number): WingRoof['ledges'] {
  const out: WingRoof['ledges'] = [], [[ax, az]] = line;
  let run: [number, number][] = [];
  const end = () => {
    if (run.length > 2) {
      const tris = triangulateBuildingShape(run.map(([x, y]) => ({ x, y })), []);
      for (const t of tris) {
        const [a, b, c] = t.map(i => run[i]);
        if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0) [t[1], t[2]] = [t[2], t[1]];
      }
      out.push({ points: run, tris });
    }
    run = [];
  };
  const inside = (p: [number, number]) => (p[0] - ax) * nx + (p[1] - az) * nz;
  for (let i = 0; i < line.length; i++) {
    const p = line[i], d = inside(p);
    if (i) {
      const q = line[i - 1], e = inside(q);
      if (d < -MERGE !== e < -MERGE && Math.abs(d - e) > MERGE) {
        const t = Math.min(1, Math.max(0, e / (e - d)));
        run.push([q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t]);
        if (d >= -MERGE) end();
      }
    }
    if (d < -MERGE) run.push(p);
  }
  end();
  return out;
}

/** obvod roviny: od konce okapu b po obloucích zpátky k a */
function chain(arcs: [number, number][], a: number, b: number): number[] | null {
  const left = arcs.slice(), loop = [a, b];
  for (let at = b; left.length;) {
    const i = left.findIndex(([p, q]) => p === at || q === at);
    if (i < 0) return null;
    const [[p, q]] = left.splice(i, 1);
    at = p === at ? q : p;
    if (at === a) return left.length ? null : loop;
    loop.push(at);
  }
  return null;
}

function triangulate(loops: number[][], pts: WingPoint[]): { points: WingPoint[]; tris: number[][]; area: number; gap: number } {
  const points = loops.flat().map(i => pts[i]);
  let sum = 0, gap = 0;
  const tris: number[][] = [], sides = new Set<number>(), side = (a: number, b: number) => Math.min(a, b) * points.length + Math.max(a, b);
  for (const t of triangulateBuildingShape(loops[0].map(i => ({ x: pts[i][0], y: pts[i][1] })), loops.slice(1).map(l => l.map(i => ({ x: pts[i][0], y: pts[i][1] }))))) {
    const [a, b, c] = t.map(i => points[i]), s = ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
    if (s < 0) [t[1], t[2]] = [t[2], t[1]];
    sum += Math.abs(s);
    if (Math.abs(s) > SLIVER) tris.push(t);
    else gap = Math.max(gap, Math.min(bend(a, b, c), bend(b, c, a), bend(c, a, b)));
    sides.add(side(t[0], t[1])).add(side(t[1], t[2])).add(side(t[2], t[0]));
  }
  // obvod musí ploškám patřit celý: vynechaný vrchol smí ležet jen na spojnici sousedů, překřížený obvod nechá hranu volnou
  const used = new Set([...sides].flatMap(k => [Math.floor(k / points.length), k % points.length]));
  let first = 0;
  for (const { length: n } of loops) {
    const near = (i: number, step: number) => { let k = i; do k = (k + step + n) % n; while (k !== i && !used.has(first + k)); return first + k; };
    for (let i = 0; i < n; i++) {
      if (!used.has(first + i)) gap = Math.max(gap, bend(points[first + i], points[near(i, -1)], points[near(i, 1)]));
      else if (!sides.has(side(first + i, near(i, 1)))) gap = Infinity;
    }
    first += n;
  }
  return { points, tris, area: sum, gap };
}

/** Rovina střechy nad bodem: vzdálenost od okapu (m) a její přírůstek na metr ve směru x a z; mimo šikmé roviny `undefined`. */
export function wingPlane(roof: WingRoof, x: number, z: number): { d: number; gx: number; gz: number } | undefined {
  for (const { points, tris } of roof.faces) for (const [i, j, k] of tris) {
    const a = points[i], ux = points[j][0] - a[0], uz = points[j][1] - a[1], ud = points[j][2] - a[2];
    const vx = points[k][0] - a[0], vz = points[k][1] - a[1], vd = points[k][2] - a[2], det = ux * vz - uz * vx, px = x - a[0], pz = z - a[1];
    const s = (px * vz - pz * vx) / det, t = (ux * pz - uz * px) / det;
    if (s >= -EPS && t >= -EPS && s + t <= 1 + EPS) return { d: a[2] + s * ud + t * vd, gx: (ud * vz - vd * uz) / det, gz: (vd * ux - ud * vx) / det };
  }
  return undefined;
}
