// Letenská: dočasná dvojice střech jen v paměti místního serveru (viz docs/IPR-GABLES.md).
import { parts, readCatalogs } from '../lib/ipr-catalog.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';
import { decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const tile = [-2, -1];
const file = tileFile(...tile);
const selection = [
  { id: 29169060, iprId: 74402, slot: 101 },
  { id: 29169061, iprId: 74169, slot: 102 },
];
const arg = key => process.argv.find(a => a.startsWith(`--${key}=`))?.split('=')[1];

async function preview(raw) {
  const { buildings: source } = SOURCES;
  const archive = join(rawDirectory(raw), source.file);
  assert.deepEqual(await fileDigest(archive), { bytes: source.bytes, sha256: source.sha256 });
  const sha = bytes => createHash('sha256').update(bytes).digest('hex');
  const data = name => readFileSync(`public/data/${name}`);
  const osm = data(`world/${file}`);
  const terrain = decodeTerrain(data('terrain.bin'));
  const objects = prepareObjects(readShapeArchive(archive, 'BD3_Prah71',
    krovakBounds([-1050, -315, -890, -140])), terrain.waterLevelAsl);
  const rows = matchBuildings(decodeTile(osm).buildings, objects, selection);
  const accepted = acceptedObjects(rows, objects);
  assert.equal(accepted.length, selection.length);
  const files = encodeTiles(accepted);
  assert.deepEqual(files.map(f => f.file), [file]);
  const [{ bytes, slots }] = files;
  assert.deepEqual(slots, selection.map(s => s.slot));
  const { manifest, links, names } = readCatalogs().find(c => c.part === parts[file]);
  const current = JSON.parse(readFileSync('src/data/iprBuildingTiles.json'));
  // Pokusnou dvojici vložíme pouze do paměti místo celé dnešní dlaždice.
  const previous = new Set((current[file] ?? []).map(b => b.slot));
  assert.deepEqual(manifest.tiles.find(t => t.file === file)?.slots ?? [], [...previous]);
  manifest.tiles = manifest.tiles.filter(t => t.file !== file);
  manifest.objects = manifest.objects.filter(o => !previous.has(o.slot));
  links.buildings = links.buildings.filter(b => !previous.has(b.slot));
  assert.ok(slots.every(slot => !manifest.objects.some(o => o.slot === slot)));
  manifest.objects.push(...accepted.map(({ slot, id, dates }) => ({ slot, id, dates })));
  manifest.tiles.push({ file, slots, bytes: bytes.length, sha256: sha(bytes) });
  links.sources[`world/${file}`] = sha(osm);
  links.buildings.push(...selection.map(({ id, slot }) => ({ id, slot })));
  console.log(file, sha(bytes), manifest.objects.slice(-2), rows.map(r => r.candidates[0]));
  const server = await createServer({
    server: { host: '127.0.0.1', port: Number(arg('port') ?? 5174), strictPort: true },
    plugins: [{
      name: 'ipr-gables', enforce: 'pre',
      load(id) {
        if (id.endsWith('/src/data/iprBuildingTiles.json')) return JSON.stringify({ ...current, [file]: selection });
      },
      configureServer(server) {
        const responses = new Map([[file, bytes], [names[0], JSON.stringify(manifest)], [names[1], JSON.stringify(links)]]);
        for (const [name, body] of responses) server.middlewares.use(`/data/ipr-3d/${name}`, (_, res) => {
          res.setHeader('Content-Type', name === file ? 'application/octet-stream' : 'application/json');
          res.end(body);
        });
      },
    }],
  });
  await server.listen();
  server.printUrls();
}

if (arg('raw')) await preview(arg('raw'));
else await checkIprBuildingBatch({
  label: 'ipr-gables', tile, previous: [],
  views: [
    ['ulice', [-960, null, -272], [-972, 23, -227]],
    ['strechy', [-1000, 40, -259], [-972, 23, -227]],
  ],
  route: [[-960, -272], [-978.1, -252.1], [-997.5, -226.2], [-1001.4, -220.7]],
  ridges: [[-983.41, 31.2, -215.25], [-973.3, 31.4, -228.6]],
  entrances: [{ osm: 13435036495, type: 'restaurant' }],
});
