// Offline převod a párování pilotu. Běžnou pipeline světa spouštíme samostatně.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { joinIprTiles } from '../src/data/iprTileFiles.mjs';
import { splitIprCatalog } from './ipr-3d/catalog-parts.mjs';
import { decodeBase, decodeTerrain, decodeTile, tileFile, unpackTerrainSync, unpackWorldSync } from '../src/data/worldCodec.mjs';
import { hashPipeline } from './lib/pipelineHash.mjs';
import { ATTRIBUTION, LICENSE, SOURCES, fileDigest, json, rawDirectory } from './ipr-3d/sources.mjs';
import { krovakBounds } from './ipr-3d/projection.mjs';
import { batchCatalog, registryText } from './ipr-3d/batches.mjs';
import { verifySharedSources } from './ipr-3d/shared-building.mjs';
import { verifyCompounds } from './ipr-3d/compound-buildings.mjs';
import { clippedSlot, verifyClipped } from './ipr-3d/clipped-buildings.mjs';
import { checkPartFiles, objectParts, partSlot, verifyParts } from './ipr-3d/object-parts.mjs';
import { cross } from './ipr-3d/geometry.mjs';
import { patchSurface } from './ipr-3d/patch-surface.mjs';
import { buildingSheetSources, matchBuildingWindow, readBuildingSheets } from './ipr-3d/building-sheets.mjs';
import { openShapeArchive, readShapeArchive } from './ipr-3d/shapefile.mjs';
import { BRIDGE_BOUNDS, BRIDGES,
  acceptedObjects, matchBridges, matchBuildings, prepareObjects } from './ipr-3d/pilot.mjs';
import { QUANTIZATION, TILE_VERSION, encodeBuildingTiles, encodeTiles } from './ipr-3d/tiles.mjs';
import { klarovCornerCut, klarovCuts } from './ipr-3d/klarov-cuts.mjs';
import { ownedRoofs } from './ipr-3d/owned-roof.mjs';
import { strahovCuts } from './ipr-3d/strahov-cuts.mjs';
import { borderProofs, borderRoofs } from './ipr-3d/border-roofs.mjs';
import { hradcanyCuts } from './ipr-3d/hradcany-cuts.mjs';
import { kampaVerifiedCuts } from './ipr-3d/kampa-verified-cuts.mjs';
import { trzisteCuts, trzisteCourtyard } from './ipr-3d/trziste-cuts.mjs';
import { kampaCuts, kampaTile } from './ipr-3d/kampa-cuts.mjs';
import { senovazneCuts, senovazneTile } from './ipr-3d/senovazne-cuts.mjs';
import { petrinCuts } from './ipr-3d/petrin-cuts.mjs';
import { vojtesskaCuts } from './ipr-3d/vojtesska-cuts.mjs';
import { ujezdCuts } from './ipr-3d/ujezd-verified-cuts.mjs';
import { poriciVerifiedCuts } from './ipr-3d/porici-verified-cuts.mjs';
import { verifyPreciseInputs } from './ipr-3d/precise-roof.mjs';
import { rytirskaCut, rytirskaFans, rytirskaTile } from './ipr-3d/rytirska-cuts.mjs';
import { josefovCuts, josefovTile } from './ipr-3d/josefov-cuts.mjs';
import { plateBatch, verifiedRoofCuts } from './ipr-3d/verified-roof-cuts.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const arg = (key) => process.argv.find(v => v.startsWith(`--${key}=`))?.slice(key.length + 3);
const dir = rawDirectory(arg('raw'));
const out = resolve(arg('out') ?? join(root, 'public/data/ipr-3d'));
const reportPath = resolve(arg('report') ?? join(root, 'test-results/ipr-3d/report.json'));
const digest = data => createHash('sha256').update(data).digest('hex');

async function verifiedInputs() {
  let manifest;
  try {
    manifest = JSON.parse(await readFile(join(dir, 'sources.json'), 'utf8'));
  } catch (e) {
    throw new Error(`Nelze načíst ${join(dir, 'sources.json')}. Použijte npm run data:ipr3d -- --raw=… (${e.code ?? e.message}).`);
  }
  if (manifest.version !== 1 || manifest.license !== LICENSE || manifest.attribution !== ATTRIBUTION) {
    throw new Error('Neplatná verze nebo licence manifestu IPR.');
  }
  for (const [kind, source] of Object.entries(SOURCES)) {
    const registered = manifest.inputs?.[kind];
    if (!registered || !Object.entries(source).every(([k, v]) => registered[k] === v)) {
      throw new Error(`Manifest neobsahuje připnutý vstup ${source.file}.`);
    }
    const actual = await fileDigest(join(dir, source.file));
    if (actual.bytes !== source.bytes || actual.sha256 !== source.sha256) {
      throw new Error(`Poškozený nebo neodpovídající archiv ${source.file}.`);
    }
  }
}

async function replaceFile(path, contents) {
  const temp = `${path}.${process.pid}.part`;
  try {
    await writeFile(temp, contents, { flag: 'wx' });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

await verifiedInputs();
const { registry: approved, buildingBatches, inputs, paths } = batchCatalog();
// Výchozí manifest vlastní už vydaný seznam zdrojů. Nové listy připojíme k
// manifestům jejich oddílů, aby se u starších manifestů měnil jen otisk převodníku.
let manifestInputs = inputs;
try {
  manifestInputs = JSON.parse(await readFile(join(root, 'public/data/ipr-3d/manifest.json'), 'utf8')).inputs ?? inputs;
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
for (const [key, source] of Object.entries(manifestInputs)) {
  if (JSON.stringify(inputs[key]) !== JSON.stringify(source)) {
    throw new Error(`Výchozí manifest IPR má neplatný připnutý vstup ${key}.`);
  }
}
const registryPath = arg('registry') ?? (arg('out') ? null : join(root, 'src/data/iprBuildingTiles.json'));
// Archiv rozbalit jednou i pro více oken téhož listu. Výřezy zůstanou oddělené.
const archives = new Map();
function readWindow(path, stem, box) {
  if (!archives.has(path)) archives.set(path, openShapeArchive(path, stem));
  return archives.get(path)(box);
}
const bridgeTiles = JSON.parse(await readFile(new URL('../src/data/iprBridgeTiles.json', import.meta.url), 'utf8'));
const world = {};
for (const name of ['terrain.bin', 'world/base.bin', ...buildingBatches.map(({ file }) => `world/${file}`)]) {
  const raw = await readFile(join(root, 'public/data', name));
  const bytes = name === 'terrain.bin' ? unpackTerrainSync(raw) : unpackWorldSync(raw);
  world[name] = { bytes, sha256: digest(bytes) };
}
const terrain = decodeTerrain(world['terrain.bin'].bytes);
const base = decodeBase(world['world/base.bin'].bytes);

const buildingMatches = [], buildingObjects = [], buildingCandidates = {}, tileBySlot = new Map(), buildingIprIds = new Map(), sharedParts = objectParts();
for (const batch of buildingBatches) {
  const { file, bounds, selection, sheets } = batch;
  if (!selection?.length) throw new Error(`V dávce ${file} chybí schválené vazby.`);
  // Starší výřezy zůstávají na původním listu. D7+ zahrnuje i konkurenty z okolí.
  // Původní prstence pro ověření vlastnictví na Petříně a řezů v Rytířské, Josefově, na Kampě, na Tržišti, Senovážném náměstí a ve Vojtěšské.
  const petrin = file === 't_-4_0.bin';
  const records = selection.some(r => r.secondIprId || r.secondOsmId || clippedSlot(r.slot) || partSlot(r.slot)) || petrin || file === trzisteCuts.tile || file === rytirskaTile || file === josefovTile || file === kampaTile || file === senovazneTile || file === 't_-1_2.bin' ? [] : null;
  const read = records ? (...args) => {
    const rows = readWindow(...args);
    for (const row of rows) records.push(row);
    return rows;
  } : readWindow;
  const candidates = sheets ? (await readBuildingSheets(dir, batch, terrain.waterLevelAsl, read)).objects
    : prepareObjects(readWindow(join(dir, SOURCES.buildings.file), 'BD3_Prah71', krovakBounds(bounds)), terrain.waterLevelAsl);
  verifyCompounds(selection, records);
  verifySharedSources(selection, records);
  verifyClipped(selection, records);
  verifyParts(selection, records);
  const rows = sheets ? matchBuildingWindow(join(root, 'public/data/world'), batch, candidates, selection).rows
    : matchBuildings(decodeTile(world[`world/${file}`].bytes).buildings, candidates, selection);
  const accepted = acceptedObjects(rows, candidates);
  // Společné dělení hran před kvantováním do dm. Klárov používá přesnou vrstvu IPRP.
  for (const o of accepted) if (o.slot === 1941) {
    // Stejný práh jako pro detaily v IPRP a fitIprRoof, ještě na zdroji.
    o.faces = patchSurface(o.faces, 10, 10).filter(f => f.kind !== 2 || Math.hypot(...cross(f.points)) >= .15);
  }
  if (accepted.length !== approved[file].length) {
    throw new Error(`Dávka ${file} ztratila schválenou shodu: ${JSON.stringify(rows.filter(r => r.status !== 'accepted'))}`);
  }
  // Totéž ID_BUD ve více slotech jen jako doložené díly jednoho objektu (D183).
  for (const { slot, id } of accepted) {
    const shared = buildingIprIds.has(id) && sharedParts.get(id)?.includes(slot) && sharedParts.get(id).includes(buildingIprIds.get(id));
    if (tileBySlot.has(slot) || (buildingIprIds.has(id) && !shared)) throw new Error(`Duplicita slotu ${slot} nebo objektu IPR ${id}.`);
    tileBySlot.set(slot, file);
    if (!buildingIprIds.has(id)) buildingIprIds.set(id, slot);
  }
  buildingCandidates[file] = candidates.length;
  buildingMatches.push(...rows);
  const worldSha = world[`world/${file}`].sha256;
  const owned = petrin ? await ownedRoofs(accepted, batch, {
    records, candidates, terrain, borderProofs, worldDir: join(root, 'public/data/world'),
  }) : file === rytirskaTile ? rytirskaFans(rytirskaCut(accepted, records, terrain.waterLevelAsl),
    records, terrain.waterLevelAsl) : accepted;
  let cuts;
  if (petrin) cuts = petrinCuts(records, terrain.waterLevelAsl, borderProofs);
  if (file === ujezdCuts.tile) cuts = ujezdCuts;
  if (file === strahovCuts.tile) cuts = strahovCuts;
  if (file === hradcanyCuts.tile) cuts = plateBatch(hradcanyCuts);
  if (file === kampaTile) cuts = plateBatch(kampaCuts(accepted, records, terrain.waterLevelAsl));
  if (file === josefovTile) cuts = josefovCuts(records, terrain.waterLevelAsl);
  if (file === senovazneTile) cuts = senovazneCuts(records, terrain.waterLevelAsl);
  // Nové desky Tržiště navazují na ověřené řezy D16 ve stejné dlaždici.
  const initial = verifiedRoofCuts(file, rows, owned, worldSha, cuts);
  const panels = verifiedRoofCuts(file, rows, initial, worldSha, trzisteCuts);
  const verified = file === trzisteCuts.tile ? trzisteCourtyard(panels, records, terrain.waterLevelAsl) : panels;
  const cut = vojtesskaCuts(file, rows, verified, worldSha, records, terrain.waterLevelAsl);
  const bordersCut = kampaVerifiedCuts(file, rows, cut, worldSha, records, terrain.waterLevelAsl);
  buildingObjects.push(...klarovCuts(file, rows, bordersCut, worldSha));
}
const bridges = prepareObjects(readShapeArchive(join(dir, SOURCES.bridges.file), 'mosty',
  krovakBounds(BRIDGE_BOUNDS)), terrain.waterLevelAsl);
const bridgeMatches = matchBridges(base.bridges, bridges);
const matches = [...buildingMatches, ...bridgeMatches];
const bridgeObjects = acceptedObjects(bridgeMatches, bridges);
const objects = [...buildingObjects, ...bridgeObjects];
const parts = JSON.parse(await readFile(new URL('../src/data/iprCatalogParts.json', import.meta.url), 'utf8'));
const inputsByPart = {};
const assignedInputs = new Set();
for (const batch of buildingBatches) {
  if (!batch.sheets) continue;
  const part = parts[batch.file];
  const sources = buildingSheetSources(batch);
  for (const source of sources) {
    // 57-1 je už součástí výchozího zdroje `buildings`.
    if (source.sheet === '57-1' || Object.hasOwn(manifestInputs, source.sheet)) continue;
    if (!part || !inputs[source.sheet]) {
      throw new Error(`Nový vstup listu ${source.sheet} v ${batch.file} nemá vlastní oddíl.`);
    }
    inputsByPart[part] ??= {};
    inputsByPart[part][source.sheet] = inputs[source.sheet];
    assignedInputs.add(source.sheet);
  }
}
for (const key of Object.keys(inputs)) {
  if (!Object.hasOwn(manifestInputs, key) && !assignedInputs.has(key)) {
    throw new Error(`Nový vstup ${key} není zapsán v manifestu svého oddílu.`);
  }
}
// Na stejné dlaždici mohou být obě vrstvy. Název souboru střech se určí až po ořezu.
const borders = borderRoofs(buildingObjects, buildingMatches, tileBySlot, join(root, 'public/data/world'));
const porici = poriciVerifiedCuts(buildingObjects, borders);
const verified = klarovCornerCut(porici.objects, porici.borders);
verifyPreciseInputs(verified.objects, buildingMatches, world);
const files = joinIprTiles(encodeBuildingTiles(verified.objects, { borders: verified.borders, compactAbove: 16 * 1024 }),
  encodeTiles(bridgeObjects), bridgeTiles);
if (files.some(f => f.slots.some(slot => tileBySlot.has(slot) && tileBySlot.get(slot) !== tileFile(f.tx, f.tz)))) {
  throw new Error('Zaměřená střecha zasahuje mimo schválenou dlaždici.');
}
if (objects.some(({ slot }) => !files.some(f => f.slots.includes(slot)))) {
  throw new Error('Přijatý objekt po kvantování nemá žádnou geometrii.');
}
// Díly téhož objektu: všechny přijaté, po Float32 bez překryvu nad pás řezu.
if ([...sharedParts.values()].flat().some(slot => !tileBySlot.has(slot))) throw new Error('Neúplné díly objektu IPR.');
const partProofs = checkPartFiles(files, verified.objects, sharedParts);
const tileInfo = files.map(f => ({
  file: f.file, slots: f.slots, vertices: f.vertices, triangles: f.triangles,
  bytes: f.bytes.length, sha256: digest(f.bytes),
  ...(f.preciseXZUnitsPerMeter ? { preciseXZUnitsPerMeter: f.preciseXZUnitsPerMeter } : {}),
  ...(f.cornerXZUnitsPerMeter ? { cornerXZUnitsPerMeter: f.cornerXZUnitsPerMeter } : {}),
}));
// OSM identifikátory patří do ODbL vrstvy. Manifest odkazuje na oba
// členy stejným slotem a jmény polí v odpovídajícím osm-links.
const shared = new Set(buildingMatches.filter(r => r.osmIds.length === 2).map(r => r.slot));
const manifest = {
  version: TILE_VERSION, attribution: ATTRIBUTION, license: LICENSE, horizontalEpsg: 5514, verticalEpsg: 5705,
  waterLevelAsl: terrain.waterLevelAsl, terrainSha256: world['terrain.bin'].sha256,
  unitsPerMeter: QUANTIZATION, inputs: manifestInputs,
  converter: hashPipeline(root, 'tools/build-ipr-3d.mjs', ['package-lock.json', ...paths]).pipelineHash,
  objects: objects.map(({ slot, id, dates, second }) => ({ slot, id, dates, ...(second && { second }),
    ...(shared.has(slot) && { members: ['id', 'secondOsmId'] }) })),
  tiles: tileInfo,
};
const links = {
  version: 1, license: 'ODbL 1.0', attribution: '© přispěvatelé OpenStreetMap',
  sources: Object.fromEntries(Object.entries(world).filter(([k]) => k.startsWith('world/')).map(([k, v]) => [k, v.sha256])),
  buildings: buildingMatches.filter(r => r.status === 'accepted').map(r => ({ slot: r.slot, id: r.osmIds[0],
    ...(shared.has(r.slot) && { secondOsmId: r.osmIds[1] }) })),
  bridges: bridgeMatches.filter(r => r.status === 'accepted').map(r => ({ slot: r.slot, ids: r.osmIds })),
};
// Společná validace slotů, otisků a dekódovaných ploch před rozdělením i zápisem.
// Výchozí dvojice zahrnuje mosty i všechny zdroje (inputs). Další oddíly je neopakují (D189).
const { content, sizes, partSizes } = splitIprCatalog({
  approved, parts, inputsByPart, bridgeTiles, bridges: BRIDGES, files, manifest, links, digest, objectParts: sharedParts,
  world: Object.fromEntries(Object.entries(world).map(([name, value]) => [name, value.bytes])),
});
const gzipBytes = partSizes.reduce((sum, part) => sum + part.gzipBytes, 0);
const report = {
  terrain: { waterLevelAsl: terrain.waterLevelAsl, sha256: world['terrain.bin'].sha256 },
  buildingCandidates, bridgeCandidates: bridges.length, matches, objectParts: partProofs, sizes, partSizes, gzipBytes,
};
await mkdir(dirname(reportPath), { recursive: true });
await replaceFile(reportPath, json(report));
console.table(sizes);
console.table(partSizes);
await mkdir(out, { recursive: true });
for (const [file, bytes] of content) await replaceFile(join(out, file), bytes);
if (registryPath) await replaceFile(resolve(registryPath), registryText(approved));
console.log(`${objects.length} objektů, ${gzipBytes} B gzip; report: ${reportPath}`);
