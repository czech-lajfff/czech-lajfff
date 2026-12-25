// Převede vzorky maratonu na nové indexy hran po přestavbě silničního grafu. Trasa se přitom nehledá znovu:
// poloha každého vzorku se vezme ze starého roads.bin a v novém se najde tatáž hrana (stejné konce, ulice a délka).
// Spuštění: npx vite-node tools/rebind-marathon-route.mjs --old /cesta/ke/starému/roads.bin
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { unpackRoadsSync } from '../src/data/roadPack.mjs';
import { readRoads } from './lib/road-files.mjs';
import { RoadGraph } from '../src/roads/RoadGraph.ts';

const i = process.argv.indexOf('--old');
if (i < 0 || !process.argv[i + 1]) throw new Error('Zadej původní graf: --old /cesta/ke/starému/roads.bin');
const FILE = 'src/data/marathonRoute.json', sha = (b) => createHash('sha256').update(b).digest('hex');
const route = JSON.parse(readFileSync(FILE, 'utf8'));
const read = (file) => unpackRoadsSync(readFileSync(file)); // otisk platí pro rozbalený graf
const oldBytes = read(process.argv[i + 1]), newBytes = read('public/data/roads.bin');
if (sha(oldBytes) !== route.graphSha256) throw new Error('Původní graf neodpovídá otisku v marathonRoute.json.');
const from = new RoadGraph(readRoads(process.argv[i + 1])), to = new RoadGraph(readRoads());

const keyOf = (g, e) => {
  const { a, b, len } = g.d.edges, { x, z } = g.d.nodes;
  return [x[a[e]], z[a[e]], x[b[e]], z[b[e]], len[e]].map((v) => v.toFixed(2)).join(' ') + ` ${g.nameOf(e) ?? ''}`;
};
const wanted = new Map(route.samples.map(([e]) => [keyOf(from, e), []]));
for (let e = 0; e < to.d.edges.len.length; e++) wanted.get(keyOf(to, e))?.push(e);

const samples = route.samples.map(([e, s], n) => {
  const p = from.pointAt(e, s / 10);
  const hit = wanted.get(keyOf(from, e)).find((c) => { const q = to.pointAt(c, s / 10); return Math.hypot(q.x - p.x, q.z - p.z) < 0.02; });
  if (hit === undefined) throw new Error(`Vzorek ${n} (${p.x.toFixed(1)}, ${p.z.toFixed(1)}): hrana v novém grafu chybí, trasu je nutné znovu postavit přes tools/build-marathon-route.mjs.`);
  return [hit, s];
});
const changed = samples.filter(([e], n) => e !== route.samples[n][0]).length;
writeFileSync(FILE, JSON.stringify({ ...route, graphSha256: sha(newBytes), samples }) + '\n');
console.log(`✓ ${samples.length} vzorků, nový index hrany má ${changed}.`);
