// npx vite-node tests/offline/ipr-party-walls.mjs [--raw=/…/data-raw]
// Jen čtení; pokusné doplňky vznikají v paměti, nikoli v registru hry.
import { parts, readCatalogs } from '../lib/ipr-catalog.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { batch, candidates } from '../../tools/ipr-3d/candidates/p1-stare.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const read = file => readFileSync(new URL('../../public/data/' + file, import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const terrain = decodeTerrain(read('terrain.bin'));
const datum = terrain.waterLevelAsl;
const catalogs = readCatalogs();
const registry = JSON.parse(readFileSync(new URL('../../src/data/iprBuildingTiles.json', import.meta.url)));
const lodTiles = decodeLod(read('world/lod.bin')).tiles;
function placed(world, id, iprId, faces) {
  const { tx, tz } = world;
  const records = world.buildings.filter(b => b.id === id);
  assert.equal(records.length, 1, String(id));
  const rec = records[0], tile = tileFile(tx, tz);
  const far = lodTiles.find(t => t.tx === tx && t.tz === tz).buildings.filter(b => b.id === id);
  assert.equal(far.length, 1, String(id));
  if (!iprId) assert.deepEqual(far[0].p, rec.p);
  const heights = Array.from({ length: rec.p.length / 2 }, (_, i) => sampleHeight(terrain, rec.p[2 * i], rec.p[2 * i + 1]));
  const base = Math.min(...heights), max = Math.max(...heights);
  const iprRoof = faces && fitIprRoof(rec, faces, base);
  if (iprId) assert.ok(iprRoof, String(id));
  const info = { rec, base, top: max + rec.h, iprRoof };
  const lod0 = buildTileGeometry([info], () => false);
  const b = { ...far[0], h: far[0].h + (max - base) };
  const lod1 = buildLodGeometry([{ b, base, tx, tz }], undefined, true, iprRoof ? new Map([[id, info]]) : undefined);
  assert.ok(lod0 && lod1);
  return { rec, tile, iprId, lod0, lod1 };
}

const buffer = bytes => Uint8Array.from(bytes).buffer;
const nerudova = [];
const pilot = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/pilot-buildings.json', import.meta.url)));
for (const [tx, tz] of [[-4, -1], [-3, -1]]) {
  const file = tileFile(tx, tz);
  const { manifest, links } = catalogs.find(c => c.part === parts[file]);
  assert.equal(sha(read('terrain.bin')), manifest.terrainSha256);
  assert.equal(datum, manifest.waterLevelAsl);
  const osm = read('world/' + file), bytes = read('ipr-3d/' + file);
  assert.equal(sha(osm), links.sources['world/' + file]);
  assert.equal(sha(bytes), manifest.tiles.find(t => t.file === file).sha256);
  const world = decodeTile(osm);
  const approved = new Map(registry[file].map(({ slot, id }) => [slot, id]));
  const bound = bindIprBuildingTile(decodeIprTile(buffer(bytes), tx, tz), approved, links.buildings);
  assert.ok(bound);
  // Srovnání původních šesti styků ponechává stejný vzorek i po rozšíření.
  for (const { slot, id } of pilot[file]) {
    assert.equal(approved.get(slot), id);
    const iprId = manifest.objects.find(o => o.slot === slot).id;
    nerudova.push(placed(world, id, iprId, bound.get(id)));
  }
}

const report = { datum, nerudova: partyWalls(nerudova, datum) };
assert.equal(report.nerudova.filter(r => r.exact).length, 6);
const raw = process.argv.find(arg => arg.startsWith('--raw='));
if (raw) {
  const { file, bytes, sha256 } = SOURCES.buildings;
  const archive = join(rawDirectory(raw.slice(6)), file);
  assert.deepEqual(await fileDigest(archive), { bytes, sha256 });
  const objects = prepareObjects(readShapeArchive(archive, 'BD3_Prah71', krovakBounds(batch.bounds)), datum);
  const target = tileFile(...batch.tile);
  const world = decodeTile(read('world/' + target));
  // První dvě čísla jen pro porovnání bajtů s #595. Další čtyři
  // odložené obrysy měříme v samostatném pokusném souboru.
  function trial(rows) {
    const selection = rows.map((r, i) => ({ slot: 18 + i, ...r }));
    const matches = matchBuildings(world.buildings, objects, selection);
    const files = encodeTiles(acceptedObjects(matches, objects));
    assert.deepEqual(files.map(f => f.file), [target]);
    const decoded = decodeIprTile(buffer(files[0].bytes), ...batch.tile);
    assert.equal(decoded.size, rows.length);
    return {
      sha256: sha(files[0].bytes),
      buildings: selection.map(({ id, iprId, slot }) => placed(world, id, iprId, decoded.get(slot))),
    };
  }
  const pair = trial(candidates);
  assert.equal(pair.sha256, '8b28fa7b351f2f635603ad00d8dd8df48fa0374e6c7f48e9e6d21d2bee50afd8');
  const rest = trial([
    { id: 30279216, iprId: 85921 }, { id: 30279215, iprId: 85768 },
    { id: 30279214, iprId: 85648 }, { id: 30279213, iprId: 85587 },
  ]);
  const next = decodeTile(read('world/' + tileFile(0, 0)));
  report.trials = [pair.sha256, rest.sha256];
  report.rytirska = partyWalls([...pair.buildings, ...rest.buildings], datum);
  // Samostatná kontrola výchozí geometrie (není měřením IPR těchto sousedů).
  report.fallback = partyWalls([pair.buildings[1], placed(world, 30279216), rest.buildings.at(-1),
    placed(world, 30279212), placed(next, 30279209)], datum);
  assert.ok(report.fallback.some(r => r.exact && r.pair[0].tile !== r.pair[1].tile));
  const shared = report.rytirska.find(r => r.pair.every((b, i) => b.id === candidates[i].id));
  assert.ok(shared?.exact && Math.abs(shared.length - 10.615) < 0.001);
  assert.equal(report.rytirska.length, 5);
}
console.log(JSON.stringify(report, (_, v) => typeof v === 'number' ? +v.toFixed(7) : v, 2));

// Report vypíšeme i při regresi. Odvrácený líc je samostatná výstraha,
// nikoli chybějící geometrie; blízké nesouhlasné obrysy nejsou důkaz.
for (const rows of [report.nerudova, report.rytirska, report.fallback].filter(Boolean)) {
  for (const row of rows.filter(r => r.exact)) for (const lod of ['lod0', 'lod1']) {
    const label = row.pair.map(b => b.id).join('/') + ' ' + lod;
    assert.ok(row[lod].length && row[lod].every(s => s.state !== 'neznámý' && s.state !== 'otevřený'), label);
  }
}
