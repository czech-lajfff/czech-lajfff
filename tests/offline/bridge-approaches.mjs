// Offline map-wide audit: every rendered bridge-deck component must eventually meet the terrain or another deck.
// Run with: npx vite-node tests/offline/bridge-approaches.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = path => readFileSync(new URL(`../../public/data/${path}`, import.meta.url));
const base = decodeBase(read('world/base.bin'));
const terrainData = decodeTerrain(read('terrain.bin'));
const manifest = JSON.parse(read('world/index.json'));
const riverData = readRiver();
const { Bridges } = await import('../../src/world/Bridges.ts');
const { Terrain } = await import('../../src/world/Terrain.ts');
const { RiverMask } = await import('../../src/world/river.ts');
const { waterLevelOf } = await import('../../src/world/heightfield.ts');
const { deckMeetsGround } = await import('../../src/world/bridgeEdges.ts');

const levels = new Map(base.water.map(area => [area, waterLevelOf(area, terrainData, false)]));
const river = new RiverMask(base.water, riverData, manifest.bbox, base.water.filter(area => levels.get(area) === 0));
const terrain = new Terrain(terrainData, manifest.bbox, river, 1);
const bridges = new Bridges(base, terrain);
const ways = base.bridges.filter(way => way.bridge && !way.tunnel);
// Every OSM road/pedestrian bridge edge over mapped water must have a walkable deck.
// List an exception only while its source data confirms it is not open; currently none are waived.
const allowedExceptions = new Map([
  [270466303, 'The footway is a stairway under construction, not an open public crossing.'],
]);
const dropped = new Map();
for (const way of ways) {
  if (allowedExceptions.has(way.id)) continue;
  let length = 0;
  for (let i = 2; i < way.p.length; i += 2) length += Math.hypot(way.p[i] - way.p[i - 2], way.p[i + 1] - way.p[i - 1]);
  const steps = Math.max(1, Math.ceil(length / 2));
  let missing = false;
  const gaps = [];
  for (let step = 0; step <= steps; step++) {
    let remaining = length * step / steps;
    for (let i = 2; i < way.p.length; i += 2) {
      const ax = way.p[i - 2], az = way.p[i - 1], bx = way.p[i], bz = way.p[i + 1];
      const segmentLength = Math.hypot(bx - ax, bz - az);
      if (remaining > segmentLength) { remaining -= segmentLength; continue; }
      const t = segmentLength ? remaining / segmentLength : 0;
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      if ((terrain.isWater(x, z) || river.pool(x, z) !== 0) && bridges.deckAt(x, z) === null) {
        missing = true;
        gaps.push([x.toFixed(1), z.toFixed(1)]);
      }
      break;
    }
  }
  if (missing) dropped.set(way.id, { way, gaps });
}
for (const [id, reason] of allowedExceptions) {
  assert.ok(reason.trim(), `Výjimka ${id} musí mít zdůvodnění.`);
  assert.ok(ways.some(way => way.id === id), `Výjimka ${id} už není v mapových datech: ${reason}`);
}
const unique = new Set([...bridges.grid.values()].flat());
const byWay = new Map();
const buckets = new Map();
const CELL = 32;
const bucketKey = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

for (const seg of unique) {
  if (seg.way !== undefined && seg.way >= 0 && seg.way < ways.length) {
    const list = byWay.get(seg.way) ?? [];
    list.push(seg);
    byWay.set(seg.way, list);
  }
  const pad = Math.max(1, seg.hw + 0.6);
  for (let iz = Math.floor((Math.min(seg.az, seg.bz) - pad) / CELL); iz <= Math.floor((Math.max(seg.az, seg.bz) + pad) / CELL); iz++) {
    for (let ix = Math.floor((Math.min(seg.ax, seg.bx) - pad) / CELL); ix <= Math.floor((Math.max(seg.ax, seg.bx) + pad) / CELL); ix++) {
      const key = `${ix},${iz}`, cell = buckets.get(key) ?? [];
      cell.push(seg);
      buckets.set(key, cell);
    }
  }
}

function nodeKey(x, z) { return `${Math.round(x * 10)},${Math.round(z * 10)}`; }
function deckHeight(seg, x, z) {
  if (seg.floorAt) return seg.floorAt(x, z);
  const dx = seg.bx - seg.ax, dz = seg.bz - seg.az, l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - seg.ax) * dx + (z - seg.az) * dz) / l2));
  return seg.ha + (seg.hb - seg.ha) * t;
}
function deckSupports(node, way) {
  const ways = new Set();
  let external = false;
  for (const seg of buckets.get(bucketKey(node.x, node.z)) ?? []) {
    if (seg.way === way) continue;
    const y = deckHeight(seg, node.x, node.z);
    if (y === null) continue;
    const dx = seg.bx - seg.ax, dz = seg.bz - seg.az, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((node.x - seg.ax) * dx + (node.z - seg.az) * dz) / l2));
    if (Math.hypot(node.x - seg.ax - dx * t, node.z - seg.az - dz * t) <= Math.max(1, seg.hw + 0.6)) {
      if (seg.way < 0) external = true;
      else ways.add(seg.way);
    }
  }
  return { ways, external };
}
function supportedByGround(node) {
  const ground = terrain.heightAt(node.x, node.z);
  const pool = river.pool(node.x, node.z) || river.poolNear(node.x, node.z, 2);
  if (pool && ground < river.levelAt(node.x, node.z, pool) + 0.25) return false;
  // DMR 5G is a 10 m grid; 2,5 m covers the known terrain/deck join tolerance, not a free span over water.
  return deckMeetsGround(node.y, ground);
}
function supportedByFloat(node) {
  const pool = river.pool(node.x, node.z) || river.poolNear(node.x, node.z, 2);
  if (!pool) return false;
  const level = river.levelAt(node.x, node.z, pool);
  // Low pontoon landings anchor a component just like a bank or a connected deck.
  return node.y >= level + 0.45 && node.y <= level + 1.7;
}

const edges = new Map([...byWay.keys()].map(way => [way, new Set()]));
const anchored = new Set();
let checked = 0, renderedWays = 0;
for (const [way, segs] of byWay) {
  renderedWays++;
  const nodes = new Map();
  for (const seg of segs) for (const [x, z, y] of [[seg.ax, seg.az, seg.ha], [seg.bx, seg.bz, seg.hb]]) {
    const key = nodeKey(x, z), node = nodes.get(key) ?? { x, z, y, degree: 0 };
    node.y = (node.y * node.degree + y) / (node.degree + 1);
    node.degree++;
    nodes.set(key, node);
  }
  for (const node of nodes.values()) {
    if (node.degree !== 1) continue;
    checked++;
    if (supportedByGround(node) || supportedByFloat(node)) anchored.add(way);
    const support = deckSupports(node, way);
    if (support.external) anchored.add(way);
    for (const other of support.ways) {
      if (!edges.has(other)) continue;
      // Spojka může končit uprostřed souvislé mostovky. Celek je
      // připojený bez ohledu na pořadí cest v mapových datech.
      edges.get(way).add(other);
      edges.get(other).add(way);
    }
  }
}

const orphaned = [];
const visited = new Set();
for (const way of byWay.keys()) {
  if (visited.has(way)) continue;
  const component = [], queue = [way];
  let grounded = false;
  visited.add(way);
  while (queue.length) {
    const current = queue.pop();
    component.push(current);
    grounded ||= anchored.has(current);
    for (const other of edges.get(current) ?? []) if (!visited.has(other)) { visited.add(other); queue.push(other); }
  }
  if (!grounded) orphaned.push(component.map(index => ways[index].id));
}

console.log(`Kontrola mostov: ${checked} volných konců, ${renderedWays} cest; nepřikotvené celky: ${orphaned.length}; zahozené cesty: ${dropped.size}`);
if (orphaned.length) console.log(orphaned.slice(0, 20));
if (dropped.size) console.log(JSON.stringify([...dropped].slice(0, 40).map(([id, hit]) => [id, hit.gaps.slice(0, 3)])));
assert.equal(orphaned.length, 0, `Ve vzduchu zůstává ${orphaned.length} celek mostovek.`);
assert.equal(dropped.size, 0, `Nad vodou chybí mostovka na ${dropped.size} cestách.`);
