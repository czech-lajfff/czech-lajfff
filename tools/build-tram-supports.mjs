// Rozvěšení tramvajové troleje nad skutečnými kolejemi z městských dlaždic (OSM).
// node tools/build-tram-supports.mjs /cesta/praha.osm.pbf  (potřebuje osmium-tool)
// Vstup bodů: Geofabrik, https://download.geofabrik.de/europe/czech-republic/praha.html
// Data © přispěvatelé OpenStreetMap, ODbL. Bez dodatečných dotazů ze hry.
import { checkManifestForBuild } from './data-manifest.mjs';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { decodeTile } from '../src/data/worldCodec.mjs';
import { toLocal } from './lib/proj.mjs';

const pbf = process.argv.slice(2).find((arg) => arg !== '--check-manifest');
if (!pbf) throw Error('Zadej výřez OSM Praha (.pbf).');
await checkManifestForBuild('data-raw', [pbf]);
const dir = 'public/data/world/',
  grid = 32;
const key = (x, z) => (Math.floor(x / grid) + 1024) * 4096 + Math.floor(z / grid) + 1024;
class Index {
  map = new Map();
  add(obj, x, z, bx = x, bz = z) {
    for (let i = Math.floor(Math.min(x, bx) / grid); i <= Math.floor(Math.max(x, bx) / grid); i++)
      for (let j = Math.floor(Math.min(z, bz) / grid); j <= Math.floor(Math.max(z, bz) / grid); j++) {
        const k = key(i * grid, j * grid),
          list = this.map.get(k) ?? [];
        list.push(obj);
        this.map.set(k, list);
      }
  }
  near(x, z, r) {
    const out = new Set();
    for (let i = Math.floor((x - r) / grid); i <= Math.floor((x + r) / grid); i++)
      for (let j = Math.floor((z - r) / grid); j <= Math.floor((z + r) / grid); j++)
        for (const v of this.map.get(key(i * grid, j * grid)) ?? []) out.add(v);
    return out;
  }
}
function foot(e, x, z) {
  const u = Math.max(0, Math.min(1, ((x - e.x) * e.dx + (z - e.z) * e.dz) / e.len));
  const px = e.x + u * e.dx * e.len,
    pz = e.z + u * e.dz * e.len;
  return { x: px, z: pz, d: Math.hypot(x - px, z - pz) };
}
const rails = new Index(),
  roads = new Index(),
  walls = new Index(),
  blocked = new Index(),
  masts = new Index(),
  mounts = new Index();
const mappedMasts = [],
  edges = [],
  nodes = new Map(),
  seen = new Set(),
  targets = {};
const vert = (x, z) => Math.round(x * 10) + ',' + Math.round(z * 10);
function seg(x, z, bx, bz) {
  const len = Math.hypot(bx - x, bz - z);
  return { x, z, bx, bz, len, dx: (bx - x) / len, dz: (bz - z) / len };
}
for (const f of fs
  .readdirSync(dir)
  .filter((f) => f.startsWith('t_'))
  .sort()) {
  const t = decodeTile(fs.readFileSync(dir + f));
  for (const [list, index] of [
    [t.rails, rails],
    [t.roads, roads],
    [t.buildings, walls],
  ])
    for (const a of list) {
      if (index === rails && (a.t !== 'tram' || a.tunnel)) continue;
      if (index === roads && (a.w < 4 || a.tunnel)) continue;
      if (index === walls && (a.h < 7 || a.minH > 4 || seen.has(a.id))) continue;
      if (index === walls) seen.add(a.id);
      const p = a.p;
      for (let i = index === walls ? 0 : 2; i < p.length; i += 2) {
        const j = (i + p.length - 2) % p.length,
          e = seg(p[j], p[j + 1], p[i], p[i + 1]);
        if (e.len < 0.05) continue;
        e.bridge = !!a.bridge;
        e.w = a.w;
        index.add(e, e.x, e.z, e.bx, e.bz);
        if (index === rails) {
          e.a = vert(e.x, e.z);
          e.b = vert(e.bx, e.bz);
          edges.push(e);
          for (const v of [e.a, e.b]) {
            const n = nodes.get(v) ?? [];
            n.push(e);
            nodes.set(v, n);
          }
        }
      }
    }
}
const opl = execFileSync(
  'osmium',
  [
    'tags-filter',
    '-R',
    pbf,
    'n/power=catenary_mast,pole',
    'n/railway=catenary_mast,tram_level_crossing,level_crossing',
    'n/highway=crossing',
    'n/entrance',
    '-f',
    'opl',
  ],
  { encoding: 'utf8', maxBuffer: 24e6 },
);
for (const line of opl.trim().split('\n')) {
  const m = line.match(/ T(\S*) x([\d.]+) y([\d.]+)/);
  if (!m) continue;
  const [x, z] = toLocal(+m[3], +m[2]);
  if (![...rails.near(x, z, 24)].some((e) => foot(e, x, z).d < 24)) continue;
  if (/(?:^|,)(power=(?:pole|catenary_mast)|railway=catenary_mast)(,|$)/.test(m[1])) {
    const p = { x, z };
    masts.add(p, x, z);
    mappedMasts.push(p);
  } else blocked.add({ x, z }, x, z);
}
const stats = { osm: 0, sloupy: 0, rozety: 0, pricna: 0, vyloznik: 0 };
function support(e, x, z) {
  const nx = -e.dz,
    nz = e.dx; // normála ke koleji
  const side = (p) => (p.x - x) * nx + (p.z - z) * nz;
  // Druhá kolej ve stejném uličním profilu. Příčný závěs je společný oběma směrům.
  let other = { x, z },
    best = 5.1;
  for (const q of rails.near(x, z, 6)) {
    if (q.bridge !== e.bridge || Math.abs(q.dx * e.dx + q.dz * e.dz) < 0.93) continue;
    const p = foot(q, x, z);
    if (p.d < best && Math.abs(side(p)) > 2.6) {
      other = p;
      best = p.d;
    }
  }
  if (
    [...mounts.near(x, z, 23)].some(
      (p) => Math.hypot(x - p.x, z - p.z) < 22 && Math.abs(side(p)) < 2.1 && Math.abs(p.dx * e.dx + p.dz * e.dz) > 0.82,
    )
  )
    return true;
  const nearWalls = walls.near(x, z, 23),
    nearRoads = roads.near(x, z, 22),
    nearRails = rails.near(x, z, 22),
    no = blocked.near(x, z, 24);
  function anchor(sign) {
    const from = Math.max(0, sign * side(other));
    let hit = Infinity;
    for (const w of nearWalls) {
      // průsečík paprsku ze středu koleje s průčelím
      const div = nx * w.dz - nz * w.dx;
      if (Math.abs(div) < 0.001) continue;
      const vx = w.x - x,
        vz = w.z - z,
        d = (vx * w.dz - vz * w.dx) / div,
        u = (vx * nz - vz * nx) / div;
      if (u >= 0 && u <= w.len && sign * d > from + 1.5) hit = Math.min(hit, sign * d);
    }
    let mapped = null,
      score = Infinity;
    for (const p of masts.near(x, z, 18)) {
      const lat = sign * side(p),
        along = Math.abs((p.x - x) * e.dx + (p.z - z) * e.dz);
      if (lat < from + 1.55 || lat > 15 || along > 7 || lat > hit || along + lat * 0.16 >= score) continue;
      mapped = p;
      score = along + lat * 0.16;
    }
    if (mapped) return { ...mapped, type: 'osm' };
    if (hit < 20 && !e.bridge) return { x: x + sign * nx * hit, z: z + sign * nz * hit, type: 'wall' };
    for (let d = from + 2.8; d < Math.min(18, hit - 1.6); d += 0.6) {
      const px = x + sign * nx * d,
        pz = z + sign * nz * d;
      if ([...nearRails].some((q) => foot(q, px, pz).d < 2.45)) continue;
      if ([...nearRoads].some((q) => q.bridge === e.bridge && foot(q, px, pz).d < q.w / 2 + 0.5)) continue;
      if ([...no].some((p) => Math.hypot(px - p.x, pz - p.z) < 3.2)) continue;
      if ([...nearWalls].some((q) => foot(q, px, pz).d < 1.6)) continue;
      return { x: px, z: pz, type: 'pole' };
    }
    return null;
  }
  let a = anchor(-1),
    b = anchor(1);
  if (!a && !b) return false;
  // Pevné výložníky jen na volné trati; mezi protilehlými fasádami, nebo na široké
  // ulici mezi stožáry, příčný převěs. Kotva ve zdi sama cantilever neunese.
  let arm = false;
  if (a && b && a.type !== 'wall' && b.type !== 'wall') {
    if ((a.type !== 'osm' && b.type === 'osm') || (a.type === b.type && Math.abs(side(a)) > Math.abs(side(b)))) [a, b] = [b, a];
    if (Math.max(Math.abs(side(a)), Math.abs(side(a) - side(other))) < 9 && b.type !== 'osm') b = null;
  }
  if (!a) {
    a = b;
    b = null;
  }
  if (!b) {
    if (a.type === 'wall') return false;
    arm = true;
    b = Math.abs(side(a)) > Math.abs(side(a) - side(other)) ? { x, z } : other;
  }
  for (const p of arm ? [a] : [a, b]) {
    if (p.type === 'wall') stats.rozety++;
    else if (p.type === 'osm') stats.osm++;
    else stats.sloupy++;
  }
  stats[arm ? 'vyloznik' : 'pricna']++;
  const tx = Math.floor(x / 500),
    tz = Math.floor(z / 500),
    row = (targets[tx + ',' + tz] ??= []);
  for (const p of [{ x, z }, other, a, b]) row.push(Math.round((p.x - tx * 500) * 10), Math.round((p.z - tz * 500) * 10));
  row.push((arm ? 4 : 0) | (a.type === 'wall' ? 1 : 0) | (b.type === 'wall' ? 2 : 0) | (e.bridge ? 8 : 0));
  for (const p of [{ x, z }, other]) mounts.add({ ...p, dx: e.dx, dz: e.dz }, p.x, p.z);
  return true;
}
// Staničení nepřerušujeme na hranici dlaždice ani při změně OSM way. Nová větev
// začíná až na výhybce; smyčky bez výhybek projde druhá smyčka.
const used = new Set();
function chain(first, at) {
  let e = first,
    station = 0,
    next = 6;
  while (e && !used.has(e)) {
    used.add(e);
    const forward = at === e.a;
    while (next <= station + e.len) {
      const ds = forward ? next - station : e.len - (next - station);
      next += support(e, e.x + ds * e.dx, e.z + ds * e.dz) ? 33 : 3;
    }
    station += e.len;
    at = forward ? e.b : e.a;
    const adj = nodes.get(at);
    e = adj.length === 2 ? adj.find((q) => !used.has(q)) : null;
  }
}
// Nejdřív skutečné stožáry: poloha dlouhého pole se nesmí odvodit od začátku
// way a minout tak skutečný závěs jen proto, že vyšel mezi dvě stanice po 33 m.
for (const p of mappedMasts) {
  let best = 14,
    rail,
    attachment;
  for (const e of rails.near(p.x, p.z, 14)) {
    const q = foot(e, p.x, p.z);
    if (q.d > 1.55 && q.d < best) {
      best = q.d;
      rail = e;
      attachment = q;
    }
  }
  if (rail) support(rail, attachment.x, attachment.z);
}
for (const [v, list] of nodes) if (list.length !== 2) for (const e of list) chain(e, v);
for (const e of edges) chain(e, e.a);
fs.writeFileSync('src/transit/tramSupports.json', JSON.stringify(targets) + '\n');
console.log(stats);
