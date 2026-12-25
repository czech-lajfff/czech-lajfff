// Praha 2 · N03 · dlaždice 2/2 (p2-03).
// Offline inventura a kontrola shod nad celým sousedským lemem dlaždice.
// Vstupní IPR zdroje zůstávají v data-raw; výsledný TSV je odvozený audit.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { IPR_LOW_EAVE, IPR_MIN_EAVE } from '../../src/world/facade';
import { iprLodAdditions, lodBuildingIds } from '../../src/world/iprLodAdditions';
import { isChurchBuilding, isHiddenBuilding } from '../../src/world/landmarkRules';
import { inRing, multiArea } from './geometry.mjs';
import { acceptedObjects, buildingFootprint, matchBuildings } from './pilot.mjs';
import { readBuildingSheets } from './building-sheets.mjs';
import { fileDigest, rawDirectory } from './sources.mjs';
import { encodeTiles } from './tiles.mjs';
import { packIprFile } from './file-pack.mjs';
import { toLocal } from '../lib/proj.mjs';

export const BATCH = {
  tile: [2, 2],
  bounds: [900, 900, 1600, 1600], // dlaždice 2/2 + 100 m lemu pro soutěž
  sheets: ['56-1', '56-2'],
};
export const PART = 'p2-03';
// Offline price: summed positive per-object LOD0+LOD1 triangle delta.
// It ranks and packs candidates; the emitted set is then checked in stable
// Chromium views by tests/dev/p2-n03-budget.mjs.
export const CAMERA_PRICE_FACTOR = 1.0;

const args = Object.fromEntries(process.argv.slice(2).flatMap(arg => {
  const m = /^--([^=]+)=(.*)$/.exec(arg);
  return m ? [[m[1], m[2]]] : [];
}));
const root = resolve(new URL('../../', import.meta.url).pathname);
const raw = rawDirectory(args.raw ?? join(root, 'data-raw'));
const boundaryPath = resolve(args.boundary ?? join(process.env.HOME, 'vysledek/N03/ref/praha2.geojson'));
const outputPath = args.output ? resolve(args.output) : null;
const reportPath = args.report ? resolve(args.report) : null;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const bounds = BATCH.bounds;
const targetFile = tileFile(...BATCH.tile);
const worldDir = join(root, 'public/data/world');
const worldRead = name => readFileSync(join(worldDir, name));
const points = ring => Array.from({ length: ring.length / 2 }, (_, i) => [ring[2 * i], ring[2 * i + 1]]);

const boundaryBytes = readFileSync(boundaryPath);
const boundaryGeo = JSON.parse(boundaryBytes);
const feature = boundaryGeo.features.find(f => f.properties?.kod_mc === 500089);
assert(feature, 'Ve výřezu Geoportálu chybí Praha 2, kód 500089.');
assert(['Polygon', 'MultiPolygon'].includes(feature.geometry.type), 'Hranice Prahy 2 není polygon.');
const district = (feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates)
  .map(poly => poly.map(r => r.map(([lon, lat]) => toLocal(lat, lon))));
const inDistrict = p => district.some(([outer, ...holes]) => inRing(p, outer) && !holes.some(h => inRing(p, h)));
const envelope = p => {
  const xs = [], zs = [];
  for (let i = 0; i < p.length; i += 2) { xs.push(p[i]); zs.push(p[i + 1]); }
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
};
const inWindow = p => {
  const [x0, z0, x1, z1] = envelope(p);
  return x0 <= bounds[2] && z0 <= bounds[3] && x1 >= bounds[0] && z1 >= bounds[1];
};
const centerOf = p => { const [x0, z0, x1, z1] = envelope(p); return [(x0 + x1) / 2, (z0 + z1) / 2]; };
const heightRange = (rec, terrain) => {
  const y = points(rec.p).map(([x, z]) => sampleHeight(terrain, x, z));
  return { base: Math.min(...y), top: Math.max(...y) + rec.h };
};
const gzipSize = bytes => gzipSync(bytes, { level: 9 }).length;
const emptyGeo = { vertices: 0, indices: 0, triangles: 0 };
const geoSize = geo => geo ? {
  vertices: geo.position.length / 3,
  indices: geo.index.length,
  triangles: geo.index.length / 3,
} : emptyGeo;
const safeReason = value => String(value ?? '').replace(/[\t\r\n]+/g, ' ');

const terrain = decodeTerrain(readFileSync(join(root, 'public/data/terrain.bin')));
const targetTile = decodeTile(worldRead(targetFile));
assert.deepEqual([targetTile.tx, targetTile.tz], BATCH.tile);
const lod = decodeLod(worldRead('lod.bin'));
const lodTile = lod.tiles.find(t => t.tx === BATCH.tile[0] && t.tz === BATCH.tile[1]);
assert(lodTile, 'V lod.bin chybí cílová dlaždice.');
const allLodIds = lodBuildingIds(lod);

// Kód MČ se používá jen pro výběr výsledných řádků; OSM sousedů všech MČ zůstávají v soutěži.
const districtRows = targetTile.buildings.map((rec, recordIndex) => ({
  rec, recordIndex, center: centerOf(rec.p),
})).filter(row => inDistrict(row.center));
const exactCounts = new Map();
for (const { rec } of districtRows) exactCounts.set(rec.id, (exactCounts.get(rec.id) ?? 0) + 1);

const { sources, objects } = await readBuildingSheets(raw, BATCH, terrain.waterLevelAsl);
const sourceDigests = await Promise.all(sources.map(async source => ({
  sheet: source.sheet, file: source.file,
  ...(await fileDigest(join(raw, source.file))),
})));

// Stejně jako matchBuildingWindow: všechny OSM obrysy protínající 100m okno
// dostanou jedinečný dočasný klíč, takže části téhož OSM ID zůstanou oddělené.
const worldIndex = JSON.parse(worldRead('index.json'));
const input = [];
let isTargetRecord = 0;
for (const [tx, tz] of worldIndex.list) {
  const file = tileFile(tx, tz), tile = decodeTile(worldRead(file));
  assert.deepEqual([tile.tx, tile.tz], [tx, tz]);
  for (let recordIndex = 0; recordIndex < tile.buildings.length; recordIndex++) {
    const rec = tile.buildings[recordIndex];
    if (!inWindow(rec.p)) continue;
    const center = centerOf(rec.p);
    const target = file === targetFile && inDistrict(center);
    const key = input.length + 1;
    const row = { ...rec, id: key, slot: key, osmId: rec.id, sourceFile: file, recordIndex,
      target, targetRecord: target ? isTargetRecord++ : null };
    input.push(row);
  }
}
const matches = matchBuildings(input, objects, input);
const bySlot = new Map(matches.map(row => [row.slot, row]));
const accepted = acceptedObjects(matches, objects);
const acceptedBySlot = new Map(accepted.map(object => [object.slot, object]));

const results = [];
const eligibleCandidates = [];
for (const districtRow of districtRows) {
  const { rec, recordIndex } = districtRow;
  const source = input.find(row => row.sourceFile === targetFile && row.recordIndex === recordIndex);
  assert(source, `Chybí OSM ${rec.id} v soutěžním okně.`);
  const match = bySlot.get(source.slot);
  const best = match.candidates[0];
  const iprId = best?.id ?? '';
  const matchInfo = best ? {
    iprId: best.id, iou: best.iou, offset: best.offset,
    roofEdgeOffset: best.roofEdgeOffset, wallOffset: best.wallOffset,
  } : null;
  let result = 'záloha';
  let reason = `${match.status}: ${match.reason}`;
  let metrics = { match: matchInfo };

  if (match.status === 'accepted') {
    const object = acceptedBySlot.get(source.slot);
    if (!object) {
      reason = match.reason;
    } else if ((exactCounts.get(rec.id) ?? 0) > 1) {
      result = 'záloha';
      reason = `OSM ID ${rec.id} má ${exactCounts.get(rec.id)} oddělených půdorysů v dlaždici; vazba workeru je klíčována pouze OSM ID.`;
      metrics = { ...metrics, duplicateOsmId: true };
    } else {
      const { base, top } = heightRange(rec, terrain);
      const rawFit = fitIprRoof(rec, object.faces, base);
      const footprintArea = multiArea(buildingFootprint(rec));
      metrics = { ...metrics, base, top, sourceTriangles: object.faces.length,
        footprintArea,
        hidden: isHiddenBuilding(rec), church: isChurchBuilding(rec), minH: rec.minH ?? 0,
        rawFit: rawFit ? { eave: rawFit.eave, seamWidth: rawFit.seamWidth,
          nearTriangles: rawFit.near.length, farTriangles: rawFit.far.length } : null };
      if (isHiddenBuilding(rec)) {
        reason = 'Náhradní geometrie památky (isHiddenBuilding); původní obrys zůstává.';
      } else if (isChurchBuilding(rec)) {
        reason = 'Kostelní fasáda je mimo fitIprRoof; zůstává původní kostelní geometrie.';
      } else if (rec.minH) {
        reason = `Budova s minH=${rec.minH} m; fitIprRoof ji nepřijímá.`;
      } else if (!rawFit) {
        const minRoof = object.faces.filter(f => f.kind === 1).flatMap(f => f.points.map(p => p[1]));
        const low = minRoof.length ? Math.min(...minRoof) - base : null;
        reason = low !== null && low < IPR_LOW_EAVE
          ? `fitIprRoof: okap přibližně ${low.toFixed(2)} m nad patou je pod IPR_LOW_EAVE ${IPR_LOW_EAVE} m.`
          : 'fitIprRoof odmítl krytí, šev nebo geometrii; beze změny společných mezí.';
        metrics = { ...metrics, estimatedMinRoofAboveBase: low };
      } else {
        // Od analysis slotů držet odstup od existujících IPRP/compact pinů.
        const slot = 50000 + source.slot;
        const candidate = { ...object, slot };
        const encoded = encodeTiles([candidate]);
        const outFiles = encoded.map(tile => tile.file);
        if (encoded.length !== 1 || encoded[0].file !== targetFile) {
          reason = `Střecha tvoří díl v jiné dlaždici (${outFiles.join(', ')}); vyžaduje doložený IPRB přesah.`;
          metrics = { ...metrics, outFiles };
        } else {
          const plain = encoded[0].bytes;
          const packed = packIprFile(plain);
          const decoded = decodeIprTile(Uint8Array.from(plain).buffer, ...BATCH.tile);
          const quantFit = fitIprRoof(rec, decoded.get(slot) ?? [], base);
          const cost = { vertices: encoded[0].vertices, indices: encoded[0].triangles * 3,
            triangles: encoded[0].triangles, rawBytes: plain.length, iprzBytes: packed.byteLength,
            gzipBytes: gzipSize(Buffer.from(packed)), sourceSha256: sha(Buffer.from(plain)) };
          metrics = { ...metrics, cost, quantFit: quantFit ? { eave: quantFit.eave,
            seamWidth: quantFit.seamWidth, nearTriangles: quantFit.near.length,
            farTriangles: quantFit.far.length } : null };
          if (!quantFit) {
            reason = 'fitIprRoof po kvantování na 0,1 m selhal; zůstává původní střecha.';
          } else if (cost.gzipBytes > 16 * 1024) {
            reason = `Samostatný IPRZ BIN gzip −9 ${cost.gzipBytes} B překračuje 16 KiB.`;
          } else {
            const info = { rec, base, top, iprRoof: quantFit };
            const oldNear = buildTileGeometry([{ rec, base, top }], isHiddenBuilding);
            const newNear = buildTileGeometry([{ ...info }], isHiddenBuilding);
            const oldNearSize = geoSize(oldNear), newNearSize = geoSize(newNear);
            let lodEntry = lodTile.buildings.find(b => b.id === rec.id);
            let addedByRule = false;
            if (!lodEntry) {
              const additions = iprLodAdditions(lodTile, targetTile.buildings,
                new Map([[rec.id, info]]), allLodIds);
              const row = additions.find(x => x.b.id === rec.id);
              if (row) { lodEntry = row.b; addedByRule = true; }
            }
            if (!lodEntry) {
              reason = 'LOD1: D185 nepřidá chybějící obrys (minH/díra/kostel/památka/hranice dlaždice nebo ID v lod.bin).';
            } else {
              const farBase = heightRange(lodEntry, terrain).base;
              const oldFar = addedByRule ? null : buildLodGeometry([{ b: lodEntry, base: farBase, ...Object.fromEntries(['tx','tz'].map((key,i)=>[key,BATCH.tile[i]])) }], undefined, true);
              const newFar = buildLodGeometry([{ b: lodEntry, base: farBase, tx: BATCH.tile[0], tz: BATCH.tile[1] }], undefined, true,
                new Map([[rec.id, info]]));
              if (!newFar) {
                reason = 'LOD1: buildLodGeometry nevrátil platnou náhradu.';
              } else {
                const oldFarSize = geoSize(oldFar), newFarSize = geoSize(newFar);
                const delta = {
                  nearVertices: newNearSize.vertices - oldNearSize.vertices,
                  nearIndices: newNearSize.indices - oldNearSize.indices,
                  nearTriangles: newNearSize.triangles - oldNearSize.triangles,
                  lodVertices: newFarSize.vertices - oldFarSize.vertices,
                  lodIndices: newFarSize.indices - oldFarSize.indices,
                  lodTriangles: newFarSize.triangles - oldFarSize.triangles,
                };
                const conservativeTriangles = Math.max(0, delta.nearTriangles) + Math.max(0, delta.lodTriangles);
                const lodVertices = Math.max(0, delta.lodVertices), lodIndices = Math.max(0, delta.lodIndices);
                const plainFacade = quantFit.eave < base + IPR_MIN_EAVE;
                const cameraBudgetTris = Math.ceil(conservativeTriangles * CAMERA_PRICE_FACTOR);
                const normalizedPrice = cost.gzipBytes / (16 * 1024) + lodVertices / 2304 +
                  lodIndices / 3072 + cameraBudgetTris / 2000;
                const benefit = footprintArea * best.iou;
                const priority = benefit / Math.max(normalizedPrice, 1 / 1000);
                result = 'způsobilá';
                reason = plainFacade
                  ? `Fit a oba LOD prošly; holá fasáda pod IPR_MIN_EAVE ${IPR_MIN_EAVE} m (okap ${(quantFit.eave - base).toFixed(2)} m), cena ${cost.gzipBytes} B, +${lodVertices} vrcholů/+${lodIndices} indexů; pochozí/kolizní vrstva beze změny.`
                  : `Fit a oba LOD prošly; cena ${cost.gzipBytes} B, konzervativně ${conservativeTriangles} tris, LOD1 +${lodVertices} vrcholů/+${lodIndices} indexů.`;
                metrics = { ...metrics, plainFacade, delta, conservativeTriangles,
                  lodVertices, lodIndices, lodAddedByD185: addedByRule, cameraBudgetTris,
                  normalizedPrice, benefit, priority,
                  walkability: 'beze změny: IPR mění pouze vykreslení; OSM/kolize a pochozí povrchy zůstávají.' };
                eligibleCandidates.push({ osmId: rec.id, recordIndex, sourceSlot: source.slot,
                  iprId: object.id, rec, object, metrics, matchInfo });
              }
            }
          }
        }
      }
    }
  }
  results.push({ osmId: rec.id, recordIndex, tile: targetFile.replace('.bin', ''),
    iprId, status: result, reason, metrics,
    center: districtRow.center, type: rec.t ?? '', name: rec.name ?? '',
    duplicateCount: exactCounts.get(rec.id) ?? 1, matchStatus: match.status,
  });
}

// Přínos/cena: plocha půdorysu vážená IoU dělená součtem podílů ceny BIN,
// LOD1 rezervy (vrcholy/indexy) a konzervativního rozpočtu tris. Greedy výběr
// pokračuje i po drahém kandidátovi; levnější dům tak může využít zbylou rezervu.
const FIRST_SLOT = 5000 + 2 * 128; // p2-03, 128-slotový jmenný blok po p2-01/p2-02
const ranked = [...eligibleCandidates].sort((a, b) => b.metrics.priority - a.metrics.priority ||
  b.metrics.benefit - a.metrics.benefit || a.osmId - b.osmId || a.recordIndex - b.recordIndex);
const selected = [], skip = new Map();
let cameraPriceTotal = 0, rawTrianglesTotal = 0, lodVerticesTotal = 0, lodIndicesTotal = 0, binGzip = 0;
function encodedSelection(candidates) {
  return encodeTiles(candidates.map((candidate, i) => ({ ...candidate.object, slot: FIRST_SLOT + i })));
}
for (const candidate of ranked) {
  if (selected.length >= 128) { skip.set(candidate.sourceSlot, 'Limit 128 objektů na dlaždici.'); continue; }
  const { conservativeTriangles, cameraBudgetTris, lodVertices, lodIndices } = candidate.metrics;
  if (cameraPriceTotal + cameraBudgetTris > 2000) {
    skip.set(candidate.sourceSlot, `Cena kamery: ${cameraPriceTotal} + ${cameraBudgetTris} > 2 000 (koeficient ${CAMERA_PRICE_FACTOR}).`);
    continue;
  }
  if (lodVerticesTotal + lodVertices > 2304 || lodIndicesTotal + lodIndices > 3072) {
    skip.set(candidate.sourceSlot, `Rezerva LOD1: ${lodVerticesTotal}+${lodVertices}/${lodIndicesTotal}+${lodIndices} > 2 304 vrcholů/3 072 indexů.`);
    continue;
  }
  const trial = [...selected, candidate];
  const files = encodedSelection(trial);
  if (files.length !== 1 || files[0].file !== targetFile) {
    skip.set(candidate.sourceSlot, `Přesah mimo ${targetFile}; chybí ověřený IPRB proof.`);
    continue;
  }
  const packed = packIprFile(files[0].bytes);
  const trialGzip = gzipSize(Buffer.from(packed));
  if (trialGzip > 16 * 1024) {
    skip.set(candidate.sourceSlot, `BIN gzip −9 ${trialGzip} B překračuje 16 KiB.`);
    continue;
  }
  selected.push(candidate);
  cameraPriceTotal += cameraBudgetTris;
  rawTrianglesTotal += conservativeTriangles;
  lodVerticesTotal += lodVertices;
  lodIndicesTotal += lodIndices;
  binGzip = trialGzip;
}

const selectedSlots = new Map(selected.map((candidate, i) => [candidate.sourceSlot, FIRST_SLOT + i]));
for (const row of results) {
  if (selectedSlots.has(input.find(x => x.sourceFile === targetFile && x.recordIndex === row.recordIndex)?.slot)) {
    const slot = selectedSlots.get(input.find(x => x.sourceFile === targetFile && x.recordIndex === row.recordIndex)?.slot);
    row.status = 'vydáno';
    row.reason = `Vydáno slot ${slot}; pořadí přínosu ${selected.findIndex(x => selectedSlots.get(x.sourceSlot) === slot) + 1}/${selected.length}.`;
    row.slot = slot;
  } else if (row.status === 'způsobilá') {
    const source = input.find(x => x.sourceFile === targetFile && x.recordIndex === row.recordIndex);
    row.status = 'záloha';
    row.reason = skip.get(source?.slot) ?? 'Nezařazeno po výběru podle ceny/přínosu.';
  }
}
const batch = { ...BATCH, buildings: selected.map((candidate, i) => ({
  slot: FIRST_SLOT + i, id: candidate.osmId, iprId: candidate.iprId,
})) };
const batchPath = join(root, 'tools/ipr-3d/batches/t_2_2.json');
writeFileSync(batchPath, JSON.stringify(batch, null, 2) + '\n');

const summary = {
  district: { code: 500089, featureSha256: sha(boundaryBytes), areaM2: feature.properties.SHAPE__Area },
  tile: BATCH.tile, tileFile: targetFile, bounds,
  recordsInTile: targetTile.buildings.length,
  recordsInDistrict: districtRows.length,
  uniqueOsmIdsInDistrict: new Set(districtRows.map(r => r.rec.id)).size,
  competingOsmsInWindow: input.length,
  sourceDigests,
  sourceObjects: objects.length,
  matches: Object.fromEntries(['accepted','ambiguous','rejected'].map(status => [status, matches.filter(row => row.status === status).length])),
  results: Object.fromEntries([...new Set(results.map(row => row.status))].map(status => [status, results.filter(row => row.status === status).length])),
  selected: selected.length,
  eligibleBeforePrice: eligibleCandidates.length,
  selectedCost: { conservativeTrianglesRaw: rawTrianglesTotal, cameraBudgetPrice: cameraPriceTotal,
    cameraPriceFactor: CAMERA_PRICE_FACTOR, lodVertices: lodVerticesTotal,
    lodIndices: lodIndicesTotal, binGzipBytes: binGzip },
  selection: selected.map((candidate, i) => ({ slot: FIRST_SLOT + i, osmId: candidate.osmId,
    iprId: candidate.iprId, priority: candidate.metrics.priority, benefit: candidate.metrics.benefit,
    cost: { gzipBytes: candidate.metrics.cost.gzipBytes, conservativeTriangles: candidate.metrics.conservativeTriangles,
      lodVertices: candidate.metrics.lodVertices, lodIndices: candidate.metrics.lodIndices } })),
  batchPath,
};

if (outputPath) {
  const header = ['OSM ID', 'IPR ID', 'dlaždice', 'výsledek', 'důvod'];
  const lines = results.map(row => [row.osmId, row.iprId, row.tile, row.status, row.reason].map(safeReason).join('\t'));
  writeFileSync(outputPath, `${header.join('\t')}\n${lines.join('\n')}\n`);
}
if (reportPath) writeFileSync(reportPath, JSON.stringify({ summary, batch, results }, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));
