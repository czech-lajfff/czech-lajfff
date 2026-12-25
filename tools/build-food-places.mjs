// Místa, kde se postava v samostatném životě nají (#259): z dlaždic světa v každém čtverci 250 m nejvýš jedna kavárna,
// restaurace, hospoda a rychlé občerstvení. Bez názvů. Vstup i výstup jsou odvozené z OpenStreetMap (ODbL).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { decodeTile, unpackWorldSync } from '../src/data/worldCodec.mjs';

const KINDS = { cafe: 'cafe', restaurant: 'restaurant', pub: 'pub', bar: 'pub', fast_food: 'fast_food' };
const CELL = 250, dir = 'public/data/world/';
const best = new Map();
for (const file of readdirSync(dir).filter((f) => /^t_.*\.bin$/.test(f)).sort()) {
  for (const p of decodeTile(unpackWorldSync(readFileSync(dir + file))).pois) {
    const kind = KINDS[p.k];
    if (!kind) continue;
    const i = Math.floor(p.x / CELL), j = Math.floor(p.z / CELL), key = `${kind} ${i} ${j}`;
    const d = Math.hypot(p.x - (i + 0.5) * CELL, p.z - (j + 0.5) * CELL), old = best.get(key);
    // při shodě rozhodne id, aby výsledek nezávisel na pořadí dlaždic
    if (!old || d < old.d || (d === old.d && p.id < old.p.id)) best.set(key, { kind, p, d });
  }
}
const out = { version: 1, cafe: [], restaurant: [], pub: [], fast_food: [] };
for (const { kind, p } of [...best.values()].sort((a, b) => a.p.id - b.p.id)) out[kind].push([p.id, Math.round(p.x), Math.round(p.z)]);
writeFileSync('public/data/food-places.json', JSON.stringify(out) + '\n');
for (const kind of ['cafe', 'restaurant', 'pub', 'fast_food']) console.log(kind + ':', out[kind].length);
