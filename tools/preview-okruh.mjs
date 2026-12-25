// Offline kandidát s celým povrchovým grafem. Produkční roads.bin nepřepisujeme.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, statSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { levelsFile, readRoads } from './lib/road-files.mjs';
import { RING_TUBE_IDS } from './lib/tunnelRelease.mjs';

export function previewOkruh(out, { blankaOsm } = {}) {
  const surface = 'public/data/roads.bin';
  const data = path.resolve('public/data');
  if (out && path.resolve(out).startsWith(data + path.sep) &&
      path.resolve(out) !== path.join(data, 'roads-okruh.bin'))
    throw Error('Náhled nesmí přepsat produkční data');
  if (blankaOsm !== undefined && (!blankaOsm || !statSync(blankaOsm, { throwIfNoEntry: false })?.isFile()))
    throw Error('Chybí historický snímek OSM pro Blanku: ' + (blankaOsm || 'zadejte cestu k osm.json'));
  const dir = mkdtempSync(path.join(tmpdir(), 'tunely-okruh-'));
  try {
    const run = (args) => execFileSync(process.execPath, args);
    const file = out ?? path.join(dir, 'mesto.bin');
    const ring = blankaOsm ? path.join(dir, 'okruh.bin') : file;
    const graph = readRoads(surface);
    const included = new Set([...(graph.tunnels?.values() ?? [])].map((span) => span.tube));
    const published = RING_TUBE_IDS.filter((id) => included.has(id));
    if (published.length && published.length !== RING_TUBE_IDS.length)
      throw Error('Silniční graf obsahuje jen část Strahovského tunelu a Mrázovky');
    if (published.length === RING_TUBE_IDS.length) {
      copyFileSync(surface, ring);
      copyFileSync(levelsFile(surface), levelsFile(ring));
    } else {
      run(['tools/build-roads.mjs', '--okruh-preview', '--osm=tests/fixtures/tunnels/okruh.json', '--out=' + dir]);
      run(['tools/patch-tunnels.mjs', surface, path.join(dir, 'roads.bin'), ring]);
    }
    if (blankaOsm) {
      run(['tools/build-roads.mjs', '--blanka-preview', '--osm=' + blankaOsm, '--out=' + dir]);
      run(['tools/patch-tunnels.mjs', ring, path.join(dir, 'roads.bin'), file]);
    }
    if (!out) return readFileSync(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const option = '--blanka-osm';
  const blanka = args.filter((s) => s === option || s.startsWith(option + '='));
  const outputs = args.filter((s) => !s.startsWith('--'));
  try {
    if (blanka.length > 1 || outputs.length > 1 || blanka.length + outputs.length !== args.length)
      throw Error('Použití: node tools/preview-okruh.mjs [výstup.bin] [--blanka-osm[=cesta/osm.json]]');
    const [arg] = blanka;
    previewOkruh(outputs[0] ?? 'public/data/roads-okruh.bin', {
      blankaOsm: arg === option ? 'data-raw/osm.json' : arg?.slice(option.length + 1),
    });
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
