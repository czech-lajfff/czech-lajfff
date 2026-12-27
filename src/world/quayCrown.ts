// Koruna nábřežní zdi. DMR vyhlazuje svislou stěnu do svahu a jeho síť po 10 m ji protíná pokaždé jinde, takže výška
// čtená těsně za zdí kolísá i o metr a půl. Skutečná zeď má korunu rovnou nebo plynule klesající podle ulice.
import type { TerrainData } from '../data/types';
import { sampleHeight } from './heightfield';
import { lerp } from '../core/util';
import { between, quayProfile, type Span, type Vertex } from './promenades';

/** okolí, ze kterého se bere výška ulice, a šířka vyhlazení (m podél břehu) */
const LOOK = 40, SMOOTH = 25;
/** podíl vzorků pod korunou; proláklin svahu bývá víc než vyvýšenin */
const SHARE = 0.65;
/** ulice začíná až za patou svahu; dál než 14 m už je v DMR rovná */
const STREET = 6, LAND = 14;
/** koruna leží o tolik nad terénem */
export const CROWN_ABOVE = 0.08;

/** na tolika metrech koruna před koncem zdi nebo změnou šířky náplavky klesne na výšku tamní souše */
export const RAMP = 10;

/** Výška koruny podle staničení; `width` = šířka náplavky, na styku dvou šířek má každá strana svou výšku. */
export type Crown = (s: number, width?: number) => number;

/** Souvislé úseky zdí stejné šířky: zeď u náplavky stojí o její šířku dál a nahoře, na holou zeď vedle proto nenavazuje. */
export function quayRuns(walls: Iterable<Span>): Span[][] {
  const runs: Span[][] = [];
  for (const s of [...walls].filter((w) => !w.island && w.b.s - w.a.s > 1e-6).sort((a, b) => a.a.s - b.a.s)) {
    const run = runs[runs.length - 1], last = run?.[run.length - 1];
    if (last && s.a.s - last.b.s < 0.01 && (s.width ?? 0) === (last.width ?? 0)) run.push(s); else runs.push([s]);
  }
  return runs;
}

/**
 * Výška terénu pod korunou podle staničení vnějšího břehu; stejná pro díly ze všech dlaždic.
 * @param liftedAt terén po `liftQuayStreet`: na volném konci zdi (bez navazující náplavky) nesmí vystoupit nad korunu
 */
export function quayCrown(walls: Iterable<Span>, heightAt: (x: number, z: number) => number, liftedAt = heightAt): Crown {
  return crownOf(crownRuns(quayRuns(walls), heightAt, liftedAt));
}
/** Hotová čísla; funkce koruny drží jen je, ne výšky terénu. */
function crownRuns(parts: Span[][], heightAt: (x: number, z: number) => number, liftedAt: typeof heightAt) {
  return parts.map((spans, n) => {
    const width = spans[0].width ?? 0, first = spans[0].a, last = spans[spans.length - 1].b;
    const land = (v: Vertex, d: number) => heightAt(v.x + v.nx * d, v.z + v.nz * d);
    const before = parts[n - 1]?.at(-1)?.b.s ?? -Infinity, after = parts[n + 1]?.[0].a.s ?? Infinity;
    const end = (v: Vertex) => {
      const { front, back } = quayProfile(v, width);
      let y = land(v, back);
      if (Math.min(Math.abs(v.s - before), Math.abs(v.s - after)) > 0.01) for (let d = front; d < back; d++) y = Math.max(y, liftedAt(v.x + v.nx * d, v.z + v.nz * d));
      return y;
    };
    let run = spans.flatMap(({ a, b }) => [0.25, 0.75].map((t) => {
      const v = between(a, b, t), { back } = quayProfile(v, width);
      return { s: v.s, y: width ? land(v, back) : Math.max(land(v, back), land(v, back + STREET)) };
    }));
    const window = (r: number, fn: (part: number[]) => number) => run.map(({ s }) => fn(run.filter((o) => Math.abs(o.s - s) <= r).map((o) => o.y)));
    const apply = (ys: number[]) => { run = run.map(({ s }, i) => ({ s, y: ys[i] })); };
    apply(window(LOOK, (p) => p.sort((a, b) => a - b)[Math.floor((p.length - 1) * SHARE)]));
    for (let i = 0; i < 2; i++) apply(window(SMOOTH, (p) => p.reduce((a, b) => a + b, 0) / p.length));
    return { width, from: first.s, to: last.s, at: run, ends: [{ s: first.s, y: end(first) }, { s: last.s, y: end(last) }] };
  });
}
function crownOf(runs: ReturnType<typeof crownRuns>): Crown {
  return (s, width = 0) => {
    let run: typeof runs[number] | undefined, off = Infinity;
    for (const r of runs) {
      // jiná šířka jen z nouze (bod mimo zdi)
      const d = Math.max(0, r.from - s, s - r.to) + (r.width === width ? 0 : 1e6);
      if (d < off) { off = d; run = r; }
    }
    if (!run) return -Infinity;
    const { at, ends } = run;
    let lo = 0, hi = at.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (at[m].s <= s) lo = m; else hi = m; }
    const t = Math.max(0, Math.min(1, (s - at[lo].s) / (at[hi].s - at[lo].s))), y = lerp(at[lo].y, at[hi].y, t);
    let most = 0, sum = 0, low = 0;
    for (const e of ends) { const k = Math.max(0, 1 - Math.abs(s - e.s) / RAMP); most = Math.max(most, k); sum += k; low += k * e.y; }
    return sum ? lerp(y, low / sum, most * most * (3 - 2 * most)) : y;
  };
}

/** Kde ulice hned za zdí leží výš než koruna: její výška podle staničení, jinde −∞. Za posledním místem klesá v poměru 1 : 2. */
export function streetWall(marks: readonly number[]): Crown {
  const by = new Map<number, [number, number][]>();
  for (let i = 0; i + 2 < marks.length; i += 3) { const l = by.get(marks[i]); if (l) l.push([marks[i + 1], marks[i + 2]]); else by.set(marks[i], [[marks[i + 1], marks[i + 2]]]); }
  return (s, width = 0) => {
    const list = by.get(width);
    if (!list) return -Infinity;
    let lo = -1, hi = list.length;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (list[m][0] <= s) lo = m; else hi = m; }
    const a = list[lo], b = list[hi];
    if (a && b && b[0] - a[0] < GAP) return lerp(a[1], b[1], (s - a[0]) / (b[0] - a[0]));
    const fall = (p?: [number, number]) => p && Math.abs(s - p[0]) < FALL ? p[1] - Math.abs(s - p[0]) / 2 : -Infinity;
    return Math.max(fall(a), fall(b));
  };
}
/** delší mezera mezi místy (m) znamená, že tam ulice od zdi odchází; na jaké délce se koruna ještě vrací */
const GAP = 32, FALL = 16;

/** Uzel těsně před lícem (m) nese trojúhelníky, které sahají pod zadní hranu koruny; před zdí ho z obrazu vyřízne quayCut. */
const AHEAD = 3;

/** Protější břeh tak blízko (m), že by k němu trojúhelníky od zvednutého uzlu přesáhly a kanál přehradily. */
const ACROSS = 14;

/** Uzly terénu těsně za holou zdí zvedne k ulici; jinak by za rovnou korunou zůstala proláklina svahu. Níž nic neposune a nízkou souš nechá být. `uncut` = místa u mostů, kde se terén před zdí neřeže, `wet` = řeka, `shore` = břehy beze zdi: v úzkém kanálu proti nim uzel u zdi zůstane ve dně, jinak by ho přehradil; proláklinu za zdí kryje širší koruna (embankment.ts). */
export function liftQuayStreet(data: TerrainData, walls: Iterable<Span>, crown: Crown, uncut: (x: number, z: number) => boolean = () => false, wet = uncut, shore: readonly Span[] = []): number {
  const list = [...walls], runs = quayRuns(list), from = new Set<number>(), to = new Set<number>();
  runs.forEach((run, i) => {
    const a = run[0].a.s, b = run[run.length - 1].b.s;
    if (!(a - (runs[i - 1]?.at(-1)?.b.s ?? -Infinity) < 0.01)) from.add(a);
    if (!((runs[i + 1]?.[0].a.s ?? Infinity) - b < 0.01)) to.add(b);
  });
  // břehy po polích, ať každý uzel neprochází všechny
  const cells = new Map<string, Span[]>(), key = (x: number, z: number) => `${Math.floor(x / ACROSS)},${Math.floor(z / ACROSS)}`;
  for (const s of shore) { const k = key(s.a.x, s.a.z), at = cells.get(k); if (at) at.push(s); else cells.set(k, [s]); }
  const close = (x: number, z: number, test: (v: Vertex) => boolean): boolean => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
      if (cells.get(key(x + i * ACROSS, z + j * ACROSS))?.some(({ a }) => Math.hypot(a.x - x, a.z - z) < ACROSS && test(a))) return true;
    return false;
  };
  /** leží proti zdi u uzlu za úzkým kanálem břeh beze zdi? */
  const narrow = (k: number, v: Vertex): boolean => close(data.x0 + k % data.nx * data.cell, data.z0 + Math.floor(k / data.nx) * data.cell,
    (a) => (a.x - v.x) * v.nx + (a.z - v.z) * v.nz < -AHEAD);
  const best = new Map<number, { d: number; y: number }>();
  for (const { a, b, width, island } of list) {
    // náplavku a ostrov nezvedá, ale jejich uzly si drží, aby je nezvedla sousední holá zeď
    const bare = !width && !island, dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
    if (l2 < 1e-6) continue;
    const range = (p: number, q: number, o: number, n: number) =>
      [Math.max(0, Math.ceil((Math.min(p, q) - LAND - o) / data.cell)), Math.min(n - 1, Math.floor((Math.max(p, q) + LAND - o) / data.cell))];
    const [i0, i1] = range(a.x, b.x, data.x0, data.nx), [j0, j1] = range(a.z, b.z, data.z0, data.nz);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = data.x0 + i * data.cell - a.x, z = data.z0 + j * data.cell - a.z;
      const t = Math.max(0, Math.min(1, (x * dx + z * dz) / l2)), px = x - dx * t, pz = z - dz * t, d = Math.hypot(px, pz);
      const k = j * data.nx + i, v = between(a, b, t);
      const side = px * v.nx + pz * v.nz;
      // za volným koncem zdi ani pod mostem řez není a zvednutý uzel by z vody trčel jako kužel
      const nx = data.x0 + i * data.cell, nz = data.z0 + j * data.cell, end = (t === 0 && from.has(a.s)) || (t === 1 && to.has(b.s));
      if (d >= (best.get(k)?.d ?? LAND)) continue;
      // dotaz na řeku a mosty je drahý, ptá se jen uzel, který by se jinak zvedl
      const lift = bare && side > -AHEAD && !(end && wet(nx, nz)) && !(side <= 0 && uncut(nx, nz)) && !(side < AHEAD && narrow(k, v));
      best.set(k, { d, y: lift ? Math.min(crown(v.s), sampleHeight(data, v.x + v.nx * LAND, v.z + v.nz * LAND) + 0.3) : -Infinity });
    }
  }
  let lifted = 0;
  for (const [k, { y }] of best) if (y > data.heights[k]) { data.heights[k] = y; lifted++; }
  return lifted;
}
