// Add the audited Strahov and Mrázovka bores to the distributed road graph.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { levelsFile, readRoads } from './lib/road-files.mjs';
import { RING_TUBE_IDS, assertPreservesRoadGraph, assertRingTunnelRelease } from './lib/tunnelRelease.mjs';

const args = process.argv.slice(2);
function option(name, fallback) {
  const found = args.find((value) => value.startsWith(`--${name}=`));
  return found ? found.slice(name.length + 3) : fallback;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const surface = path.resolve(option('surface', 'public/data/roads.bin'));
const output = path.resolve(option('out', 'public/data/roads.bin'));
const osm = path.resolve(option('osm', 'tests/fixtures/tunnels/okruh.json'));
const terrain = path.resolve(option('terrain', 'public/data/terrain.bin'));

if (args.some((value) => !/^--(surface|out|osm|terrain)=/.test(value)))
  throw new Error('Použití: node tools/build-strahov-mrazovka.mjs [--surface=roads.bin] [--out=roads.bin] [--osm=osm.json] [--terrain=terrain.bin]');
for (const file of [surface, osm, terrain]) if (!existsSync(file)) throw new Error(`Chybí vstupní soubor ${file}`);

const base = readRoads(surface);
const priorTubeIds = [...new Set([...(base.tunnels?.values() ?? [])].map((span) => span.tube))];
const alreadyPublished = RING_TUBE_IDS.filter((id) => priorTubeIds.includes(id));
if (alreadyPublished.length && alreadyPublished.length !== RING_TUBE_IDS.length)
  throw new Error('Vstupní graf obsahuje jen část Strahovského tunelu a Mrázovky; odmítám smíšený stav.');

if (alreadyPublished.length === RING_TUBE_IDS.length) {
  assertPreservesRoadGraph(base, base);
  assertRingTunnelRelease(base, priorTubeIds.filter((id) => !RING_TUBE_IDS.includes(id)));
  if (output !== surface) {
    mkdirSync(path.dirname(output), { recursive: true });
    copyFileSync(surface, output);
    copyFileSync(levelsFile(surface), levelsFile(output));
  }
  console.log('Strahovský tunel a Mrázovka už jsou vydané; graf je beze změny.');
} else {
  const temp = mkdtempSync(path.join(os.tmpdir(), 'strahov-mrazovka-'));
  try {
    const excerpt = path.join(temp, 'excerpt');
    const candidate = path.join(temp, 'roads.bin');
    const merged = path.join(temp, 'roads-with-tunnels.bin');
    const run = (script, extra) => execFileSync(process.execPath, [script, ...extra], { cwd: root, stdio: 'inherit' });
    run('tools/build-roads.mjs', [
      '--okruh-preview', `--osm=${osm}`, `--terrain=${terrain}`, `--out=${excerpt}`,
    ]);
    run('tools/patch-tunnels.mjs', [surface, path.join(excerpt, 'roads.bin'), merged]);

    const published = readRoads(merged);
    assertPreservesRoadGraph(base, published);
    assertRingTunnelRelease(published, priorTubeIds);

    mkdirSync(path.dirname(output), { recursive: true });
    for (const [from, to] of [[merged, output], [levelsFile(merged), levelsFile(output)]]) {
      copyFileSync(from, `${to}.${process.pid}.tmp`);
      renameSync(`${to}.${process.pid}.tmp`, to);
    }
    const lengths = RING_TUBE_IDS.map((id) => Math.max(...[...published.tunnels.values()]
      .filter((span) => span.tube === id).map((span) => span.s1)));
    console.log(`Vydáno: 4 jednosměrné trouby (${lengths.map((length) => `${Math.round(length)} m`).join(', ')}), ` +
      `${statSync(output).size} B; původních ${base.edges.a.length} hran a ${base.nodes.x.length} uzlů zachováno.`);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
