// Přichycení tras autobusů a trolejbusů k vozovce tam, kde trasa PID vede mimo ni → src/transit/busSnaps.json.
// Na zastávce vůz staví u obrubníku; u ostrůvku společného s tramvají na kolejích.
// npx vite-node tools/build-bus-snaps.ts --osm=…/data-raw/osm.json (po laneShifts.json, před busTunnels.json; znovu po každé změně silnic v dlaždicích)
// Trase se najde nejpravděpodobnější sled ulic (Viterbi) a posune se jen o tolik, aby ležela v pruhu ve směru jízdy.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import type { TransitData } from '../src/data/types';
import { WAY } from '../src/data/roadCodec.mjs';
import { decodeTile } from '../src/data/worldCodec.mjs';
import { Polyline, simplifyLine } from '../src/core/util';
import { applySnaps, laneTrack, snappedAt, variantKey, type Snap, type SnapData } from '../src/transit/laneShift';
import { tramTrack } from '../src/transit/tramTrack';
import { stopsAlong } from '../src/transit/transitMotion';
import { BBOX, toLocal } from './lib/proj.mjs';
import { readRoads } from './lib/road-files.mjs';

const DIR = 'public/data/world', CELL = 50, REACH = 45, STEP = 4;
/** polovina šířky autobusu s odstupem od obrubníku (m) */
const HALF = 1.45, TRAM_W = 3.2;
/** osa vozu v obousměrné ulici je nejméně tak daleko vpravo od středu; protisměrné trasy blíž než APART se přichytí obě (m) */
const RIGHT = 1.35, APART = 2.5;
/** `ISLAND`: tak dlouho před čelem zastávky (m) a `AFTER` za ním jede autobus po kolejích, aby ostrůvek minul; `KERB`: označník tak daleko od koleje už stojí u chodníku; odkud se úsek opravuje: osa vozu tak daleko za hranou vozovky (m; záporné = ještě na ní) */
const ISLAND = 62, AFTER = 18, KERB = 4.5, TRIGGER = 0.3, MARGIN = 60, RAMP = 28, STAY = 30;
const NOT_CAR = new Set(['footway', 'path', 'steps', 'cycleway', 'crossing', 'pedestrian', 'corridor', 'bridleway', 'platform', 'elevator', 'track']);
interface Seg { ax: number; az: number; bx: number; bz: number; l: number; w: number; id: number; tunnel: boolean; one: boolean; tram: boolean; /** pruh jen pro MHD na kolejích */ rails: boolean; cost: number }
interface Cand { x: number; z: number; id: number; tunnel: boolean; cost: number; total: number; from: number }

const [WEST, SOUTH] = toLocal(BBOX.south, BBOX.west), [EAST, NORTH] = toLocal(BBOX.north, BBOX.east);
const g = readRoads('public/data/roads.bin'), oneway = new Set<number>(), graph = new Set<number>(g.ways.id);
for (let i = 0; i < g.ways.id.length; i++) if (g.ways.flags[i] & (WAY.ONEWAY | WAY.ROUNDABOUT)) oneway.add(g.ways.id[i]);
const grid = new Map<string, Seg[]>();
for (const f of readdirSync(DIR)) if (/^t_-?\d+_-?\d+\.bin$/.test(f)) {
  const t = decodeTile(readFileSync(`${DIR}/${f}`)), rails = new Set(t.rails.map((q) => q.id));
  for (const r of [...t.roads.filter((q) => !NOT_CAR.has(q.t)), ...t.rails.filter((q) => q.t === 'tram').map((q) => ({ ...q, w: TRAM_W, bp: undefined }))]) {
    const tram = r.t === 'tram';
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const [ax, az, bx, bz] = [r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]], l = Math.hypot(bx - ax, bz - az), cells = new Set<string>();
      if (l < 0.05) continue;
      const s: Seg = { ax, az, bx, bz, l, w: r.w, id: r.id, tunnel: !!r.tunnel, one: tram || oneway.has(r.id) || rails.has(r.id) && !graph.has(r.id) /* pás jen pro MHD ve směru koleje */, tram, rails: !tram && rails.has(r.id), cost: r.t === 'service' ? 1.2 : tram ? 0.8 : 0 };
      for (let k = 0, n = Math.ceil(l / 20); k <= n; k++) cells.add(`${Math.floor((ax + (bx - ax) * k / n) / CELL)},${Math.floor((az + (bz - az) * k / n) / CELL)}`);
      for (const c of cells) if (grid.has(c)) grid.get(c)!.push(s); else grid.set(c, [s]);
    }
  }
}
const near = (x: number, z: number) => {
  const out = new Set<Seg>(), cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const s of grid.get(`${cx + a},${cz + b}`) ?? []) out.add(s);
  return out;
};
const foot = (s: Seg, x: number, z: number) => Math.max(0, Math.min(1, ((x - s.ax) * (s.bx - s.ax) + (z - s.az) * (s.bz - s.az)) / (s.l * s.l)));
/** vzdálenost osy vozu od hrany nejbližší vozovky; Infinity = v okolí žádná není */
const outside = (x: number, z: number) => {
  let d = Infinity;
  for (const s of near(x, z)) { const t = foot(s, x, z); d = Math.min(d, Math.hypot(x - s.ax - (s.bx - s.ax) * t, z - s.az - (s.bz - s.az) * t) - s.w / 2); }
  return d;
};
/** o kolik dál vpravo vozovka pokračuje souběžným pásem (odbočovací pruh, souběžná cesta) */
const beside = (x: number, z: number, dx: number, dz: number) => {
  const list = [...near(x, z)].filter((s) => !s.tram && !s.tunnel && Math.abs((s.bx - s.ax) * dx + (s.bz - s.az) * dz) > 0.9 * s.l);
  let d = 0;
  for (; d < 4; d += 0.1) { const px = x - dz * (d + 0.1), pz = z + dx * (d + 0.1); if (!list.some((s) => { const t = foot(s, px, pz); return Math.hypot(px - s.ax - (s.bx - s.ax) * t, pz - s.az - (s.bz - s.az) * t) < s.w / 2; })) break; }
  return d;
};
/** místa na okolních ulicích, kam se vůz může posunout, aby jel v pruhu svého směru */
function candidates(x: number, z: number, ux: number, uz: number, stop: boolean, island = false): Cand[] {
  const best = new Map<number, Cand>();
  for (const s of near(x, z)) {
    let dx = (s.bx - s.ax) / s.l, dz = (s.bz - s.az) / s.l, cos = dx * ux + dz * uz;
    if (island ? !s.tram || cos < 0.9 : s.one && cos < -0.2 || stop && s.tram) continue;
    if (cos < 0) { dx = -dx; dz = -dz; cos = -cos; }
    const t = foot(s, x, z), px = s.ax + (s.bx - s.ax) * t, pz = s.az + (s.bz - s.az) * t;
    // příčná poloha vpravo od osy; v obousměrné ulici jen pravá polovina, u zastávky u obrubníku
    const right = (x - px) * -dz + (z - pz) * dx, hi = s.tram || s.rails && !stop ? 0 : Math.max(s.w / 2 - (stop ? HALF + 0.05 : HALF), s.one ? 0 : RIGHT), lo = s.tram || s.rails && !stop ? 0 : s.one ? -Math.max(0, s.w / 2 - HALF) : Math.min(hi, Math.max(RIGHT, s.w / 4));
    const at = stop && !s.tram ? hi + beside(px - dz * s.w / 2, pz + dx * s.w / 2, dx, dz) : Math.max(lo, Math.min(hi, right)), qx = px - dz * at, qz = pz + dx * at, move = Math.hypot(qx - x, qz - z);
    if (move > REACH) continue;
    const cost = (move / 6) ** 2 + (1 - cos) * 10 + s.cost, old = best.get(s.id);
    if (!old || cost < old.cost) best.set(s.id, { x: qx, z: qz, id: s.id, tunnel: s.tunnel, cost, total: 0, from: -1 });
  }
  return [...best.values()].sort((a, b) => a.cost - b.cost).slice(0, 12);
}

/** Náhradní body trasy mezi metry `a` a `b`. Kde trasa vede tunelem nebo tam žádná vhodná ulice není, zůstane. */
function match(track: Polyline, a: number, b: number, stops: readonly number[], islands: readonly number[]): number[][] {
  // vzorky se kladou od lomových bodů trasy, společný úsek více linek pak vyjde bod po bodu stejně
  const marks = [a, ...track.cum.filter((c) => c > a + 0.01 && c < b - 0.01), b], where: number[] = [], cuts: number[] = [];
  for (let i = 1; i < marks.length; i++) {
    const l = marks[i] - marks[i - 1], m = Math.max(1, Math.round(l / STEP)), [x, z] = track.sample(marks[i - 1]);
    if (i > 1 && Math.abs(Math.round(x * 10) * 31 + Math.round(z * 10) * 17) % 6 === 0) cuts.push(where.length);
    for (let k = 0; k < m; k++) where.push(marks[i - 1] + l * k / m);
  }
  where.push(b);
  const n = where.length - 1, rows: Cand[][] = [], at: [number, number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const s = where[i], p = track.sample(s), q = track.sample(s - 5), r = track.sample(s + 5), l = Math.hypot(r[0] - q[0], r[1] - q[1]) || 1;
    at.push([p[0], p[1], s]);
    const row = candidates(p[0], p[1], (r[0] - q[0]) / l, (r[1] - q[1]) / l, stops.some((x) => s > x - 26 && s < x + 10), islands.some((x) => s > x - ISLAND && s < x + AFTER));
    row.push({ x: p[0], z: p[1], id: -1, tunnel: false, cost: STAY, total: 0, from: -1 });
    const prev = rows.at(-1);
    for (const c of row) {
      if (!prev) { c.total = c.cost; continue; }
      c.total = Infinity;
      prev.forEach((o, k) => {
        const jump = Math.max(0, Math.hypot(c.x - o.x, c.z - o.z) - STEP * 1.6), total = o.total + c.cost + (o.id === c.id ? 0 : 1.5) + jump * 0.8;
        if (total < c.total) { c.total = total; c.from = k; }
      });
    }
    rows.push(row);
  }
  const path: Cand[] = [];
  let k = rows[n].reduce((m, c, i, l) => c.total < l[m].total ? i : m, 0);
  for (let i = n; i >= 0; i--) { path[i] = rows[i][k]; k = path[i].from; }
  // plynulý posun: průměr z okolí ±10 m, na krajích úseku přechází do původní trasy
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    let mx = 0, mz = 0, m = 0;
    for (let j = -3; j <= 3; j++) { const c = Math.max(0, Math.min(n, i + j)), w = 4 - Math.abs(j); mx += (path[c].x - at[c][0]) * w; mz += (path[c].z - at[c][1]) * w; m += w; }
    const s = at[i][2], e = Math.min(a > 0 ? (s - a) / RAMP : 1, b < track.length ? (b - s) / RAMP : 1, 1), ease = e * e * (3 - 2 * e);
    out.push(at[i][0] + mx / m * ease, at[i][1] + mz / m * ease);
  }
  const atStop = (from: number, to: number) => stops.some((q) => q > from - 2 && q - 16 < to);
  // po částech: každá začíná v lomovém bodě a ukládá se jen jednou
  const ends = [0, ...cuts.filter((c) => c > 0 && c < n), n];
  return ends.slice(1).map((e, i) => { const p = simplifyLine(out.slice(ends[i] * 2, e * 2 + 2), atStop(where[ends[i]], where[e]) ? 0.08 : 0.2); return (e < n ? p.slice(0, -2) : p).map((v) => Math.round(v * 10)); });
}

/** označníky z OSM podle čísla zastávky PID */
const osm = JSON.parse(readFileSync(process.argv.find((q) => q.startsWith('--osm='))?.slice(6) ?? 'data-raw/osm.json', 'utf8')), poles = new Map<string, [number, number][]>();
for (const e of osm.elements ?? osm) if (e.type === 'node' && e.tags?.['ref:PID'] && e.tags.public_transport !== 'stop_position') for (const id of e.tags['ref:PID'].split(';')) poles.set(id.trim(), [...poles.get(id.trim()) ?? [], toLocal(e.lat, e.lon)]);

const reasons = new Map<string, string>(), why = (id: string, text: string) => { if (!reasons.has(id)) reasons.set(id, text); };
const { routes } = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
/** zastávky, kde na stejném místě staví i tramvaj */
const shared = new Set(routes.filter((r) => r.mode === 'tram').flatMap((r) => r.variants.flatMap((v) => v.stops.map((q) => q.id))));
/** Má vůz na zastávce v metru `s` přijet blíž k obrubníku? */
function pullIn(track: Polyline, s: number, id: string): boolean {
  const [x, z, h] = track.sample(Math.max(4, s - 3)), rx = -Math.cos(h), rz = Math.sin(h);
  // sdílený označník ve vozovce = ostrůvek u kolejí, vlevo od vozu = nástup z druhé strany
  if (poles.get(id)?.some(([a, b]) => Math.hypot(a - x, b - z) < 25 && (shared.has(id) && outside(a, b) < -1 || (a - x) * rx + (b - z) * rz < 0))) { why(id, `sloupek ${poles.get(id)!.map(([a, b]) => `${outside(a, b).toFixed(1)}/${((a - x) * rx + (b - z) * rz).toFixed(1)}`)}`); return false; }
  const [q] = candidates(x, z, rz, -rx, true);
  if (!q || q.tunnel) return false;
  const move = (q.x - x) * rx + (q.z - z) * rz;
  if (Math.abs(move) >= 9) why(id, `daleko ${move.toFixed(1)}`);
  return Math.abs(move) > 0.12 && Math.abs(move) < 9;
}

/** Leží mezi vozem a kolejí jeho směru ostrůvek, u kterého staví i tramvaj? Autobus tam jede po kolejích, jinak by stál za ním. */
function atIsland(track: Polyline, s: number, id: string): boolean {
  if (!shared.has(id)) return false;
  const [x, z, h] = track.sample(Math.max(4, s - 3)), rx = -Math.cos(h), rz = Math.sin(h), [q] = candidates(x, z, rz, -rx, true, true);
  if (!q || q.tunnel) return false;
  // označník dál u chodníku = autobus tam má vlastní místo mimo koleje (Vítězné náměstí, Želivského)
  if (poles.get(id)?.some(([a, b]) => Math.hypot(a - x, b - z) < 25 && (a - q.x) * rx + (b - q.z) * rz > KERB)) return false;
  const left = -((q.x - x) * rx + (q.z - z) * rz);
  if (left > 0.12 && left < 9) why(id, `koleje ${left.toFixed(1)} m vlevo`);
  return left > 0.12 && left < 9;
}

function snapsFor(pts: number[], stopList: { id?: string; x: number; z: number }[], forced: readonly number[]): { a: number; b: number; parts: number[][] }[] {
  const track = new Polyline(pts), all = stopsAlong(track, stopList), ranges: [number, number][] = [], islands = all.filter((s, i) => atIsland(track, s, stopList[i].id ?? '')),
    stops = all.filter((s, i) => !islands.includes(s) && pullIn(track, s, stopList[i].id ?? ''));
  const inMap = (s: number) => { const [x, z] = track.sample(s); return x > WEST && x < EAST && z > NORTH && z < SOUTH; };
  const add = (from: number, to: number) => {
    // kraje v lomových bodech trasy: linky se společnou trasou pak mají společný i opravený úsek
    ranges.push([track.cum.findLast((c) => c <= from && c > from - 200) ?? Math.max(0, from), track.cum.find((c) => c >= to && c < to + 200) ?? Math.min(track.length, to)]);
  };
  for (let s = 0; s <= track.length; s += 2) {
    const [x, z] = track.sample(s), d = outside(x, z);
    if (d > TRIGGER && d < Infinity && inMap(s)) add(s - MARGIN, s + MARGIN); // za hranou mapy silnice končí
  }
  for (const s of stops) if (inMap(s)) add(s - 26 - RAMP, s + 10 + RAMP);
  for (const s of islands) if (inMap(s)) add(s - ISLAND - RAMP, s + AFTER + RAMP);
  for (const s of forced) if (inMap(s)) add(s - 30, s + 30);
  const joined: [number, number][] = [];
  for (const q of ranges.sort((m, n) => m[0] - n[0])) { const last = joined.at(-1); if (last && q[0] <= last[1]) last[1] = Math.max(last[1], q[1]); else joined.push([...q]); }
  return joined.map(([a, b]) => ({ a: Math.round(a * 10) / 10, b: Math.round(b * 10) / 10, parts: match(track, a, b, stops, islands) }));
}

type Snaps = ReturnType<typeof snapsFor>;
interface Line { key: string; pts: number[]; track: Polyline; stops: { id?: string; x: number; z: number }[]; forced: Set<number>; snaps: Snaps }
const full = (q: Snaps): Snap[] => q.map(({ a, b, parts }) => [a, b, ...parts.flat().map((v) => v / 10)]);
const lines: Line[] = routes.filter((r) => r.mode === 'bus' || r.mode === 'trolleybus').flatMap((r) => r.variants.filter((v) => v.shape.length >= 4).map((v) => {
  const pts = laneTrack(r, v);
  return { key: variantKey(r, v), pts, track: new Polyline(pts), stops: v.stops, forced: new Set<number>(), snaps: snapsFor(pts, v.stops, []) };
}));
const trams = routes.filter((r) => r.mode === 'tram').flatMap((r) => r.variants.filter((v) => v.shape.length >= 4).map((v) => new Polyline(tramTrack(r, v))));
/** Kde jede jen jeden směr přichycený a druhý po ose ulice, vozy by se neminuly: přichytí se tam oba. Vrací počet nových míst. */
function separate(): number {
  const cells = new Map<string, number[][]>(), key = (x: number, z: number, i = 0, j = 0) => `${Math.floor(x / 4) + i},${Math.floor(z / 4) + j}`, spots: { line: Line; s: number; p: number[] }[] = [];
  const put = (track: Polyline, s: number) => { const [x, z, h] = track.sample(s), p = [x, z, Math.sin(h), Math.cos(h)], k = key(x, z); if (cells.has(k)) cells.get(k)!.push(p); else cells.set(k, [p]); return p; };
  for (const t of trams) for (let s = 0; s < t.length; s += 2) put(t, s);
  for (const line of lines) {
    const snaps = full(line.snaps), track = new Polyline(applySnaps(line.pts, snaps));
    for (let s = 0; s < line.track.length; s += 2) spots.push({ line, s, p: put(track, snappedAt(s, snaps)) });
  }
  const touched = new Set<Line>();
  let added = 0;
  for (const { line, s, p } of spots) {
    if (line.forced.has(s)) continue;
    let hit = false;
    for (let i = -1; i <= 1 && !hit; i++) for (let j = -1; j <= 1 && !hit; j++) hit = (cells.get(key(p[0], p[1], i, j)) ?? []).some((q) => q[2] * p[2] + q[3] * p[3] < -0.8 && Math.hypot(q[0] - p[0], q[1] - p[1]) < APART);
    if (hit) { line.forced.add(s); touched.add(line); added++; }
  }
  for (const line of touched) line.snaps = snapsFor(line.pts, line.stops, [...line.forced]);
  return added;
}
for (let k = 0; k < 4; k++) { const n = separate(); console.log(`protisměry blíž než ${APART} m: ${n * 2} m tras`); if (!n) break; }

const out: SnapData = { parts: [], use: {} }, index = new Map<string, number>();
let count = 0;
for (const { key, snaps } of lines) {
  const use: number[][] = [];
  for (const { a, b, parts } of snaps) {
    use.push([a, b, ...parts.map((dm) => {
      const part = dm.map((q, i) => i < 2 ? q : q - dm[i - 2]), text = part.join();
      if (!index.has(text)) { index.set(text, out.parts.length); out.parts.push(part); }
      return index.get(text)!;
    })]);
    count++;
  }
  if (use.length) out.use[key] = use;
}
writeFileSync('src/transit/busSnaps.json', `{"parts":[\n${out.parts.map((p) => JSON.stringify(p)).join(',\n')}\n],"use":{\n${Object.entries(out.use).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}\n}}\n`);
console.log(`${Object.keys(out.use).length} tras, ${count} úseků, různých částí ${out.parts.length}`);
if (process.argv.includes('--list')) for (const [id, text] of reasons) console.log(id, text);
