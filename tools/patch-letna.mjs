// Sestavení vývojového grafu pro průjezd bez kompletního data-raw.
// Tvar, směry, pruhy a přístup bere výlučně z build-roads nad OSM výřezem.
// Uzly grafu v1 už nemají OSM ID: vyžadujeme shodu všech připojených veřejných
// OSM ways z výřezu A přesných souřadnic sdíleného uzlu. Žádné nearest().
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EDGE } from '../src/data/roadCodec.mjs';
import { unpackRoadsSync } from '../src/data/roadPack.mjs';
import { readRoads, writeRoads } from './lib/road-files.mjs';

const [surface, part, out] = process.argv.slice(2);
if (!out) throw Error('Použití: node tools/patch-letna.mjs původní.bin kandidát.bin výstup.bin');
const sourceBytes = unpackRoadsSync(readFileSync(surface));
const version = sourceBytes[4] | (sourceBytes[5] << 8);
if (version !== 3 && version !== 4) throw Error(`Vstupní roads.bin musí být v3 nebo v4 se zákonnými limity (má v${version})`);
const d = readRoads(surface), p = readRoads(part);
if (!p.tunnels?.size) throw Error('Výřez bez tunelů');
const baseTunnels = d.tunnels?.size ?? 0;
const incomingWays = new Set([...p.tunnels.keys()].map(e => p.ways.id[p.edges.way[e]]));
if ([...incomingWays].some(id => [...d.ways.id].includes(id)))
  throw Error('Vstupní graf už obsahuje jednu z přidávaných cest');
const at = (tab, i) => Object.fromEntries(Object.entries(tab).map(([k, a]) => [k, a[i]]));
const ways = Array.from(d.ways.id, (_, i) => at(d.ways, i));
const nodes = Array.from(d.nodes.x, (_, i) => at(d.nodes, i));
function commonNode(n) {
  const ids = new Set();
  for (let i = 0; i < p.edges.a.length; i++)
    if (!p.tunnels.has(i) && (p.edges.a[i] === n || p.edges.b[i] === n)) ids.add(p.ways.id[p.edges.way[i]]);
  if (!ids.size) {
    const incoming = [...p.tunnels].find(([e]) => p.edges.b[e] === n);
    const outgoing = [...p.tunnels].find(([e]) => p.edges.a[e] === n);
    if (!incoming || incoming[1].tube !== outgoing?.[1].tube) throw Error('Slepý portál ' + n);
    nodes.push(at(p.nodes,n));
    return nodes.length - 1;
  }
  const match = new Map(), incoming = new Set(), outgoing = new Set();
  const canArrive = (g, e, node) =>
    (g.edges.b[e] === node && g.edges.flags[e] & EDGE.CAR_F) ||
    (g.edges.a[e] === node && g.edges.flags[e] & EDGE.CAR_B);
  const canLeave = (g, e, node) =>
    (g.edges.a[e] === node && g.edges.flags[e] & EDGE.CAR_F) ||
    (g.edges.b[e] === node && g.edges.flags[e] & EDGE.CAR_B);
  for (let i = 0; i < d.edges.a.length; i++) {
    const id = d.ways.id[d.edges.way[i]];
    if (!ids.has(id)) continue;
    for (const node of [d.edges.a[i], d.edges.b[i]])
      if (nodes[node].x === p.nodes.x[n] && nodes[node].z === p.nodes.z[n]) {
        if (!match.has(node)) match.set(node, new Set());
        match.get(node).add(id);
        if (canArrive(d, i, node)) incoming.add(node);
        if (canLeave(d, i, node)) outgoing.add(node);
      }
  }
  if (match.size !== 1 || [...match.values()][0].size !== ids.size)
    throw Error('Změněná identita povrchového napojení');
  const node = [...match.keys()][0];
  const tunnelEdges = [...p.tunnels.keys()];
  if ((tunnelEdges.some(e => canLeave(p, e, n)) && !incoming.has(node)) ||
      (tunnelEdges.some(e => canArrive(p, e, n)) && !outgoing.has(node)))
    throw Error('Neprůjezdné povrchové napojení ' + n);
  return node;
}
function edge(g, i) {
  return {
    a: g.edges.a[i],
    b: g.edges.b[i],
    way: g.edges.way[i],
    flags: g.edges.flags[i],
    tunnel: g.tunnels?.get(i),
    shape: g.shape.subarray(2 * g.edges.shapeStart[i], 2 * g.edges.shapeStart[i + 1]),
  };
}
const edges = Array.from(d.edges.a, (_, i) => edge(d, i));
const names = [...d.names], nodeMap = new Map(), wayMap = new Map();
function node(n) {
  if (!nodeMap.has(n)) nodeMap.set(n, commonNode(n));
  return nodeMap.get(n);
}
for (const [e] of p.tunnels) {
  const wi = p.edges.way[e];
  if (!wayMap.has(wi)) {
    const way = at(p.ways, wi), name = p.names[way.name];
    if (ways.some(w => w.id === way.id)) throw Error('Duplicitní OSM way ' + way.id);
    if (!names.includes(name)) names.push(name);
    way.name = names.indexOf(name);
    wayMap.set(wi, ways.length);
    ways.push(way);
  }
  edges.push({...edge(p,e), way:wayMap.get(wi), a:node(p.edges.a[e]), b:node(p.edges.b[e])});
}
const sorted = ways.map((w,i) => i).sort((a,b) => ways[a].id - ways[b].id);
const remap = new Map(sorted.map((old,i) => [old,i]));
for (const e of edges) e.way = remap.get(e.way);
edges.sort((a,b) => a.a-b.a || a.b-b.b || a.way-b.way);
// Zápis na dočasné místo, cíl se přepíše až po kontrolách.
const temp = mkdtempSync(path.join(os.tmpdir(), 'patch-roads-'));
process.on('exit', () => rmSync(temp, { recursive: true, force: true }));
const graph = { names, ways:sorted.map(i=>ways[i]), nodes, edges };
const bytes = writeRoads(path.join(temp, 'roads.bin'), graph);
const result = readRoads(path.join(temp, 'roads.bin'));

// Nejen počty: porovnat dekódovaný graf, aby se při připojení nemohla tiše
// změnit žádná původní hrana, uzel, atribut cesty ani právní rychlostní limit.
assert.equal(bytes[4] | (bytes[5] << 8), 4, 'Výstup s tunely musí být ve formátu v4');
assert.equal(result.edges.a.length, d.edges.a.length + p.tunnels.size, 'Smí přibýt jen profilované hrany tunelu');
assert.ok(result.nodes.x.length >= d.nodes.x.length, 'Uzly původního grafu se nesmějí ztratit');
assert.deepEqual(Array.from(result.nodes.x.subarray(0, d.nodes.x.length)), Array.from(d.nodes.x));
assert.deepEqual(Array.from(result.nodes.z.subarray(0, d.nodes.z.length)), Array.from(d.nodes.z));
assert.deepEqual(Array.from(result.nodes.flags.subarray(0, d.nodes.flags.length)), Array.from(d.nodes.flags));
if (incomingWays.size === 1 && incomingWays.has(28273612))
  assert.equal(result.nodes.x.length, d.nodes.x.length, 'Letenské portály musí používat existující povrchové uzly');
const waySnapshot = (graph, i) => ({
  cls: graph.ways.cls[i], lanes: graph.ways.lanes[i], speed: graph.ways.speed[i],
  limit: graph.ways.limit[i], w: graph.ways.w[i], flags: graph.ways.flags[i],
  surf: graph.ways.surf[i], name: graph.names[graph.ways.name[i]] ?? null,
});
const wayById = graph => new Map(Array.from(graph.ways.id, (id, i) => [id, waySnapshot(graph, i)]));
const sourceWays = wayById(d), resultWays = wayById(result);
for (const [id, record] of sourceWays) assert.deepEqual(resultWays.get(id), record, `Změněná cesta/limit OSM ${id}`);
assert.equal(resultWays.size, sourceWays.size + incomingWays.size, 'Smí přibýt jen cesty s profilem v připojovaném výřezu');

const edgeKey = (graph, i) => JSON.stringify([
  graph.edges.a[i], graph.edges.b[i], graph.ways.id[graph.edges.way[i]], graph.edges.flags[i],
  Array.from(graph.shape.subarray(2 * graph.edges.shapeStart[i], 2 * graph.edges.shapeStart[i + 1])),
  graph.tunnels?.get(i) ?? null,
]);
const oldEdges = new Map();
for (let i = 0; i < d.edges.a.length; i++) {
  const key = edgeKey(d, i);
  oldEdges.set(key, (oldEdges.get(key) ?? 0) + 1);
}
const added = [];
for (let i = 0; i < result.edges.a.length; i++) {
  const key = edgeKey(result, i), count = oldEdges.get(key) ?? 0;
  if (count) oldEdges.set(key, count - 1);
  else added.push(i);
}
assert.ok([...oldEdges.values()].every(count => count === 0), 'Původní hrany grafu se změnily');
assert.equal(added.length, p.tunnels.size, 'Přibyly neprofilované nebo duplicitní hrany');
assert.equal(result.tunnels?.size, baseTunnels + p.tunnels.size, 'Profil tunelu se ztratil');
for (const e of added) assert.ok(incomingWays.has(result.ways.id[result.edges.way[e]]), 'Nová hrana nemá profil v připojovaném výřezu');
writeRoads(out, graph);
console.log(`[roads-patch] v4: +${added.length} profilovaných hran, +${incomingWays.size} cest, +${result.nodes.x.length - d.nodes.x.length} uzlů; ${d.edges.a.length} původních hran, ${d.nodes.x.length} uzlů a všechny limity beze změny`);
