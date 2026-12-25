// Hromadná inventura Prahy 2, dlaždice 0/3, oddíl p2-07.
// Použití: node tools/ipr-3d/p2-n07-inventory.mjs --district=/cesta/praha2.geojson
//          [--raw=/cesta/k/data-raw] [--results=test-results/p2-n07] [--write-inputs]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createServer } from 'vite';
import { toLocal } from '../lib/proj.mjs';
import { decodeIprTile, IPR3_MAX_OBJECTS } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildingFootprint, acceptedObjects } from './pilot.mjs';
import { buildingSheetSources, matchBuildingWindow, readBuildingSheets } from './building-sheets.mjs';
import { inRing, multiArea } from './geometry.mjs';
import { encodeBuildingTiles } from './tiles.mjs';
import { packIprFile } from './file-pack.mjs';
import { rawDirectory, json } from './sources.mjs';
import { buildingEnvelopeCenter, firstMatchObstacle, iprBenefitPerBudget, isN07PublishedSlot,
  isWalkableProceduralRoof, N07_PRAHA2 } from './p2-n07-rules.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const arg = key => process.argv.find(value => value.startsWith(`--${key}=`))?.slice(key.length + 3);
const districtPath = resolve(arg('district') ?? 'praha2.geojson');
const raw = rawDirectory(resolve(arg('raw') ?? join(root, 'data-raw')));
const resultDir = resolve(arg('results') ?? 'test-results/p2-n07');
const tileName = tileFile(...N07_PRAHA2.tile);
const ownerPath = join(root, 'public/data/world', tileName);
const worldDir = join(root, 'public/data/world');
const districtBytes = readFileSync(districtPath);
const districtHash = createHash('sha256').update(districtBytes).digest('hex');
const districtJson = JSON.parse(districtBytes);
const districtFeature = districtJson.features?.find(feature => Number(feature.properties?.kod_mc) === N07_PRAHA2.districtCode);
assert.ok(districtFeature, `Ve výřezu není MČ ${N07_PRAHA2.districtCode}.`);
const multiPolygon = districtFeature.geometry?.type === 'Polygon'
  ? [districtFeature.geometry.coordinates]
  : districtFeature.geometry?.type === 'MultiPolygon' ? districtFeature.geometry.coordinates : null;
assert.ok(multiPolygon, 'Hranice MČ nemá Polygon nebo MultiPolygon.');
const district = multiPolygon.map(polygon => polygon.map(ring => ring.map(([lon, lat]) => toLocal(lat, lon))));
const contains = point => district.some(([outer, ...holes]) => inRing(point, outer) && !holes.some(hole => inRing(point, hole)));
const batchShell = { tile: N07_PRAHA2.tile, bounds: N07_PRAHA2.bounds, sheets: N07_PRAHA2.sheets };
buildingSheetSources(batchShell);
const terrain = decodeTerrain(readFileSync(join(root, 'public/data/terrain.bin')));
const tile = decodeTile(readFileSync(ownerPath));
assert.deepEqual([tile.tx, tile.tz], N07_PRAHA2.tile);
const target = tile.buildings
  .filter(building => contains(buildingEnvelopeCenter(building.p)))
  .sort((a, b) => a.id - b.id);
assert.equal(new Set(target.map(building => building.id)).size, target.length, 'OSM ID opakované v dlaždici.');
const selection = target.map((building, index) => ({ id: building.id, slot: N07_PRAHA2.tempSlotStart + index }));
const { objects: iprObjects, sources: verifiedSources } = await readBuildingSheets(raw, batchShell, terrain.waterLevelAsl);
assert.deepEqual(verifiedSources.map(source => source.sheet), N07_PRAHA2.sheets);
const matches = matchBuildingWindow(worldDir, batchShell, iprObjects, selection).rows;
assert.equal(matches.length, target.length);
const accepted = acceptedObjects(matches, iprObjects);
const matchByTempSlot = new Map(matches.map(row => [row.slot, row]));
const recById = new Map(target.map(building => [building.id, building]));
const oldRegistry = JSON.parse(readFileSync(join(root, 'src/data/iprBuildingTiles.json')));
// Vlastní vydané sloty jsou vstupem, který tato inventura nahrazuje.
// Ostatní oddíly a sloty dál blokují dvojí nárok i po opakovaném běhu.
const oldRows = Object.entries(oldRegistry).flatMap(([file, rows]) =>
  rows.filter(row => !isN07PublishedSlot(file, row.slot)));
const oldOsm = new Set(oldRows.flatMap(row => [row.id, row.secondOsmId].filter(Number.isSafeInteger)));
const oldIpr = new Set(oldRows.flatMap(row => [row.iprId, row.secondIprId].filter(Number.isSafeInteger)));
const oldLod = decodeLod(readFileSync(join(worldDir, 'lod.bin')));
const lodIds = new Set(oldLod.tiles.flatMap(row => row.buildings.map(building => building.id)));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const vite = await createServer({
  root, configFile: false, envFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});

try {
  const { fitIprRoof } = await vite.ssrLoadModule('/src/world/iprRoof.ts');
  const { sampleHeight } = await vite.ssrLoadModule('/src/world/heightfield.ts');
  const { buildingStyle } = await vite.ssrLoadModule('/src/world/buildingGeometry.ts');
  const { IPR_MIN_EAVE, IPR_LOW_EAVE } = await vite.ssrLoadModule('/src/world/facade.ts');
  const { iprLodAdditions, IPR_LOD_EXCLUDED } = await vite.ssrLoadModule('/src/world/iprLodAdditions.ts');
  const staging = [];

  for (const object of accepted) {
    const row = matchByTempSlot.get(object.slot);
    const id = row.osmIds[0], rec = recById.get(id);
    assert.ok(rec, `Chybí OSM záznam ${id}.`);
    if (oldOsm.has(id)) {
      staging.push({ slot: object.slot, id, iprId: object.id, state: 'fallback', reason: 'OSM ID už má zveřejněnou vazbu.' });
      continue;
    }
    if (oldIpr.has(object.id)) {
      staging.push({ slot: object.slot, id, iprId: object.id, state: 'fallback', reason: 'ID_BUD už patří jiné vydané vazbě.' });
      continue;
    }

    const style = buildingStyle(rec);
    if (isWalkableProceduralRoof(style)) {
      staging.push({ slot: object.slot, id, iprId: object.id, state: 'fallback', reason: 'Původní pochozí `flatTop` se zachovává (pravidlo D187).', style });
      continue;
    }

    // Přesah do sousední dlaždice by vyžadoval důkaz IPRB v sdíleném
    // border-roofs.mjs (vlastní S01). Ponechává se na náhradní geometrii.
    const initialFiles = encodeBuildingTiles([object], { borders: new Map(), compactAbove: 16 * 1024 });
    if (initialFiles.length !== 1 || initialFiles[0].file !== tileName) {
      staging.push({ slot: object.slot, id, iprId: object.id, state: 'fallback',
        reason: 'Přesah do sousední dlaždice; IPRB vyžaduje sdílenou aktualizaci border-roofs.mjs.', style });
      continue;
    }
    const finalSlot = N07_PRAHA2.slotStart + staging.filter(entry => entry.state === 'issued').length;
    const source = { ...object, slot: finalSlot };
    const files = encodeBuildingTiles([source], { borders: new Map(), compactAbove: 16 * 1024 });
    const packed = files[0].bytes;
    const decoded = decodeIprTile(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength), tile.tx, tile.tz);
    const faces = decoded.get(finalSlot);
    const height = [];
    for (let i = 0; i < rec.p.length; i += 2) height.push(sampleHeight(terrain, rec.p[i], rec.p[i + 1]));
    const base = Math.min(...height), top = Math.max(...height) + rec.h;
    const roof = faces ? fitIprRoof(rec, faces, base) : null;
    if (!roof) {
      staging.push({ slot: object.slot, id, iprId: object.id, state: 'fallback', reason: '`fitIprRoof` vrátil null po dekódování; bez obcházení mezí.', style });
      continue;
    }
    const hasLod = lodIds.has(id);
    const additions = hasLod ? [] : iprLodAdditions(
      { tx: tile.tx, tz: tile.tz, buildings: [] }, target,
      new Map([[id, { rec, base, top, iprRoof: roof }]]), lodIds,
    );
    if (!hasLod && !additions.some(building => building.b.id === id)) {
      const reason = IPR_LOD_EXCLUDED.has(id) ? IPR_LOD_EXCLUDED.get(id) :
        'LOD1 D185 nesplňuje jedinečný místní záznam nebo celý obrys v dlaždici.';
      staging.push({ slot: object.slot, id, iprId: object.id, state: 'fallback', reason, style });
      continue;
    }
    const iou = row.candidates[0].iou;
    const coveredArea = Math.min(multiArea(buildingFootprint(rec)), multiArea(object.footprint));
    const individualBytes = gzipSync(packIprFile(packed), { level: 9 }).length;
    const triangles = files[0].triangles;
    const cameraTriangles = roof.near.length + roof.far.length;
    const pricePriority = iprBenefitPerBudget({ coveredArea, iou, gzipBytes: individualBytes, cameraTriangles });
    const plainFacade = roof.eave < base + IPR_MIN_EAVE;
    const reason = [
      `Jednoznačná shoda (IoU ${row.candidates[0].iou.toFixed(3)}, odstup ${row.candidates[0].offset.toFixed(2)} m).`,
      plainFacade && `Okap ${(roof.eave - base).toFixed(2)} m < IPR_MIN_EAVE ${IPR_MIN_EAVE} m: holá fasáda.`,
      hasLod ? 'LOD1 už v lod.bin.' : 'LOD1 doplnění podle D185.',
    ].filter(Boolean).join(' ');
    staging.push({
      slot: object.slot, id, iprId: object.id, state: 'issued', reason,
      object, rec, row, style, roof, base, top, faces,
      iou, offset: row.candidates[0].offset, gap: row.candidates[1] ? iou - row.candidates[1].iou : null,
      coveredArea, gzipBytes: individualBytes, triangles, priority: pricePriority,
      cameraTriangles, lod: hasLod ? 'již v lod.bin' : 'D185 doplnění',
      plainFacade,
      lowEaveMargin: roof.eave - base - IPR_LOW_EAVE,
      nearTriangles: roof.near.length, farTriangles: roof.far.length,
    });
  }

  const eligible = staging.filter(row => row.state === 'issued').sort((a, b) =>
    b.priority - a.priority || b.coveredArea - a.coveredArea || b.iou - a.iou || a.id - b.id);
  const selected = [];
  for (const candidate of eligible) {
    if (selected.length >= IPR3_MAX_OBJECTS) {
      candidate.state = 'fallback'; candidate.reason = 'Limit 128 objektů na dlaždici.';
      continue;
    }
    const cameraTriangles = selected.reduce((sum, item) => sum + item.cameraTriangles, 0) + candidate.cameraTriangles;
    if (cameraTriangles > N07_PRAHA2.maxCameraTriangles) {
      candidate.state = 'fallback';
      candidate.reason = `Limit ${N07_PRAHA2.maxCameraTriangles} trojúhelníků v kameře (LOD0+LOD1: ${cameraTriangles}).`;
      continue;
    }
    const trial = [...selected, candidate];
    const slotMap = new Map(trial.map((item, index) => [item.slot, N07_PRAHA2.slotStart + index]));
    const objects = trial.map(item => ({ ...item.object, slot: slotMap.get(item.slot) }));
    const files = encodeBuildingTiles(objects, { borders: new Map(), compactAbove: 16 * 1024 });
    const owner = files.find(file => file.file === tileName);
    const gzipBytes = owner ? gzipSync(packIprFile(owner.bytes), { level: 9 }).length : Infinity;
    if (files.length !== 1 || !owner || gzipBytes > 16 * 1024) {
      candidate.state = 'fallback'; candidate.reason = `BIN IPRZ po přidání překročil rozpočet (${gzipBytes} B gzip).`;
      continue;
    }
    selected.push(candidate);
  }
  selected.forEach((row, index) => { row.finalSlot = N07_PRAHA2.slotStart + index; });

  const buildingRows = selected.map(row => ({ slot: row.finalSlot, id: row.id, iprId: row.iprId }));
  const finalBatch = { ...batchShell, buildings: buildingRows };
  const finalObjects = selected.map(row => ({ ...row.object, slot: row.finalSlot }));
  const finalFiles = encodeBuildingTiles(finalObjects, { borders: new Map(), compactAbove: 16 * 1024 });
  assert.equal(finalFiles.length, 1, 'Všechny střechy musí být zabaleny do jedné vlastnické dlaždice.');
  assert.equal(finalFiles[0].file, tileName);
  const finalGzipBytes = gzipSync(packIprFile(finalFiles[0].bytes), { level: 9 }).length;
  assert.ok(finalGzipBytes <= 16 * 1024, `BIN ${finalGzipBytes} B gzip > 16 KiB.`);
  assert.ok(finalFiles[0].triangles <= 2_000, 'Hrubý strop trianglů IPR překročen ještě před prohlížečem.');

  for (const row of staging) {
    if (row.state !== 'issued') continue;
    const saved = selected.find(item => item.id === row.id);
    if (!saved) { row.state = 'fallback'; row.reason = 'Nevešlo se do konečného rozpočtu.'; }
  }

  const resultRows = target.map((building, index) => {
    const row = matchByTempSlot.get(N07_PRAHA2.tempSlotStart + index);
    const matchFailure = firstMatchObstacle(row);
    if (matchFailure) return { osm: building.id, ipr: row.candidates?.[0]?.id ?? '', result: 'náhradní geometrie', reason: matchFailure };
    const issue = staging.find(entry => entry.slot === row.slot);
    assert.ok(issue, `Chybí výsledek pro OSM ${building.id}.`);
    return { osm: building.id, ipr: issue.iprId,
      result: issue.state === 'issued' ? 'vydáno' : 'náhradní geometrie', reason: issue.reason };
  }).sort((a, b) => a.osm - b.osm);
  const tsv = [
    'OSM ID\tIPR ID\tdlaždice\tvýsledek\tdůvod',
    ...resultRows.map(row => [row.osm, row.ipr, '0/3', row.result, row.reason].join('\t')),
  ].join('\n') + '\n';
  mkdirSync(resultDir, { recursive: true });
  writeFileSync(join(resultDir, 'inventura.tsv'), tsv);

  const metrics = {
    district: { code: N07_PRAHA2.districtCode, sha256: districtHash, bytes: districtBytes.length, path: districtPath },
    tile: tileName,
    bounds: N07_PRAHA2.bounds,
    sheets: verifiedSources.map(({ sheet, file, bytes, sha256, url }) => ({ sheet, file, bytes, sha256, url })),
    osm: { records: target.length, unique: new Set(target.map(row => row.id)).size },
    matching: {
      sourceObjects: iprObjects.length,
      geometricAccepted: matches.filter(row => row.status === 'accepted').length,
      dualClaims: matches.filter(row => row.status === 'ambiguous').length,
      noOverlap: matches.filter(row => !row.candidates?.length).length,
    },
    result: {
      issuedRecords: selected.length,
      issuedParts: selected.length,
      uniqueOsmBuildings: new Set(selected.map(row => row.id)).size,
      uniqueIprBuildings: new Set(selected.map(row => row.iprId)).size,
      fallback: resultRows.filter(row => row.result !== 'vydáno').length,
      plainFacadeBelowIprMinEave: selected.filter(row => row.plainFacade).length,
      lod1AlreadyPresent: selected.filter(row => row.lod === 'již v lod.bin').length,
      lod1D185Additions: selected.filter(row => row.lod === 'D185 doplnění').length,
      borderFragments: 0,
      fileCount: finalFiles.length,
      tileGzipBytes: finalGzipBytes,
      ipr3RawBytes: finalFiles[0].bytes.length,
      storedTriangles: finalFiles[0].triangles,
      summedNearFarTriangles: selected.reduce((sum, row) => sum + row.cameraTriangles, 0),
      cameraTriangleBudget: N07_PRAHA2.maxCameraTriangles,
      drawCalls: null,
      part: N07_PRAHA2.section,
      partGzipBytes: null,
    },
    priority: 'coveredArea × IoU / (IPRZ gzip B / 16384 + max(1, near+far tris) / 2000), sestupně',
    inventoryCounts: Object.fromEntries([...new Set(resultRows.map(row => row.result))].sort()
      .map(result => [result, resultRows.filter(row => row.result === result).length])),
    resultRows,
    selected: selected.map(row => ({ slot: row.finalSlot, osm: row.id, ipr: row.iprId, iou: row.iou,
      offset: row.offset, priority: row.priority, gzipBytes: row.gzipBytes, triangles: row.triangles,
      cameraTriangles: row.cameraTriangles,
      nearTriangles: row.nearTriangles, farTriangles: row.farTriangles, lod: row.lod,
      plainFacade: row.plainFacade })),
    output: {
      batch: 'tools/ipr-3d/batches/t_0_3.json',
      borders: null,
      inputSha256: digest(Buffer.from(json(finalBatch))),
      ipr3Sha256: digest(finalFiles[0].bytes),
      iprzSha256: digest(packIprFile(finalFiles[0].bytes)),
    },
  };
  assert.equal(resultRows.length, target.length);
  assert.equal(metrics.result.uniqueOsmBuildings, selected.length);
  assert.equal(metrics.result.uniqueIprBuildings, selected.length);
  writeFileSync(join(resultDir, 'report.json'), json(metrics));
  if (process.argv.includes('--write-inputs')) {
    writeFileSync(join(root, 'tools/ipr-3d/batches/t_0_3.json'), json(finalBatch));
  }
  console.log(JSON.stringify({ ...metrics, resultRows: undefined, selected: undefined }, null, 2));
} finally {
  await vite.close();
}
