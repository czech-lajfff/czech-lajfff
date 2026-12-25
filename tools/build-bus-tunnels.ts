// Úseky tras autobusů a trolejbusů, které vedou silničním tunelem → src/transit/busTunnels.json.
// npx vite-node tools/build-bus-tunnels.ts (po každé změně public/data/transit.json, laneShifts.json nebo silnic v dlaždicích)
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import type { TransitData } from '../src/data/types';
import { decodeTile } from '../src/data/worldCodec.mjs';
import { Polyline } from '../src/core/util';
import { roadTrack } from '../src/transit/laneShift';
import { stopsAlong } from '../src/transit/transitMotion';
import { tunnelRanges, type TunnelSeg } from '../src/transit/busTunnels';

const DIR = 'public/data/world', CELL = 50, grid = new Map<string, TunnelSeg[]>();
const NOT_CAR = new Set(['footway', 'path', 'steps', 'cycleway', 'crossing', 'pedestrian', 'corridor', 'platform', 'track']);
for (const f of readdirSync(DIR)) if (/^t_-?\d+_-?\d+\.bin$/.test(f)) for (const r of decodeTile(readFileSync(`${DIR}/${f}`)).roads) {
  if (NOT_CAR.has(r.t)) continue;
  for (let i = 0; i + 3 < r.p.length; i += 2) {
    const s: TunnelSeg = { ax: r.p[i], az: r.p[i + 1], bx: r.p[i + 2], bz: r.p[i + 3], tunnel: !!r.tunnel }, cells = new Set<string>();
    for (let k = 0, n = Math.ceil(Math.hypot(s.bx - s.ax, s.bz - s.az) / 20) || 1; k <= n; k++) cells.add(`${Math.floor((s.ax + (s.bx - s.ax) * k / n) / CELL)},${Math.floor((s.az + (s.bz - s.az) * k / n) / CELL)}`);
    for (const c of cells) if (grid.has(c)) grid.get(c)!.push(s); else grid.set(c, [s]);
  }
}
const ends = new Map<string, number>(); // 1 = konec tunelu, 2 = bod silnice na povrchu
for (const list of grid.values()) for (const g of list) for (const [x, z] of [[g.ax, g.az], [g.bx, g.bz]]) ends.set(`${x},${z}`, (ends.get(`${x},${z}`) ?? 0) | (g.tunnel ? 1 : 2));
const mouths = [...ends].filter(([, v]) => v === 3).map(([k]) => k.split(',').map(Number) as [number, number]);
const mouth = (x: number, z: number, reach: number) => mouths.some(([a, b]) => Math.abs(a - x) < reach && Math.hypot(a - x, b - z) < reach);
const near = (x: number, z: number) => {
  const out: TunnelSeg[] = [], cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) out.push(...grid.get(`${cx + a},${cz + b}`) ?? []);
  return out;
};
const { routes } = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData, out: Record<string, [number, number][]> = {};
for (const r of routes) if (r.mode === 'bus' || r.mode === 'trolleybus') for (const v of r.variants) if (v.shape.length >= 4) {
  const track = new Polyline(roadTrack(r, v)), ranges = tunnelRanges(track, { near, mouth }, stopsAlong(track, v.stops));
  if (!ranges.length) continue;
  out[`${r.id}/${v.dir}`] = ranges;
  if (process.argv.includes('--list')) for (const [a, b] of ranges) { const p = track.sample(a), q = track.sample(b); console.log(r.short, v.dir, (b - a).toFixed(0), 'm', p.slice(0, 2).map(Math.round).join(';'), '→', q.slice(0, 2).map(Math.round).join(';')); }
}
if (!process.argv.includes('--list')) writeFileSync('src/transit/busTunnels.json', `{\n${Object.entries(out).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}\n}\n`);
console.log(`${Object.keys(out).length} tras`);
