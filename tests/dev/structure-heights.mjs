// Výškový profil mostovek a tunelů bez prohlížeče: hledá schody nad 0,7 m na ose silničního grafu.
// npx vite-node tests/dev/structure-heights.mjs
import { readFileSync } from 'node:fs';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph.ts';
import { Bridges } from '../../src/world/Bridges.ts';
import { Collision } from '../../src/world/Collision.ts';
import { RiverMask } from '../../src/world/river.ts';
import { Terrain } from '../../src/world/Terrain.ts';
import { LETNA_LEAD } from '../../src/roads/letnaPortal.ts';
import { fitRingTunnels, fitRingUnderpass } from '../../src/roads/ringPortals.ts';
import { applyPortalCoverProfiles, Bore, LETNA_COVER, setPortalLead, tunnelFloor } from '../../src/roads/tunnels.ts';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';

const WANT = /Nuselsk|Palackého|Jirásk|Vyšehrad|Dvorec|Barrandov|Strahov|Mrázovk|tunel|most/i;

const base = decodeBase(readFileSync('public/data/world/base.bin'));
const terrainData = decodeTerrain(readFileSync('public/data/terrain.bin'));
fitRingUnderpass(terrainData);
const terrain = new Terrain(terrainData, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const collision = new Collision(terrain, new Bridges(base, terrain));
const graph = new RoadGraph(readRoads());
fitRingTunnels(graph);
if (graph.d.tunnels?.size) {
  const ids = [...new Set([...graph.d.tunnels.values()].map((span) => span.tube))];
  if (ids.includes(LETNA_COVER.id)) setPortalLead(graph, LETNA_COVER.id, 0, LETNA_LEAD.length, LETNA_LEAD.from);
  applyPortalCoverProfiles(graph.d, ids.map((id) => new Bore(id, graph)), (x, z) => terrain.heightAt(x, z), graph);
}

const names = new Map();
for (let e = 0; e < graph.d.edges.len.length; e++) {
  const name = graph.nameOf(e);
  if (!name || !WANT.test(name)) continue;
  const bridge = !!(graph.d.edges.flags[e] & 128);
  const tunnel = !!graph.d.tunnels?.get(e);
  if (!bridge && !tunnel) continue;
  const list = names.get(name) ?? [];
  list.push(e);
  names.set(name, list);
}

const report = [];
for (const [name, edges] of [...names.entries()].sort((a, b) => a[0].localeCompare(b[0], 'cs'))) {
  const drops = [];
  let samples = 0, minY = Infinity, maxY = -Infinity;
  for (const e of edges) {
    const len = graph.d.edges.len[e];
    let prev = null;
    for (let s = 0; s <= len; s += 3) {
      const { x, z } = graph.pointAt(e, s);
      const tunnelY = tunnelFloor(graph.d, e, true, s);
      const g = collision.groundAt(x, z, 1e9);
      const y = tunnelY ?? g.y;
      samples++;
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      if (prev && Math.abs(y - prev.y) > 0.7) {
        drops.push({
          name, edge: e, s: +s.toFixed(0), dy: +(y - prev.y).toFixed(2),
          at: [+x.toFixed(1), +y.toFixed(2), +z.toFixed(1)],
          pred: [+prev.x.toFixed(1), +prev.y.toFixed(2), +prev.z.toFixed(1)],
          most: !!g.bridge, tunel: tunnelY !== undefined,
        });
      }
      prev = { x, z, y };
    }
  }
  report.push({ name, hran: edges.length, samples, minY: +minY.toFixed(2), maxY: +maxY.toFixed(2), drops: drops.length, ukazky: drops.slice(0, 12) });
}

console.log(JSON.stringify({ stavby: report.length, report }, null, 1));
