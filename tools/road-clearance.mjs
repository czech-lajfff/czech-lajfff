// Kde vozovka nebo dopočítaný chodník zasahuje do domu: node tools/road-clearance.mjs [--world=adresář] [--roads=soubor] [--top=5] [--json=výstup]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { decodeTile } from '../src/data/worldCodec.mjs';
import { readRoads } from './lib/road-files.mjs';
import { toLatLon } from './lib/proj.mjs';
import { BuildingEdges, clearanceAlong, CARRIAGE, fitWidth, WALK_W, WALK_MIN_W } from './lib/roadFit.mjs';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const dir = arg('world', 'public/data/world'), graph = readRoads(arg('roads', 'public/data/roads.bin'));
const ways = new Map(Array.from(graph.ways.id, (id, i) => [Number(id), { flags: graph.ways.flags[i], w: graph.ways.w[i], lanes: graph.ways.lanes[i] }])), roads = new Map(), blds = new Map(), rails = new Map();
for (const f of readdirSync(dir)) {
  if (!f.startsWith('t_')) continue;
  const t = decodeTile(readFileSync(`${dir}/${f}`));
  for (const b of t.buildings) blds.set(`${b.id}:${b.p[0]}:${b.p[1]}`, b);
  for (const r of t.rails) rails.set(r.id, r);
  for (const r of t.roads) roads.set(`${r.id}:${r.p[0]}:${r.p[1]}:${r.p.length}`, r);
}
const edges = new BuildingEdges(blds.values()), out = [];
let km = 0;
const trams = new BuildingEdges([]), dry = process.argv.includes('--fit'), done = new Map();
for (const r of rails.values()) if (r.t === "tram" && !r.bridge && !r.tunnel) trams.addLine(r.p);
for (const r of roads.values()) {
  if (r.bridge || r.tunnel || r.bp || !CARRIAGE.has(r.t)) continue;
  const w = ways.get(r.id), base = r.t.replace('_link', ''), sw = WALK_W[base] ?? WALK_MIN_W;
  const clear = clearanceAlong(r.p, edges);
  if (dry && w) {
    const fit = fitWidth({ w: r.w, cls: r.t, lanes: w.lanes, oneway: !!(w.flags & 1), walkL: w.flags & 2, walkR: w.flags & 4, clear, tracks: clearanceAlong(r.p, trams) });
    if (fit < r.w) done.set(r.id, [r.t, r.w, fit]);
    r.w = fit;
  }
  for (const s of clear) {
    km += s.len / 1000;
    for (const [side, d, bit] of [['vlevo', s.left, 2], ['vpravo', s.right, 4]]) {
      const walk = (w?.flags ?? 0) & bit && base !== 'motorway' && base !== 'trunk' ? sw : 0;
      const road = r.w / 2 - d, foot = walk ? r.w / 2 + walk - d : 0;
      if (road > 0.1 || foot > 0.1) out.push({ id: r.id, name: r.name ?? '', t: r.t, w: r.w, side, x: s.x, z: s.z, len: s.len, road: Math.max(0, road), foot: Math.max(0, foot) });
    }
  }
}
// místo = souvislý úsek jedné strany jedné cesty
const spots = [];
for (const o of out) {
  const last = spots.findLast?.((s) => s.id === o.id && s.side === o.side) ?? spots.filter((s) => s.id === o.id && s.side === o.side).at(-1);
  if (last && Math.hypot(last.x1 - o.x, last.z1 - o.z) < 5) { last.x1 = o.x; last.z1 = o.z; last.len += o.len; last.area += o.len * Math.max(o.road, o.foot); if (Math.max(o.road, o.foot) > last.max) { last.max = Math.max(o.road, o.foot); last.x = o.x; last.z = o.z; } last.road = Math.max(last.road, o.road); }
  else spots.push({ ...o, x1: o.x, z1: o.z, max: Math.max(o.road, o.foot), area: o.len * Math.max(o.road, o.foot) });
}
if (dry) { const by = {}; for (const [t, a, b] of done.values()) { (by[t] ??= []).push(a - b); } for (const [t, l] of Object.entries(by)) console.log(`  zúženo ${t}: ${l.length} cest, průměr ${(l.reduce((a, b) => a + b) / l.length).toFixed(1)} m`); }
const sum = (l, f) => l.reduce((a, b) => a + f(b), 0), inRoad = spots.filter((s) => s.road > 0.1);
console.log(`vozovky ${km.toFixed(0)} km · míst ${spots.length} (${(sum(spots, (s) => s.len) / 1000).toFixed(1)} km), z toho vozovka v domě ${inRoad.length} · přes 1 m ${spots.filter((s) => s.max > 1).length}`);
for (const s of [...spots].sort((a, b) => b.area - a.area).slice(0, +arg('top', 5))) {
  const [lat, lon] = toLatLon(s.x, s.z);
  console.log(`${s.name || s.id} (${s.id}, ${s.t}, ${s.w} m) ${s.side}: ${s.max.toFixed(1)} m do domu, vozovka ${s.road.toFixed(1)} m, délka ${s.len.toFixed(0)} m · ${lat.toFixed(5)}, ${lon.toFixed(5)}`);
}
if (arg('json')) writeFileSync(arg('json'), JSON.stringify(spots));
