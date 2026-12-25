// Ploty a zdi z OpenStreetMap (#1404, docs/ZAHRADY.md) → public/data/fences/. Ze stejného výřezu vznikají stejné bajty.
// Použití: node tools/build-fences.mjs --pbf=praha-261201.osm.pbf [--tiles=-7,-5;-6,-5] [--out=public/data/fences]
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { encodeFences, fenceFile, FENCE_KINDS, FENCE_UNKNOWN } from '../src/data/fenceCodec.mjs';
import { readPbf } from './lib/osmPbf.mjs';
import { toLatLon, toLocal } from './lib/proj.mjs';
import { select } from './osm-from-pbf.mjs';

const KIND = {
  chain_link: 'mesh', wire: 'mesh', mesh: 'mesh', wire_mesh: 'mesh', barbed_wire: 'mesh', net: 'mesh',
  wood: 'planks', paling: 'planks', pole: 'planks', split_rail: 'planks', panel: 'planks', slatted: 'planks', slatted_wood: 'planks',
  metal: 'metal', metal_bars: 'metal', bars: 'metal', railing: 'metal', steel: 'metal', wrought_iron: 'metal', corrugated_metal: 'metal',
  concrete: 'wall', brick: 'wall', stone: 'wall',
};
/** Výška a druh plotu podle značek; opěrné zdi sem nepatří (jsou součástí terénu), hradby a živé ploty má `world/`. */
export function fenceStyle(tags) {
  const wall = tags.barrier === 'wall', kind = wall ? 'wall' : KIND[tags.fence_type ?? tags.material], h = parseFloat(tags.height);
  return [h >= 0.4 && h <= 8 ? h : wall ? 1.8 : 1.5, kind ? FENCE_KINDS.indexOf(kind) : FENCE_UNKNOWN];
}
export const isFence = (t) => (t.barrier === 'fence' || t.barrier === 'wall') && !t.building && t.location !== 'underground' && !(parseInt(t.layer) < 0);

/** Lomená čára rozdělená na úseky nejdéle `step` m */
export function pieces(p, step = 8) {
  const out = [];
  for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l = Math.hypot(dx, dz), n = Math.ceil(l / step);
    if (l >= 0.2) for (let k = 0; k < n; k++) out.push([p[i] + dx * k / n, p[i + 1] + dz * k / n, p[i] + dx * (k + 1) / n, p[i + 1] + dz * (k + 1) / n]);
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const arg = (name, def) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? def;
  const out = arg('out', 'public/data/fences'), world = new Set(JSON.parse(readFileSync('public/data/world/index.json', 'utf8')).list.map(([x, z]) => `${x},${z}`));
  const only = arg('tiles') ? new Set(arg('tiles').split(';')) : world;
  const ids = [...only].map((t) => t.split(',').map(Number)), xs = ids.map((t) => t[0] * 500), zs = ids.map((t) => t[1] * 500);
  const [N, W] = toLatLon(Math.min(...xs), Math.min(...zs)), [S, E] = toLatLon(Math.max(...xs) + 500, Math.max(...zs) + 500);
  const pbf = await readPbf(arg('pbf')), tiles = new Map();
  for (const el of select(pbf, { way: isFence }, [S, W, N, E])) {
    const style = fenceStyle(el.tags);
    for (const s of pieces(el.geometry.flatMap((g) => toLocal(g.lat, g.lon)))) {
      const id = `${Math.floor((s[0] + s[2]) / 1000)},${Math.floor((s[1] + s[3]) / 1000)}`;
      if (only.has(id) && world.has(id)) (tiles.get(id) ?? tiles.set(id, []).get(id)).push([...s, ...style]);
    }
  }
  mkdirSync(out, { recursive: true });
  for (const f of readdirSync(out)) if (/^f_-?\d+_-?\d+\.bin$/.test(f)) rmSync(`${out}/${f}`);
  const list = [], hash = createHash('sha256');
  let bytes = 0, count = 0;
  for (const [id, segs] of [...tiles].map(([id, l]) => [id.split(',').map(Number), l]).sort(([a], [b]) => a[1] - b[1] || a[0] - b[0])) {
    const file = encodeFences(segs, ...id);
    writeFileSync(`${out}/${fenceFile(...id)}`, file);
    hash.update(file); list.push(id); bytes += file.length; count += segs.length;
  }
  writeFileSync(`${out}/index.json`, JSON.stringify({
    format: 1, version: hash.digest('hex').slice(0, 12), license: 'ODbL 1.0', licenseUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
    attribution: '© přispěvatelé OpenStreetMap', attributionUrl: 'https://www.openstreetmap.org/copyright', snapshot: pbf.timestamp, tiles: list,
  }) + '\n');
  console.log(`Ploty: ${count} úseků v ${list.length} dlaždicích, ${(bytes / 1024).toFixed(1)} kB`);
}
