// Trasy autobusů a trolejbusů proti vydaným dlaždicím: metry uvnitř půdorysů domů a metry mimo vozovku o víc než 2 m.
// Trasy se berou tak, jak po nich vozy jezdí (roadTrack). Úseky z busTunnels.json se vynechají.
// Spuštění: npx vite-node tests/dev/bus-routes.ts [-- --worst=10]
import { readdirSync, readFileSync } from 'node:fs';
import { Polyline, pointInRing } from '../../src/core/util';
import { stopsAlong } from '../../src/transit/transitMotion';
import { busTunnels } from '../../src/transit/busTunnels';
import { roadTrack } from '../../src/transit/laneShift';
import { decodeTile } from '../../src/data/worldCodec.mjs';
// @ts-expect-error sdílený modul bez deklarací
import { BBOX, toLocal } from '../../tools/lib/proj.mjs';

const [WEST, SOUTH] = toLocal(BBOX.south, BBOX.west), [EAST, NORTH] = toLocal(BBOX.north, BBOX.east);
const TRAM_W = 3.2, STEP = 2, CELL = 25, FREE = 2;
const NOT_CAR = new Set(['footway', 'path', 'steps', 'cycleway', 'crossing', 'corridor', 'bridleway', 'platform', 'elevator', 'track']);
type Seg = { ax: number; az: number; bx: number; bz: number; w: number; id: number; tunnel: boolean; pass: boolean };
const key = (x: number, z: number) => Math.floor(x / CELL) * 100003 + Math.floor(z / CELL);
const segs = new Map<number, Seg[]>(), houses = new Map<number, { id: number; p: Float32Array; holes?: Float32Array[]; minH?: number; t?: string }[]>();
const tiles = new Set<string>();
const put = <T>(m: Map<number, T[]>, k: number, v: T) => { const l = m.get(k); if (l) { if (!l.includes(v)) l.push(v); } else m.set(k, [v]); };
const dir = 'public/data/world/';
for (const f of readdirSync(dir)) {
  const m = f.match(/^t_(-?\d+)_(-?\d+)\.bin$/);
  if (!m) continue;
  tiles.add(`${m[1]},${m[2]}`);
  const t = decodeTile(Uint8Array.from(readFileSync(dir + f)).buffer) as any;
  for (const b of t.buildings) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < b.p.length; i += 2) { x0 = Math.min(x0, b.p[i]); x1 = Math.max(x1, b.p[i]); z0 = Math.min(z0, b.p[i + 1]); z1 = Math.max(z1, b.p[i + 1]); }
    for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++) for (let z = Math.floor(z0 / CELL); z <= Math.floor(z1 / CELL); z++) put(houses, x * 100003 + z, b);
  }
  // společný pás tramvají a autobusů je vozovka také (Nádražní u Lihovaru)
  for (const r of [...t.roads, ...t.rails.filter((q: any) => q.t === 'tram').map((q: any) => ({ ...q, w: TRAM_W, t: 'tram' }))]) {
    if (NOT_CAR.has(r.t)) continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const s: Seg = { ax: r.p[i], az: r.p[i + 1], bx: r.p[i + 2], bz: r.p[i + 3], w: r.w ?? 3, id: r.id, tunnel: !!r.tunnel, pass: !!r.bp };
      const n = Math.max(1, Math.ceil(Math.hypot(s.bx - s.ax, s.bz - s.az) / 10));
      for (let k = 0; k <= n; k++) { const x = s.ax + (s.bx - s.ax) * k / n, z = s.az + (s.bz - s.az) * k / n; for (const dx of [-CELL, 0, CELL]) for (const dz of [-CELL, 0, CELL]) put(segs, key(x + dx, z + dz), s); }
    }
  }
}
const away = (s: Seg, x: number, z: number) => {
  const dx = s.bx - s.ax, dz = s.bz - s.az, t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) - s.w / 2;
};
export function measure(routes: any[]) {
  const spots = new Map<string, { m: number; kind: string; lines: Set<string>; x: number; z: number; worst: number; id: number }>();
  const sum = { total: 0, house: 0, off: 0, tunnel: 0, tunnelHouse: 0, under: 0, edge: 0 };
  for (const r of routes) if (r.mode === 'bus' || r.mode === 'trolleybus') for (const v of r.variants) {
    const p = roadTrack(r, v), hidden = busTunnels(r, v) ?? [];
    let along = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const len = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]), n = Math.max(1, Math.round(len / STEP)), d = len / n, from = along;
      along += len;
      for (let k = 0; k < n; k++) {
        const x = p[i] + (p[i + 2] - p[i]) * (k + 0.5) / n, z = p[i + 1] + (p[i + 3] - p[i + 1]) * (k + 0.5) / n;
        if (!tiles.has(`${Math.floor(x / 500)},${Math.floor(z / 500)}`)) continue;
        sum.total += d;
        const at = from + (k + 0.5) * d;
        if (hidden.some(([a, b]) => at >= a && at <= b)) { sum.under += d; continue; }
        let near = 99, low = 99, pass = false;
        for (const s of segs.get(key(x, z)) ?? []) { const a = away(s, x, z); if (s.tunnel) low = Math.min(low, a); else { near = Math.min(near, a); if (s.pass && a < 1) pass = true; } }
        // na okraji mapy silnice v datech nejsou, není s čím srovnávat
        if (near === 99 && low === 99 || near > FREE && (x < WEST || x > EAST || z < NORTH || z > SOUTH)) { sum.edge += d; sum.total -= d; continue; }
        const b = pass ? undefined : (houses.get(key(x, z)) ?? []).find((h) => !h.minH && h.t !== 'roof' && pointInRing(x, z, h.p) && !h.holes?.some((o) => pointInRing(x, z, o)));
        const tunnel = low <= FREE && near > FREE;
        if (tunnel) { sum.tunnel += d; if (b) sum.tunnelHouse += d; } else { if (b) sum.house += d; if (near > FREE) sum.off += d; }
        const kind = tunnel ? 'tunel' : b ? 'dům' : near > FREE ? 'mimo vozovku' : '';
        if (!kind) continue;
        const cell = `${kind} ${Math.round(x / 60)},${Math.round(z / 60)}`, q = spots.get(cell) ?? { m: 0, kind, lines: new Set(), x, z, worst: 0, id: b?.id ?? 0 };
        q.m += d; q.lines.add(`${r.short}/${v.dir}`); if (near > q.worst) { q.worst = near; q.x = x; q.z = z; } spots.set(cell, q);
      }
    }
  }
  return { sum, spots: [...spots.values()] };
}
const { sum, spots } = measure(JSON.parse(readFileSync('public/data/transit.json', 'utf8')).routes);
const pct = (v: number) => `${v.toFixed(0)} m (${(100 * v / sum.total).toFixed(2)} %)`;
console.log(`pod zemí ${sum.under.toFixed(0)} m · bez silnic v datech ${sum.edge.toFixed(0)} m · celkem ${(sum.total / 1000).toFixed(0)} km · v domech ${pct(sum.house)} · mimo vozovku ${pct(sum.off)} · v tunelu ${pct(sum.tunnel)}, z toho pod domy ${pct(sum.tunnelHouse)}`);
const worst = Number(process.argv.find((a) => a.startsWith('--worst='))?.slice(8) ?? 10);
for (const kind of ['dům', 'mimo vozovku', 'tunel']) {
  console.log(kind);
  for (const s of spots.filter((q) => q.kind === kind).sort((a, b) => b.m - a.m).slice(0, worst)) console.log(`  ${s.m.toFixed(0)} m součet, ${(s.m / s.lines.size).toFixed(0)} m na trasu · [${s.x.toFixed(0)}; ${s.z.toFixed(0)}] · ${s.worst.toFixed(1)} m od vozovky · ${s.id || ''} · ${[...s.lines].join(' ')}`);
}

// zastávky: mezera mezi pravým bokem vozu a krajem vozovky vpravo; sdílené s tramvají (stejný označník) se počítají zvlášť
const { routes } = JSON.parse(readFileSync('public/data/transit.json', 'utf8')), BODY = 1.275;
const tramStops = new Set<string>(routes.filter((r: any) => r.mode === 'tram').flatMap((r: any) => r.variants.flatMap((v: any) => v.stops.map((s: any) => s.id))));
const stops = new Map<string, { gap: number; name: string; lines: Set<string>; x: number; z: number; tram: boolean; onTrack: boolean; pole: number }>();
for (const r of routes) if (r.mode === 'bus' || r.mode === 'trolleybus') for (const v of r.variants) {
  const track = new Polyline(roadTrack(r, v)), along = stopsAlong(track, v.stops);
  v.stops.forEach((st: any, i: number) => {
    const s = Math.max(4, along[i] - 3), [x, z, h] = track.sample(s), rx = -Math.cos(h), rz = Math.sin(h);
    if (x < WEST || x > EAST || z < NORTH || z > SOUTH) return;
    const inside = (px: number, pz: number, tram: boolean) => (segs.get(key(px, pz)) ?? []).some((q) => (q.w === TRAM_W) === tram && !q.tunnel && Math.abs((q.bx - q.ax) * rz - (q.bz - q.az) * rx) > 0.9 * Math.hypot(q.bx - q.ax, q.bz - q.az) && away(q, px, pz) <= 0);
    let d = 0;
    if (inside(x, z, false)) while (d < 20 && inside(x + rx * (d + 0.1), z + rz * (d + 0.1), false)) d += 0.1; else while (d > -10 && !inside(x + rx * (d - 0.1), z + rz * (d - 0.1), false)) d -= 0.1;
    const gap = d - BODY, id = `${st.id}`, old = stops.get(id);
    if (old) old.lines.add(r.short);
    if (!old || Math.abs(gap) > Math.abs(old.gap)) stops.set(id, { gap, name: st.name, lines: old?.lines ?? new Set([r.short]), x, z, pole: (st.x - x) * rx + (st.z - z) * rz, tram: tramStops.has(st.id), onTrack: (segs.get(key(x, z)) ?? []).some((q) => q.w === TRAM_W && away(q, x, z) < -0.8) });
  });
}
for (const tram of [false, true]) {
  const l = [...stops.values()].filter((q) => q.tram === tram), n = (f: (g: number) => boolean) => l.filter((q) => f(q.gap)).length;
  console.log(`zastávky ${tram ? 'sdílené s tramvají' : 'jen autobusové'}: ${l.length} · do 0,3 m ${n((g) => g >= -0.15 && g <= 0.35)} · 0,3–1 m ${n((g) => g > 0.35 && g <= 1)} · 1–3 m ${n((g) => g > 1 && g <= 3)} · přes 3 m ${n((g) => g > 3)} · přes obrubník ${n((g) => g < -0.15)} · na kolejích ${l.filter((q) => q.onTrack).length}`);
  for (const q of l.sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap)).slice(0, worst)) console.log(`  ${q.gap.toFixed(1)} m · ${q.name} [${q.x.toFixed(0)}; ${q.z.toFixed(0)}] · ${[...q.lines].join(' ')}`);
}
for (const [id, q] of stops) if (q.lines.has('207')) console.log('207', id, q.name, q.gap.toFixed(1), q.tram ? 'sdílená' : '', q.onTrack ? 'na kolejích' : '');
