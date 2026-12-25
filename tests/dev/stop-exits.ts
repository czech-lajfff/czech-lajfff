// Výstup z tramvají, autobusů a trolejbusů nad vydanými dlaždicemi: kolik zastávek vede do vozovky nebo k zaparkovanému autu,
// dřív (2,8 m vpravo od vozu) a teď (transitWalkExit). Spuštění: npx vite-node tests/dev/stop-exits.ts
import { readdirSync, readFileSync } from 'node:fs';
import { Polyline } from '../../src/core/util';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { roadTrack } from '../../src/transit/laneShift';
import { onRoad } from '../../src/transit/tramClearance';
import { tramTrack } from '../../src/transit/tramTrack';
import { transitWalkExit } from '../../src/transit/transitExit';
import { stopsAlong } from '../../src/transit/transitMotion';

const dir = 'public/data/world/', tiles = new Map<string, { roads: any[]; cars: ArrayLike<number> }>();
for (const f of readdirSync(dir)) { const m = f.match(/^t_(-?\d+)_(-?\d+)\.bin$/); if (m) { const t = decodeTile(Uint8Array.from(readFileSync(dir + f)).buffer) as any; tiles.set(`${m[1]},${m[2]}`, { roads: t.roads, cars: t.cars ?? [] }); } }
const tile = (x: number, z: number) => tiles.get(`${Math.floor(x / 500)},${Math.floor(z / 500)}`);
const road = (x: number, z: number, margin: number) => onRoad(tile(x, z)?.roads ?? [], x, z, margin);
const byCar = (x: number, z: number) => { const c = tile(x, z)?.cars ?? []; for (let i = 0; i < c.length; i += 3) if (Math.hypot(c[i] - x, c[i + 1] - z) < 1.9) return true; return false; };
const flat = { groundAt: () => ({ y: 0, water: false }), inside: () => false, resolve: () => ({ hit: false }), blocksExit: () => false } as any;
const { routes } = JSON.parse(readFileSync('public/data/transit.json', 'utf8')), seen = new Set<string>();
const out: Record<string, number[]> = { tram: [0, 0, 0, 0, 0, 0], bus: [0, 0, 0, 0, 0, 0] };
for (const r of routes) if (['tram', 'bus', 'trolleybus'].includes(r.mode)) for (const v of r.variants) {
  if (v.shape.length < 4) continue;
  const track = new Polyline(r.mode === 'tram' ? tramTrack(r, v) : roadTrack(r, v)), kind = r.mode === 'tram' ? 'tram' : 'bus', half = r.mode === 'tram' ? 15 : 6;
  stopsAlong(track, v.stops).forEach((s, i) => {
    const key = `${kind} ${v.stops[i].id}`, [x, z, h] = track.sample(Math.max(half, s) - half);
    if (seen.has(key) || !tile(x, z)) return;
    seen.add(key);
    const q = out[kind], ox = x - Math.cos(h) * 2.8, oz = z + Math.sin(h) * 2.8, now = transitWalkExit(flat, { x, y: 0, z }, h, road);
    q[0]++; if (road(ox, oz, 0)) q[1]++; if (byCar(ox, oz)) q[2]++;
    if (!now) q[3]++; if (now && byCar(now.x, now.z)) q[4]++; if (now && Math.hypot(now.x - x, now.z - z) > 6) q[5]++;
  });
}
for (const [kind, q] of Object.entries(out)) console.log(`${kind}: ${q[0]} zastávek · dřív do vozovky ${q[1]}, k autu do 1,9 m ${q[2]} · teď bez chodníku v dosahu ${q[3]}, k autu do 1,9 m ${q[4]}, dál než 6 m od osy vozu ${q[5]}`);
