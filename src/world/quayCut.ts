// Terén je síť po 10 m, nábřežní zeď čára z OSM. Svah mezi uličním vrcholem těsně za zdí a vrcholem ve dně proto
// přečníval před líc zdi jako řada kuželů. Pole vzdáleností od líce říká shaderu terénu, co má před zdí vynechat.
// Vzdálenost od přímky je lineární, takže ji i na 10m mřížce stačí interpolovat. Bez three.js.
import { masarykSidewalk } from './quayStreet';
import { RASIN_WIDTH, between, quayProfile, type Span, type Vertex } from './promenades';

/** Dosah pole od břehu (m); musí pokrýt úhlopříčku nejhrubšího kroku terénu v dohledu zdi (40 m). */
export const QUAY_RANGE = 60;
/** Řez leží za lícem, kde ho kryje koruna zdi (7 m); rezerva pokryje ohyby břehu, které mřížka nevystihne. */
const QUAY_BEHIND = 3;

/** Okolí skoku v odsazení zdi (m): krok mřížky a půl dílu zdi. */
const JUMP = 16;
/** O tolik je zdi dána přednost před protějším břehem beze zdi (m): v úzkém kanálu mřížka po 10 m zlom uprostřed nevystihne. */
const BARE = 6;
/** řez leží aspoň o tolik za lícem (m) */
const FACE_GAP = 0.1;
/** Obruba ostrova je široká jen 1,8 m. */
const ISLAND_BEHIND = 1.2;
/** Dno pod hladinou zůstává; zeď sahá 0,6 m pod hladinu. */
export const QUAY_UNDER = 0.5;
/** Dál než 480 m od obrysu dlaždice se zeď nekreslí a svah ji zastupuje (Embankments.update). Řez se měří k bodu před zdí, proto končí dřív. */
export const QUAY_FAR = 460;

export interface QuayField {
  x0: number; z0: number; nx: number; nz: number; cell: number;
  /** v uzlech dvojice [vzdálenost od řezu za lícem zdi (kladná na souši), hladina] */
  data: Float32Array;
}

/** vzdálenost řezu od čáry břehu; ostrovy mají obrubu metr ve vodě */
const face = (s: Span, v: Vertex, crown: boolean): number => {
  if (s.island) return ISLAND_BEHIND - 1;
  const { front } = quayProfile(v, s.width ?? 0);
  const walk = s.width === RASIN_WIDTH && masarykSidewalk(v);
  return front + (crown ? QUAY_BEHIND - (walk ? 1.65 * walk.blend : 0) : 0.3);
};

/**
 * @param walls břehy se zdí nebo obrubou (promenadeTiles)
 * @param crowned má úsek korunu, která řez za lícem zakryje? (pod mostem ne)
 * @param shore břehy beze zdi: co má blíž k nim, se neřeže
 * @param slack o kolik (m) smí řez u dílu ustoupit dál za líc, aby v ohybech a na koncích země neprostoupila zdí
 */
export function quayField(walls: Iterable<Span>, shore: Iterable<Span>, level: (x: number, z: number) => number, crowned: (s: Span) => boolean, cell = 10, slack: (s: Span) => number = () => 0): QuayField | null {
  const list = [...walls];
  if (!list.length) return null;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const { a, b } of list) for (const v of [a, b]) {
    x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z);
  }
  const pad = QUAY_RANGE + cell, down = (v: number) => Math.floor((v - pad) / cell) * cell;
  x0 = down(x0); z0 = down(z0);
  const nx = Math.ceil((x1 + pad - x0) / cell) + 1, nz = Math.ceil((z1 + pad - z0) / cell) + 1;
  const N = nx * nz, data = new Float32Array(N * 2);
  const wall = new Float32Array(N).fill(Infinity), other = new Float32Array(N).fill(Infinity), q = new Float32Array(N).fill(QUAY_RANGE);
  /** uzly do dosahu od úseku: index, vzdálenost, poloha na úseku a strana (< 0 voda) */
  const visit = ({ a, b }: Span, fn: (k: number, d: number, t: number, side: number) => void) => {
    const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1;
    const lo = (p: number, r: number, o: number) => Math.max(0, Math.ceil((Math.min(p, r) - QUAY_RANGE - o) / cell));
    const hi = (p: number, r: number, o: number, n: number) => Math.min(n - 1, Math.floor((Math.max(p, r) + QUAY_RANGE - o) / cell));
    for (let iz = lo(a.z, b.z, z0); iz <= hi(a.z, b.z, z0, nz); iz++) for (let ix = lo(a.x, b.x, x0); ix <= hi(a.x, b.x, x0, nx); ix++) {
      const x = x0 + ix * cell - a.x, z = z0 + iz * cell - a.z;
      const t = Math.max(0, Math.min(1, (x * dx + z * dz) / l2)), px = x - dx * t, pz = z - dz * t;
      fn(iz * nx + ix, Math.hypot(px, pz), t, px * (a.nx + (b.nx - a.nx) * t) + pz * (a.nz + (b.nz - a.nz) * t));
    }
  };
  // Kde zeď odskakuje od břehu za náplavku, platí v okolí skoku menší odsazení, jinak by za korunou vznikla díra.
  const ends = list.map((s) => { const c = crowned(s); return [face(s, s.a, c), face(s, s.b, c)]; });
  const own = ends.map(([a, b]) => Math.min(a, b));
  const least = list.map((s, i) => list.reduce((m, o, j) =>
    own[j] < m - 1 && Math.hypot(o.a.x + o.b.x - s.a.x - s.b.x, o.a.z + o.b.z - s.a.z - s.b.z) < 2 * JUMP ? own[j] : m, own[i]));
  list.forEach((s, i) => visit(s, (k, d, t, side) => {
    if (d >= wall[k] || d > QUAY_RANGE) return;
    wall[k] = d;
    q[k] = (side < 0 ? -d : d) - (least[i] < own[i] ? least[i] : ends[i][0] + (ends[i][1] - ends[i][0]) * t);
  }));
  for (const s of shore) visit(s, (k, d) => { other[k] = Math.min(other[k], d); });
  // Uprostřed mezi zdí a břehem beze zdi pole plynule projde nulou, protější svah tedy zůstane.
  for (let k = 0; k < N; k++) data[k * 2] = wall[k] <= QUAY_RANGE ? Math.min(QUAY_RANGE, Math.max(q[k], wall[k] - other[k] - BARE)) : QUAY_RANGE;
  // V ohybu, u skoku a na konci zdi vyjde nula interpolovaného pole i před líc. Uzly kolem takového místa klesnou.
  const cut = data.slice(), drop = new Float32Array(N);
  /** uzly s podíly v bodě; trojúhelníky terénu smějí mít úhlopříčku na obě strany */
  const corners = (x: number, z: number): [number, number][][] => {
    const u = (x - x0) / cell, w = (z - z0) / cell, ix = Math.floor(u), iz = Math.floor(w), a = u - ix, b = w - iz, k = iz * nx + ix;
    if (ix < 0 || iz < 0 || ix > nx - 2 || iz > nz - 2) return [];
    return [
      a + b < 1 ? [[k, 1 - a - b], [k + 1, a], [k + nx, b]] : [[k + nx + 1, a + b - 1], [k + nx, 1 - a], [k + 1, 1 - b]],
      a > b ? [[k, 1 - a], [k + 1, a - b], [k + nx + 1, b]] : [[k, 1 - b], [k + nx, b - a], [k + nx + 1, a]],
    ];
  };
  const sum = (from: Float32Array, nodes: [number, number][]) => nodes.reduce((n, [k, share]) => n + from[k * 2] * share, 0);
  const along = (s: Span, fn: (v: Vertex) => void) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z)));
    for (let i = 0; i < steps; i++) fn(between(s.a, s.b, (i + 0.5) / steps));
  };
  for (let pass = 0; pass < 3; pass++) for (const s of list) {
    const most = s.island ? 0 : slack(s);
    if (most > 0) along(s, (v) => {
      const { front } = quayProfile(v, s.width ?? 0);
      for (const nodes of corners(v.x + v.nx * front, v.z + v.nz * front)) {
        const over = sum(data, nodes) + FACE_GAP;
        if (over > 0) for (const [n] of nodes) { const d = Math.min(over, most - drop[n]); if (d > 0) { drop[n] += d; data[n * 2] -= d; } }
      }
    });
  }
  // Zem, kterou nic nekryje (za korunou a na břehu beze zdi), se ale kvůli tomu nesmí otevřít: uzly kolem ní se zase vrátí.
  const guards: [number, number][][] = [];
  const guard = (x: number, z: number) => { for (const nodes of corners(x, z)) if (nodes.some(([n]) => drop[n] > 0)) guards.push(nodes); };
  for (const s of list) along(s, (v) => { const d = s.island ? 1.8 : quayProfile(v, s.width ?? 0).back; for (const o of [0, 1.5, 3]) guard(v.x + v.nx * (d + o), v.z + v.nz * (d + o)); });
  for (const s of shore) along(s, (v) => { for (const d of [0.3, 1.5, 3, 5]) guard(v.x + v.nx * d, v.z + v.nz * d); });
  // Hned za volným koncem zdi nic zem nekryje; tam se neřeže vůbec.
  const heads = new Set(list.map(({ a }) => `${a.x},${a.z}`)), tails = new Set(list.map(({ b }) => `${b.x},${b.z}`));
  for (const s of list) for (const [v, out] of [[s.a, tails.has(`${s.a.x},${s.a.z}`) ? 0 : -1], [s.b, heads.has(`${s.b.x},${s.b.z}`) ? 0 : 1]] as const) {
    if (!out || s.island) continue;
    const l = Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z) || 1, { back } = quayProfile(v, s.width ?? 0);
    for (const o of [0.5, 2, 4]) for (let d = 1; d <= back; d += 1) for (const nodes of corners(v.x + v.nx * d + (s.b.x - s.a.x) / l * o * out, v.z + v.nz * d + (s.b.z - s.a.z) / l * o * out)) {
      const lack = -sum(data, nodes);
      if (lack > 0) for (const [n] of nodes) { data[n * 2] += lack; cut[n * 2] = Math.max(cut[n * 2], data[n * 2]); }
    }
  }
  for (let pass = 0, open = true; open && pass < 12; pass++) {
    open = false;
    for (const nodes of guards) {
      const lack = Math.min(0, sum(cut, nodes)) - sum(data, nodes);
      if (lack < 0.01) continue;
      open = true;
      for (const [n] of nodes) { const d = Math.min(lack, drop[n]); drop[n] -= d; data[n * 2] += d; }
    }
  }
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const k = iz * nx + ix;
    if (wall[k] <= QUAY_RANGE) data[k * 2 + 1] = level(x0 + ix * cell, z0 + iz * cell);
  }
  return { x0, z0, nx, nz, cell, data };
}

/** Vzdálenost od řezu v bodě (záporná = terén se tu nad hladinou nekreslí), stejně jako ji čte shader. */
export function quayAt(f: QuayField, x: number, z: number): number {
  const u = (x - f.x0) / f.cell, v = (z - f.z0) / f.cell;
  if (u < 0 || v < 0 || u > f.nx - 1 || v > f.nz - 1) return QUAY_RANGE;
  const i = Math.min(f.nx - 2, Math.floor(u)), j = Math.min(f.nz - 2, Math.floor(v)), a = u - i, b = v - j;
  const q = (p: number, r: number): number => f.data[(r * f.nx + p) * 2];
  return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b;
}
