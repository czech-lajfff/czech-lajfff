// Část #582. Bez sítě, bez data-raw a bez zápisu do checkoutu.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { decodeBase, decodeLod, decodeTerrain, decodeTile, encodeTerrain, tileFile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { wgsToKrovak } from '../../tools/fetch-dem.mjs';
import { acceptedObjects, BRIDGES, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { ATTRIBUTION, LICENSE } from '../../tools/ipr-3d/sources.mjs';
import { parts, readCatalogs, roofFile } from '../lib/ipr-catalog.mjs';
import { borderProofs } from '../../tools/ipr-3d/border-roofs.mjs';
import { batchCatalog } from '../../tools/ipr-3d/batches.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { packIprFile } from '../../tools/ipr-3d/file-pack.mjs';
import { publishedIpr } from '../lib/ipr-published.mjs';
import { hashPipeline, worldPipelineHash, WORLD_SURFACES, WORLD_TERRAIN } from '../../tools/lib/pipelineHash.mjs';
import { readRiver } from '../../tools/lib/river-files.mjs';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const data = 'public/data';
const pipeline = 'world/pipeline.json';
const base = 'world/base.bin';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = (...parts) => readFileSync(join(...parts));
const json = (...parts) => JSON.parse(read(...parts));
const world = root => join(root, data);
const main = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
const log = (...args) => { if (main) console.log(...args); };

// Stejné vstupy jako #509, včetně relativních cest uvnitř obou dočasných kořenů.
// Chybějící pipeline.json není důvod k přeskočení.
function checkPipeline(root) {
  const actual = json(world(root), pipeline);
  const expected = root === repo ? worldPipelineHash()
    : hashPipeline(root, 'tools/build-world.mjs', [WORLD_SURFACES, WORLD_TERRAIN]);
  assert.deepEqual(actual, expected, 'Zastaralý world/pipeline.json');
}

/** výška zkušebního domu v detailu i LOD; kóty IPR v dlaždicích nejsou, ty ověřuje tests/unit/buildingHeights.test.ts */
function houseHeights(root) {
  const dir = world(root), of = buildings => buildings.find(b => b.id === 1001)?.h;
  return [of(decodeTile(read(dir, 'world', tile)).buildings), of(decodeLod(read(dir, 'world/lod.bin')).tiles.flatMap(t => t.buildings))];
}

export function previousIprChecks() {
  const base = 'origin/main';
  try {
    execFileSync('git', ['rev-parse', '--verify', `${base}^{commit}`], { cwd: repo, stdio: 'ignore' });
  } catch {
    return [];
  }
  const prior = execFileSync('git', ['ls-tree', '-r', '--name-only', base, 'public/data/ipr-3d'], {
    cwd: repo, encoding: 'utf8',
  }).trim().split('\n').filter(Boolean);
  const changed = new Set(execFileSync('git', ['diff', '--name-only', base, '--', 'public/data/ipr-3d'], {
    cwd: repo, encoding: 'utf8',
  }).trim().split('\n').filter(Boolean));
  for (const file of prior.filter(path => path.endsWith('.bin'))) {
    assert(!changed.has(file), `Změnil se vydaný BIN ${file}.`);
  }
  return prior.filter(path => /\/manifest(?:\.p[0-9a-z-]+)?\.json$/.test(path)).map(file => () => {
    const previous = JSON.parse(execFileSync('git', ['show', `${base}:${file}`], { cwd: repo, encoding: 'utf8' }));
    const current = json(repo, file);
    const { converter: _previousConverter, ...previousFields } = previous;
    const { converter: _currentConverter, ...currentFields } = current;
    assert.deepEqual(currentFields, previousFields, `${file}: změnilo se jiné pole než otisk převodníku.`);
  });
}

function terrainInfo(dir) {
  const terrain = unpackTerrainSync(read(dir, 'terrain.bin'));
  return { hash: sha(terrain), waterLevelAsl: decodeTerrain(terrain).waterLevelAsl };
}

// Seznam povinných souborů určuje výběr, ne kontrolované otisky.
function checkIpr(dir, buildings, bridges, manifest, links, part, terrain = terrainInfo(dir)) {
  assert.equal(manifest.terrainSha256, terrain.hash, 'IPR: terrain.bin');
  assert.equal(manifest.waterLevelAsl, terrain.waterLevelAsl, 'IPR: výškové datum');
  const sources = [...(part ? [] : [base]), ...Object.keys(buildings).map(file => 'world/' + file)];
  assert.deepEqual(Object.keys(links.sources).sort(), sources.sort(), 'IPR: seznam vstupů světa');
  for (const file of sources) assert.equal(links.sources[file], sha(unpackWorldSync(read(dir, file))), 'IPR: ' + file);

  const roofs = new Map(Object.keys(buildings).map(file => [roofFile(file), file]));
  const expected = [...roofs.keys(), ...bridges.map(b => tileFile(b.tx, b.tz))];
  assert.deepEqual(manifest.tiles.map(t => t.file).sort(), expected.sort(), 'IPR: sada dlaždic');
  for (const { file, bytes, sha256, slots } of manifest.tiles) {
    // D190: soubor je obal IPRZ; délka a SHA-256 v katalogu patří rozbaleným bajtům a obal je kanonický.
    const stored = read(dir, 'ipr-3d', file), buf = publishedIpr(stored);
    assert(packIprFile(buf).equals(stored), 'IPR: obal ' + file);
    assert.equal(buf.length, bytes, file);
    assert.equal(sha(buf), sha256, 'IPR: ' + file);
    const logical = roofs.get(file);
    const [, tx, tz] = /^t_(-?\d+)_(-?\d+)\.bin$/.exec(logical ?? file);
    const faces = decodeIprTile(Uint8Array.from(buf).buffer, +tx, +tz);
    assert.deepEqual([...faces.keys()], slots, file);
    if (logical) {
      const approved = new Map(buildings[logical].map(b => [b.slot, b.id]));
      assert(bindIprBuildingTile(faces, approved, links.buildings), 'IPR: vazby ' + file);
      const records = decodeTile(read(dir, 'world', logical)).buildings;
      for (const id of approved.values()) assert(records.some(b => b.id === id), 'Chybí obrys ' + id);
    } else {
      assert.deepEqual(slots, bridges.find(b => tileFile(b.tx, b.tz) === file).slots, file);
      for (const group of faces.values()) assert(group.every(f => f.kind === 3), file);
    }
  }
}

/** kontrola po krocích, každý má v tests/unit/ipr-rebuild.test.mjs vlastní mez */
export function* publishedCatalogSteps() {
  checkPipeline(repo);
  yield;
  const dir = world(repo);
  const { registry, inputs, paths } = batchCatalog();
  const converter = hashPipeline(repo, 'tools/build-ipr-3d.mjs', ['package-lock.json', ...paths]).pipelineHash;
  yield;
  const buildings = json(repo, 'src/data/iprBuildingTiles.json');
  assert.deepEqual(buildings, registry, 'IPR: výběr dávek neodpovídá registru');
  const groups = readCatalogs();
  yield;
  const listedInputs = {};
  for (const { part, manifest, links } of groups) {
    assert.equal(manifest.attribution, ATTRIBUTION);
    assert.equal(manifest.license, LICENSE);
    // Starý manifest.json si ponechá svůj seznam. Nové zdroje se ukládají do
    // manifestu příslušného oddílu; dohromady musí pokrýt všechny dávky.
    for (const [key, source] of Object.entries(manifest.inputs ?? {})) {
      if (listedInputs[key]) assert.deepEqual(source, listedInputs[key], `IPR: rozporný vstup ${key}`);
      else listedInputs[key] = source;
    }
    assert.equal(manifest.converter, converter, 'Zastaralý otisk převodníku IPR');
    const group = Object.fromEntries(Object.entries(buildings).filter(([file]) => parts[file] === part));
    const selected = Object.values(group).flat();
    const bridges = part ? [] : BRIDGES;
    assert.equal(links.buildings.length, selected.length);
    assert.equal(links.bridges.length, bridges.length);
    const slots = [...selected, ...bridges].map(o => o.slot).sort();
    assert.deepEqual(manifest.objects.map(o => o.slot).sort(), slots, 'IPR: seznam objektů');
    for (const { slot, iprId, secondOsmId } of selected) {
      assert.equal(links.buildings.find(o => o.slot === slot)?.secondOsmId, secondOsmId);
      assert.deepEqual(manifest.objects.find(o => o.slot === slot)?.members,
        secondOsmId === undefined ? undefined : ['id', 'secondOsmId']);
      if (secondOsmId !== undefined) {
        const proof = borderProofs.find(p => p.slot === slot);
        assert.equal(proof?.secondOsmId, secondOsmId);
        const tile = decodeTile(read(dir, 'world', proof.neighbour));
        assert.deepEqual(tile.buildings.filter(b => (b.id >>> 0) === (secondOsmId >>> 0)).map(b => b.id), [secondOsmId]);
      }
      if (iprId !== undefined) assert.equal(manifest.objects.find(o => o.slot === slot)?.id, iprId);
    }
  }
  const [{ manifest, links }] = groups;
  const branches = decodeBase(read(dir, base)).bridges;
  for (const { slot, ids, iprId } of BRIDGES) {
    assert.equal(manifest.objects.find(o => o.slot === slot)?.id, iprId);
    assert.deepEqual(links.bridges.find(b => b.slot === slot)?.ids, ids);
    for (const id of ids) assert(branches.some(b => b.id === id), 'Chybí větev ' + id);
  }
  log('Převodník IPR:', manifest.converter);
  log('IPR: SHA-256 terénu, zdrojů světa a dlaždic', manifest.terrainSha256, links.sources,
    Object.fromEntries(manifest.tiles.map(t => [t.file, t.sha256])));
  assert.deepEqual(listedInputs, inputs, 'IPR: vstupy nejsou pokryté manifesty oddílů');
}

export function checkPublishedCatalogs() {
  for (const step of publishedCatalogSteps()) void step;
}

export function publishedTileChecks() {
  // Všechny vydané oddíly porovnáváme se stejným terénem. Při přestavbě se čte znovu.
  const dir = world(repo), terrain = terrainInfo(dir);
  const buildings = json(repo, 'src/data/iprBuildingTiles.json');
  return readCatalogs().map(({ part, manifest, links, names }) => () => {
    const group = Object.fromEntries(Object.entries(buildings).filter(([file]) => parts[file] === part));
    checkIpr(dir, group, part ? [] : json(repo, 'src/data/iprBridgeTiles.json'), manifest, links, part, terrain);
    let total = 0;
    for (const file of [...names, ...manifest.tiles.map(t => t.file)]) {
      const size = gzipSync(read(dir, 'ipr-3d', file), { level: 9 }).length;
      if (file.endsWith('.bin')) assert(size <= 16 * 1024, file);
      total += size;
    }
    assert(total <= 48 * 1024, names[0]);
  });
}

export function checkPublished() {
  checkPublishedCatalogs();
  for (const check of publishedTileChecks()) check();
  for (const check of previousIprChecks()) check();
}

// Od tohoto místa jen syntetická data. Jedna budova, voda, jez a vstup do metra.
const fixture = join(repo, 'tests/fixtures/pipeline');
const tile = 't_-1_0.bin';
const selection = [{ slot: 1, id: 1001 }];
const approved = { [tile]: selection };
const bbox = '--bbox=50.085,14.408,50.089,14.418';

function prepare(root) {
  for (const folder of ['tools', 'src']) {
    cpSync(join(repo, folder), join(root, folder), {
      recursive: true, filter: path => path.endsWith('.mjs') || lstatSync(path).isDirectory(),
    });
  }
  symlinkSync(join(repo, 'node_modules'), join(root, 'node_modules'), 'dir');
  mkdirSync(join(root, 'tools/data'), { recursive: true });
  cpSync(join(repo, 'tools/data/dog-places.json'), join(root, 'tools/data/dog-places.json'));
  writeFileSync(join(root, WORLD_SURFACES), gzipSync('{"entries":[]}'));
}

// Produkční převod od prstenců PolygonZ, nikoliv náhrada kontroly ZIP v build-ipr-3d.
// Samostatná rovina objektového modelu se změnou rastrové kóty nehýbe.
function convert(dir, house) {
  const terrain = unpackTerrainSync(read(dir, 'terrain.bin')), { waterLevelAsl } = decodeTerrain(terrain);
  const bytes = read(dir, 'world', tile);
  const ring = house.geometry.slice(0, -1).map(({ lat, lon }) => [...wgsToKrovak(lat, lon), 215]);
  const objects = prepareObjects([{ id: 201, type: 'Strecha', rings: [ring] }], waterLevelAsl);
  const rows = matchBuildings(decodeTile(bytes).buildings, objects, selection);
  const files = encodeTiles(acceptedObjects(rows, objects));
  assert.deepEqual(files.map(f => f.file), [tile]);
  const out = join(dir, 'ipr-3d');
  mkdirSync(out);
  const [f] = files;
  // Stejně jako převodník (catalog-parts.mjs) vydat dlaždici v obalu IPRZ.
  writeFileSync(join(out, tile), packIprFile(f.bytes));
  // Jen testovací podmnožina polí obou katalogů, bez připisování původu IPR.
  const manifest = { terrainSha256: sha(terrain), waterLevelAsl,
    tiles: [{ file: f.file, slots: f.slots, bytes: f.bytes.length, sha256: sha(f.bytes) }] };
  const links = { sources: { [base]: sha(unpackWorldSync(read(dir, base))), ['world/' + tile]: sha(unpackWorldSync(bytes)) },
    buildings: rows.map(r => ({ slot: r.slot, id: r.osmIds[0] })) };
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest));
  writeFileSync(join(out, 'osm-links.json'), JSON.stringify(links));
}

function fingerprints(dir) {
  const files = {};
  function walk(prefix) {
    for (const entry of readdirSync(join(dir, prefix), { withFileTypes: true })) {
      const file = prefix + entry.name;
      if (entry.isDirectory()) walk(file + '/');
      else files[file] = sha(read(dir, file));
    }
  }
  walk('');
  return files;
}

/** mez jednoho kroku; zaseknutý nástroj se ukončí o vteřinu dřív, jinak by blokoval i Vitest */
export const REBUILD_LIMIT = 10_000;
/** jedna sestava; každé yield je za spuštěním jednoho nástroje */
function* build(root, { height = 21.5, raise = 0, move = false } = {}) {
  const dir = world(root);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const elements = json(fixture, 'osm.json').elements.filter(e => [1001, 1007, 1026, 5023].includes(e.id));
  const house = elements.find(e => e.id === 1001);
  house.tags.height = String(height);
  if (move) elements.find(e => e.id === 5023).lon += 0.0001;
  writeFileSync(join(root, 'osm.json'), JSON.stringify({ elements }));
  // Zvednout souš pod domem, ne hladinu. Hlavičku ASCII gridu neměníme.
  const dem = read(fixture, 'dem.asc').toString().split('\n');
  if (raise) {
    for (let i = 6; i < dem.length; i++) {
      dem[i] = dem[i].split(' ').map(n => +n > 191 ? (+n + raise).toFixed(1) : n).join(' ');
    }
  }
  writeFileSync(join(root, 'dem.asc'), dem.join('\n'));

  // První průchod potřebuje výslovný počáteční terén, vydáme z něj pouze vodu pro build-terrain.
  writeFileSync(join(root, WORLD_TERRAIN), new Uint8Array(encodeTerrain({
    nx: 2, nz: 2, x0: -1000, z0: -500, cell: 1000, waterLevelAsl: 185, heights: [0, 0, 0, 0],
  })));
  const run = (tool, ...args) => execFileSync(process.execPath, ['tools/' + tool, bbox, '--out=' + data, ...args],
    { cwd: root, timeout: REBUILD_LIMIT - 1000, killSignal: 'SIGKILL' });
  const buildWorld = () => run('build-world.mjs', '--osm=osm.json', '--terrain=' + WORLD_TERRAIN, '--surfaces=' + WORLD_SURFACES);
  buildWorld();
  yield;
  const first = read(dir, base);
  assert.equal(decodeBase(first).water.length, 1);
  run('build-terrain.mjs', '--dem-asc=dem.asc', '--river=' + join(fixture, 'river.json'), '--weirs=osm.json');
  yield;
  const river = readRiver(dir);
  assert.equal(river.pools.length, 2);
  assert.equal(river.datum, decodeTerrain(read(dir, 'terrain.bin')).waterLevelAsl);
  assert.throws(() => checkPipeline(root), /Zastaralý world\/pipeline\.json/);
  buildWorld();
  yield;
  assert(first.equals(read(dir, base)), 'Druhý průchod změnil vstup terénu');
  checkPipeline(root);
  const heights = houseHeights(root);
  convert(dir, house);
  const manifest = json(dir, 'ipr-3d/manifest.json'), links = json(dir, 'ipr-3d/osm-links.json');
  checkIpr(dir, approved, [], manifest, links);
  return { heights, manifest, links, files: fingerprints(dir) };
}

function* synthetic(a, b) {
  prepare(a);
  prepare(b);
  yield;
  const ref = yield* build(a);
  yield;
  assert.deepEqual(yield* build(b), ref, 'Dva čisté výstupy se liší');
  assert.deepEqual(ref.heights, [21.5, 21.5]);
  log('Syntetická data: shoda A/B', ref.heights, ref.files);
  rmSync(join(world(b), pipeline));
  assert.throws(() => checkPipeline(b), { code: 'ENOENT' });

  const detail = 'world/' + tile, lod = 'world/lod.bin', links = 'ipr-3d/osm-links.json';
  for (const [label, change, delta, changed, reason] of [
    ['Výška +1 m', { height: 22.5 }, 1, [detail, lod, links], /IPR: world\/t_-1_0.bin/],
    ['Terén +2 m', { raise: 2 }, 0, [pipeline, 'terrain.bin', 'ipr-3d/manifest.json'], /IPR: terrain.bin/],
    ['Posun vstupu', { move: true }, 0, [base, links], /IPR: world\/base.bin/],
  ]) {
    yield;
    const result = yield* build(b, change);
    const paths = new Set([...Object.keys(ref.files), ...Object.keys(result.files)]);
    const diff = [...paths].filter(file => result.files[file] !== ref.files[file]);
    assert.deepEqual(diff.sort(), changed.sort(), label);
    assert.deepEqual(result.heights, ref.heights.map(h => Math.round((h + delta) * 10) / 10));
    // #509 již prošlo. Ponechání starých katalogů musí přesto selhat.
    assert.throws(() => checkIpr(world(b), approved, [], ref.manifest, ref.links), reason);
    checkIpr(world(b), approved, [], result.manifest, result.links);
    assert.deepEqual(fingerprints(world(b)), result.files, 'Neúplná obnova: ' + label);
    log(label, result.heights, '– stará vazba odmítnuta, nové SHA-256:', Object.fromEntries(diff.map(f => [f, result.files[f]])));
  }
  yield;
  assert.deepEqual(yield* build(b), ref, 'Návrat k původním vstupům neobnovil výstup');
  log('Obnova: shoda všech souborů včetně otisků.');
}

/** 6 sestav po 3 krocích a krok před každou z nich */
export const REBUILD_STEPS = 24;
export function* rebuildSteps() {
  const tmp = mkdtempSync(join(tmpdir(), 'pl-ipr-'));
  try {
    yield* synthetic(join(tmp, 'a'), join(tmp, 'b'));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (main) {
  checkPublished();
  for (const step of rebuildSteps()) void step;
}
