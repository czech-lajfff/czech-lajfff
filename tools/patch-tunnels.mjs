// Append one reviewed tunnel excerpt without renumbering any existing road edge.
// Graf (ODbL) i výšky tunelů (`-levels.json`, CC BY 4.0) se zapisují zvlášť, viz tools/lib/road-files.mjs.
import { mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { levelsFile, readRoads, writeRoads } from './lib/road-files.mjs';
import { assertAppended, mergeTunnelGraph } from './lib/tunnelRelease.mjs';

const [surface, fragment, output] = process.argv.slice(2);
if (!surface || !fragment || !output)
  throw new Error('Použití: node tools/patch-tunnels.mjs výchozí-roads.bin výřez.bin výstup-roads.bin');

const base = readRoads(surface), graph = mergeTunnelGraph(base, readRoads(fragment));
const dir = path.dirname(path.resolve(output));
mkdirSync(dir, { recursive: true });
// zápis vedle cíle, cíl se přepíše až po kontrolách
const temp = mkdtempSync(path.join(dir, '.tunnels-'));
try {
  const pending = path.join(temp, 'roads.bin');
  writeRoads(pending, graph);
  const published = readRoads(pending);
  assertAppended(base, published, graph.edges.length - base.edges.a.length);
  renameSync(pending, output);
  renameSync(levelsFile(pending), levelsFile(output));
  console.log(`[roads-patch] +${published.edges.a.length - base.edges.a.length} hran, ` +
    `+${published.tunnels.size - (base.tunnels?.size ?? 0)} profilů; ` +
    `${base.edges.a.length} původních hran a ${base.nodes.x.length} uzlů zůstalo na svých indexech.`);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
