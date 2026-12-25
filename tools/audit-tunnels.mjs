// Čtecí inventura distribuovaných dat, bez přístupu k síti.
import { readFileSync, readdirSync } from 'node:fs';
import { decodeTile, decodeTerrain } from '../src/data/worldCodec.mjs';
import { decodeRoads } from '../src/data/roadCodec.mjs';

const data = new URL('../public/data/', import.meta.url);
const read = file => readFileSync(new URL(file, data));
const graph = new Set(decodeRoads(read('roads.bin'), null).ways.id);
const terrain = decodeTerrain(read('terrain.bin'));
const pieces = [];
const ways = new Map();
for (const file of readdirSync(new URL('world/', data)).filter(f => /^t_.*\.bin$/.test(f))) {
  for (const r of decodeTile(read('world/' + file)).roads) if (r.tunnel) { ways.set(r.id, r); pieces.push(r); }
}
console.log('Unikátních cest s příznakem tunnel:', ways.size, 'z toho v grafu:', [...ways.keys()].filter(id => graph.has(id)).length);
const motor = [...ways.values()].filter(r => /^(trunk|primary|secondary|tertiary|motorway)(_link)?$|^(service|unclassified|residential|living_street)$/.test(r.t));
console.log('Kandidáti motorových tříd:', motor.length);
const {x0,z0,cell,nx,heights} = terrain;
function point(p,i) {
  const x = p[i], z = p[i+1], u = (x-x0)/cell, v = (z-z0)/cell;
  const a = Math.floor(u), b = Math.floor(v), s = u-a, t = v-b, k = b*nx+a;
  const y = (heights[k]*(1-s)+heights[k+1]*s)*(1-t)+(heights[k+nx]*(1-s)+heights[k+nx+1]*s)*t;
  return [x,z,y].map(Math.round).join(',');
}
// Spojit konce dílů (i na švech dlaždic), nikoliv souběžné tubusy.
const ids = new Set(motor.map(r => r.id));
const groups = new Map();
for (const r of pieces) {
  if (!ids.has(r.id) || (!/tunel/i.test(r.name ?? '') && !process.argv.includes('--all'))) continue;
  const key = [r.name ?? '—', r.t, ...(process.argv.includes('--ways') ? [r.id] : [])].join(':');
  if (!groups.has(key)) groups.set(key, { ends: new Map(), length: 0, ids: new Set() });
  const g = groups.get(key), p = r.p;
  g.ids.add(r.id);
  for (const i of [0,p.length-2]) {
    const k = [p[i],p[i+1]].map(v => Math.round(v*10)).join(',');
    if (g.ends.has(k)) g.ends.delete(k); else g.ends.set(k,point(p,i));
  }
  for (let i=2;i<p.length;i+=2) g.length += Math.hypot(p[i]-p[i-2],p[i+1]-p[i-1]);
}
for (const [name,g] of groups) console.log(name, Math.round(g.length), [...g.ends.values()].join('; '), [...g.ids].join(','));
