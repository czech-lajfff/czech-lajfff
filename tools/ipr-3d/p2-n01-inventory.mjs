// N01 · Praha 2, jedna dlaždice světa x = 1, z = 3 (soubor t_1_3.bin, oddíl p2-01).
// Offline inventura. Při párování použijeme stejné okno 150 m, matchBuildings,
// fitIprRoof, produkční LOD1 generátor a IPRZ zabalovač jako hlavní řetězec IPR.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import polygonClipping from 'polygon-clipping';
import { decodeLod, decodeTerrain, decodeTile, TILE_SIZE, tileFile } from '../../src/data/worldCodec.mjs';
import { asPolygon, inRing, multiArea } from './geometry.mjs';
import { buildingSheetSources, readBuildingSheets } from './building-sheets.mjs';
import { openShapeArchive } from './shapefile.mjs';
import { acceptedObjects, matchBuildings } from './pilot.mjs';
import { encodeBuildingTiles, QUANTIZATION, TILE_VERSION } from './tiles.mjs';
import { packIprFile } from './file-pack.mjs';
import { ATTRIBUTION, LICENSE, rawDirectory } from './sources.mjs';
import { toLocal } from '../lib/proj.mjs';
import { hashPipeline } from '../lib/pipelineHash.mjs';
import { batchCatalog } from './batches.mjs';
import { P2_N01_TILES } from './p2-n01-scope.mjs';
import { appendedLayers } from '../../src/data/iprAppend.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const arg = key => process.argv.find(a => a.startsWith(`--${key}=`))?.slice(key.length + 3);
const raw = rawDirectory(arg('raw'));
const boundaryPath = resolve(arg('boundary') ?? '');
const outDir = resolve(arg('out') ?? '/tmp/p2-n01');
if (!arg('raw') || !arg('boundary')) throw new Error('Použití: npx vite-node tools/ipr-3d/p2-n01-inventory.mjs --raw=/…/data-raw --boundary=/…/praha2.geojson --out=/…/N01');

const sheetsAvailable = ['56-1', '56-2', '57-1', '57-2'];
const cityCode = 500089;
const scopeTiles = new Set(P2_N01_TILES.map(([x, z]) => `${x},${z}`));
const worldDir = join(root, 'public/data/world');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const intersects = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

const geojson = JSON.parse(readFileSync(boundaryPath, 'utf8'));
const feature = geojson.features?.find(f => Number(f.properties?.kod_mc) === cityCode);
if (!feature || !['Polygon', 'MultiPolygon'].includes(feature.geometry?.type)) throw new Error('Hranice MČ Praha 2 (500089) v GeoJSON chybí.');
const district = (feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates)
  .map(poly => poly.map(ring => ring.map(([lon, lat]) => toLocal(lat, lon))));
const contains = p => district.some(([outer, ...holes]) => inRing(p, outer) && !holes.some(h => inRing(p, h)));

const decodedWorld = [];
for (const file of readdirSync(worldDir).filter(n => /^t_-?\d+_-?\d+\.bin$/.test(n)).sort()) {
  const tile = decodeTile(readFileSync(join(worldDir, file)));
  decodedWorld.push({ file, tx: tile.tx, tz: tile.tz, buildings: tile.buildings });
}
const tiles = [];
for (const { file, tx, tz, buildings } of decodedWorld) {
  const x0 = tx * TILE_SIZE, z0 = tz * TILE_SIZE, x1 = x0 + TILE_SIZE, z1 = z0 + TILE_SIZE;
  const areaM2 = multiArea(polygonClipping.intersection(district, asPolygon([[x0, z0], [x1, z0], [x1, z1], [x0, z1]])));
  if (areaM2 <= 1) continue;
  const records = buildings.filter(({ p }) => {
    const xs = p.filter((_, i) => i % 2 === 0), zs = p.filter((_, i) => i % 2 === 1);
    return contains([(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2]);
  });
  tiles.push({ tx, tz, file, areaM2, records });
}
tiles.sort((a, b) => a.tz - b.tz || a.tx - b.tx);
const assigned = tiles.filter(t => scopeTiles.has(`${t.tx},${t.tz}`));
const targetRecords = assigned.flatMap(t => t.records.map(rec => ({ tile: t, rec })));

const cache = new Map();
function readCachedArchive(path, stem, bounds) {
  if (!cache.has(path)) cache.set(path, openShapeArchive(path, stem));
  return cache.get(path)(bounds);
}
function sheetsFor(batch) {
  let error;
  for (let mask = 1; mask < (1 << sheetsAvailable.length); mask++) {
    const sheets = sheetsAvailable.filter((_, i) => mask & (1 << i));
    try { buildingSheetSources({ ...batch, sheets }); return sheets; }
    catch (e) { error = e; }
  }
  throw error ?? new Error(`Pro ${tileFile(...batch.tile)} chybí mapový list IPR.`);
}
function envelope(building) {
  const xs = building.p.filter((_, i) => i % 2 === 0), zs = building.p.filter((_, i) => i % 2 === 1);
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}

const matchesByRecord = new Map();
const sourceSheets = new Set();
const selectionCount = new Map();
for (const tile of assigned) {
  if (!tile.records.length) continue;
  const bounds = [tile.tx * TILE_SIZE - 150, tile.tz * TILE_SIZE - 150,
    (tile.tx + 1) * TILE_SIZE + 150, (tile.tz + 1) * TILE_SIZE + 150];
  const batch = { tile: [tile.tx, tile.tz], bounds };
  batch.sheets = sheetsFor(batch);
  for (const sheet of batch.sheets) sourceSheets.add(sheet);
  const { objects } = await readBuildingSheets(raw, batch, decodeTerrain(readFileSync(join(root, 'public/data/terrain.bin'))).waterLevelAsl, readCachedArchive);
  const selection = tile.records.map((b, i) => ({ slot: i + 1, id: b.id, index: i }));
  const chosen = new Map(tile.records.map((b, i) => [b, selection[i]]));
  const input = [], positions = new Map();
  for (const data of decodedWorld) {
    for (const building of data.buildings) {
      const row = data.file === tile.file ? chosen.get(building) : undefined;
      const inside = intersects(envelope(building), bounds);
      if (row) {
        if (positions.has(row.index)) throw new Error(`Záznam OSM ${building.id} je v dlaždici zapsáno vícekrát.`);
        if (!inside) throw new Error(`OSM ${building.id} je mimo okno 150 m.`);
        positions.set(row.index, input.length);
      } else if (!inside) continue;
      input.push({ ...row, ...building, file: data.file, osmId: building.id, id: input.length + 1 });
    }
  }
  const allRows = matchBuildings(input, objects, input);
  for (const { id, index: recordIndex } of selection) {
    const index = positions.get(recordIndex);
    if (index === undefined) throw new Error(`V okně ${tile.file} chybí záznam OSM ${id}.`);
    const row = { ...allRows[index], osmIds: [id] };
    matchesByRecord.set(`${tile.file}#${recordIndex}`, { tile, rec: tile.records[recordIndex], row, candidates: objects, batch, recordIndex });
  }
  selectionCount.set(tile.file, { osm: tile.records.length, outlineWindow: input.length, ipr: objects.length, sheets: batch.sheets });
  console.log(`${tile.file}: ${tile.records.length} záznamů OSM Praha 2, ${input.length} konkurentů v okně, ${objects.length} objektů IPR; listy ${batch.sheets.join(',')}`);
}

// Dvojí nárok se kontroluje i mezi samostatnými okny: oba kandidáti zůstávají na náhradní geometrii.
const claims = new Map();
for (const item of matchesByRecord.values()) {
  const c = item.row.candidates?.[0];
  if (item.row.status === 'accepted' && c && c.iou >= 0.5) {
    if (!claims.has(c.id)) claims.set(c.id, []);
    claims.get(c.id).push(item);
  }
}
for (const group of claims.values()) if (group.length > 1) for (const item of group) {
  item.row.status = 'ambiguous';
  item.row.reason = 'Dvojí nárok: stejné ID_BUD si nárokují nejméně dva obrysy v rozsahu.';
}

const { sampleHeight } = await import('../../src/world/heightfield.ts');
const { buildLodGeometry, buildTileGeometry } = await import('../../src/world/buildingGeometry.ts');
const { fitIprRoof } = await import('../../src/world/iprRoof.ts');
const { IPR_LOD_EXCLUDED, iprLodAdditions, lodBuildingIds } = await import('../../src/world/iprLodAdditions.ts');
const { isChurchBuilding, isHiddenBuilding } = await import('../../src/world/landmarkRules.ts');
const { IPR_MIN_EAVE, IPR_LOW_EAVE, iprPlainFacade } = await import('../../src/world/facade.ts');
const terrainBytes = readFileSync(join(root, 'public/data/terrain.bin'));
const terrain = decodeTerrain(terrainBytes);
const lodData = decodeLod(readFileSync(join(worldDir, 'lod.bin')));
const lodIds = lodBuildingIds(lodData);
const height = (x, z) => sampleHeight(terrain, x, z);
const byTileRecords = new Map(assigned.map(t => [t.file, t.records]));
const rowResults = [];
const candidates = [];

function levels(rec) {
  const y = Array.from({ length: rec.p.length / 2 }, (_, i) => height(rec.p[i * 2], rec.p[i * 2 + 1]));
  return { base: Math.min(...y), top: Math.max(...y) + rec.h };
}
function triangles(mesh) { return mesh?.index?.length ? mesh.index.length / 3 : 0; }

for (const item of matchesByRecord.values()) {
  const { rec, tile, row } = item;
  const best = row.candidates?.[0];
  const iprId = best?.id ?? '';
  let matchReason = row.reason ?? '';
  if (row.status === 'rejected' && best && matchReason === 'Překryv nebo odstup nesplnil mez.') {
    const failures = [];
    if (best.iou < 0.65) failures.push(`IoU ${best.iou.toFixed(3)} < 0.65`);
    if (best.offset === null || best.offset > 3) failures.push(`odstup ${best.offset === null ? 'nelze určit' : best.offset.toFixed(2) + ' m'} > 3 m`);
    matchReason = failures.join('; ') || matchReason;
  }
  if (row.status === 'ambiguous' && matchReason === 'Příliš malý odstup skóre dalších kandidátů.') {
    matchReason = `Náskok IoU ${best?.iou?.toFixed(3) ?? '—'} − ${row.candidates?.[1]?.iou?.toFixed(3) ?? '—'} < 0.15.`;
  }
  const result = { osmId: rec.id, iprId, tile: tile.file, status: row.status, reason: matchReason,
    iou: best?.iou ?? null, offset: best?.offset ?? null, gap: best && row.candidates?.[1] ? best.iou - row.candidates[1].iou : null };
  if (row.status !== 'accepted') { rowResults.push(result); continue; }
  if (isHiddenBuilding(rec) || isChurchBuilding(rec)) {
    result.status = 'PONECHAT'; result.reason = 'Chráněný/skrytý nebo sakrální objekt; přednost má dosavadní model.';
    rowResults.push(result); continue;
  }
  const objects = acceptedObjects([row], item.candidates);
  if (!objects.length) {
    result.status = 'PONECHAT'; result.reason = row.reason ?? 'Neplatná nosná geometrie IPR.';
    rowResults.push(result); continue;
  }
  const object = objects[0];
  const { base, top } = levels(rec);
  const roof = fitIprRoof(rec, object.faces, base);
  if (!roof) {
    result.status = 'PONECHAT';
    result.reason = object.invalid?.length ? `Neplatná geometrie: ${object.invalid.map(x => `${x.type} ${x.record}: ${x.reason}`).join('; ')}`
      : rec.minH ? 'OSM obsahuje minH; standardní IPR plášť se nepoužije.'
        : 'fitIprRoof odmítl krytinu/napojení v obou LOD; zachována náhradní geometrie.';
    rowResults.push(result); continue;
  }
  result.eave = roof.eave;
  result.lowEave = roof.eave < base + IPR_LOW_EAVE;
  result.plainFacade = iprPlainFacade(roof.eave, base);
  result.eaveBelowMin = roof.eave < base + IPR_MIN_EAVE;
  const info = { rec, base, top, iprRoof: roof };
  const nearBase = buildTileGeometry([{ rec, base, top }], isHiddenBuilding);
  const nearTrial = buildTileGeometry([info], isHiddenBuilding);
  if (!nearTrial || !nearBase) {
    result.status = 'PONECHAT'; result.reason = 'LODO: nelze sestavit platnou blízkou fasádu/střechu.';
    rowResults.push(result); continue;
  }
  const lodTile = lodData.tiles.find(t => t.tx === tile.tx && t.tz === tile.tz);
  let farEntry;
  const block = lodTile?.buildings.find(b => b.id === rec.id);
  if (block) {
    const { base: lodBase } = levels(block);
    const y = Array.from({ length: block.p.length / 2 }, (_, i) => height(block.p[i * 2], block.p[i * 2 + 1]));
    farEntry = { b: { ...block, h: block.h + Math.max(...y) - Math.min(...y) }, base: lodBase, tx: tile.tx, tz: tile.tz };
  } else if (lodTile) {
    farEntry = iprLodAdditions(lodTile, byTileRecords.get(tile.file) ?? [], new Map([[rec.id, info]]), lodIds)
      .find(b => b.b.id === rec.id);
  }
  if (!farEntry || IPR_LOD_EXCLUDED.has(rec.id)) {
    result.status = 'PONECHAT'; result.reason = IPR_LOD_EXCLUDED.has(rec.id)
      ? `LOD1: výslovná výluka (${IPR_LOD_EXCLUDED.get(rec.id)}).`
      : 'LOD1: chybí bezpečný záznam nebo jej iprLodAdditions nepovolil.';
    rowResults.push(result); continue;
  }
  const farBase = buildLodGeometry([farEntry], height, true);
  const farTrial = buildLodGeometry([farEntry], height, true, new Map([[rec.id, info]]));
  if (!farTrial) {
    result.status = 'PONECHAT'; result.reason = 'LOD1: produkční buildLodGeometry nevrátil plášť IPR.';
    rowResults.push(result); continue;
  }
  result.trisNear = Math.max(0, triangles(nearTrial) - triangles(nearBase));
  result.trisFar = Math.max(0, triangles(farTrial) - triangles(farBase));
  result.trisCost = result.trisNear + result.trisFar;
  result.walkable = 'Původní pochozí plochy/kolize OSM zůstávají zdrojem; IPR mění pouze vykreslený plášť.';
  try {
    // Slot mimo vydanou tabulku: tímto měříme obecný kodér, ne připnuté řezy
    // starších dávek, které jsou v některých slotových ID vázané.
    const probe = { ...object, slot: 60000 + item.recordIndex };
    const encoded = encodeBuildingTiles([probe], { borders: new Map(), compactAbove: 16 * 1024 });
    const other = encoded.filter(f => f.file !== tile.file);
    if (other.length) {
      result.status = 'PONECHAT'; result.reason = `Přesah do ${other.map(f => f.file).join(', ')} vyžaduje výslovný border důkaz.`;
      result.borderFiles = other.map(f => f.file);
      rowResults.push(result); continue;
    }
    const file = encoded.find(f => f.file === tile.file);
    if (!file) throw new Error('Po kvantování nezbyl plášť ve vlastnické dlaždici.');
    result.bytes = file.bytes.length;
    result.gz = gzipSync(packIprFile(file.bytes), { level: 9 }).length;
    result.trisStored = file.triangles;
    if (result.gz > 16 * 1024) {
      result.status = 'PONECHAT'; result.reason = `IPRZ má ${result.gz} B gzip, limit 16 KiB.`;
      rowResults.push(result); continue;
    }
    result.status = 'PŘIPRAVENO';
    result.reason = result.plainFacade ? 'Jednoznačná shoda, obě LOD validní; holá fasáda pod IPR_MIN_EAVE.' : 'Jednoznačná shoda, obě LOD validní.';
    const pts = object.faces.filter(f => f.kind === 1).flatMap(f => f.points.map(p => [p[0], p[2]]));
    const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
    result.benefit = Math.max(1, Math.abs((Math.max(...xs) - Math.min(...xs)) * (Math.max(...zs) - Math.min(...zs)))) * (result.iou ?? 0);
    candidates.push({ ...result, object });
  } catch (e) {
    result.status = 'PONECHAT'; result.reason = `IPRZ/kvantování: ${e.message}`;
  }
  rowResults.push(result);
}

// Deterministické pořadí: skutečné pokrytí IPR ku konzervativní ceně (BIN + tris), pak OSM ID.
candidates.sort((a, b) => (b.benefit / Math.max(1, b.gz + b.trisCost)) - (a.benefit / Math.max(1, a.gz + a.trisCost)) || b.benefit - a.benefit || a.osmId - b.osmId);
const outputRows = rowResults.sort((a, b) => a.tile.localeCompare(b.tile, 'en') || Number(a.osmId) - Number(b.osmId) || a.recordIndex - b.recordIndex);
// Schválené sloty z aktuálních vstupů určují finální stav inventury.
// Ponechané kandidáty dostanou buď IPRA pin, nebo vyčerpaný kamerační rozpočet.
const { registry } = batchCatalog();
const parts = JSON.parse(readFileSync(new URL('../../src/data/iprCatalogParts.json', import.meta.url), 'utf8'));
const issued = new Map();
for (const tile of assigned) {
  if (parts[tile.file] !== 'p2-01') continue;
  for (const row of registry[tile.file] ?? []) {
    const found = [...matchesByRecord.values()].filter(item => item.tile.file === tile.file && item.rec.id === row.id);
    if (found.length !== 1 || found[0].row.status !== 'accepted' || found[0].row.candidates?.[0]?.id !== row.iprId) continue;
    issued.set(`${tile.file}#${row.id}`, row.slot);
  }
}
const ipraPinned = new Set(appendedLayers.map(({ tx, tz }) => tileFile(tx, tz)));
for (const r of outputRows) if (r.status === 'PŘIPRAVENO') {
  const slot = issued.get(`${r.tile}#${r.osmId}`);
  if (slot !== undefined) {
    r.status = 'VYDÁNO'; r.slot = slot;
    r.reason = `Jednoznačná shoda, obě LOD a IPRZ prošly; slot ${slot} v p2-01; původní kolize/pochozí data OSM beze změny.`;
    if (r.plainFacade) r.reason += ' Holá fasáda pod IPR_MIN_EAVE.';
  } else {
    r.status = 'PONECHAT';
    r.reason = ipraPinned.has(r.tile)
      ? `IPRA D187 pin pro ${r.tile}: nový převod mění zmrazený základ; t_2_0.bin bylo potvrzeno chybou build-ipr-3d.`
      : 'Mimo výběr p2-01: další objekt překračuje konzervativní součet LOD0+LOD1 1 800 tris při výběru podle přínosu/ceny; fallback.';
  }
}
for (const c of candidates) {
  const slot = issued.get(`${c.tile}#${c.osmId}`);
  c.selected = slot !== undefined;
  if (slot !== undefined) c.slot = slot;
}
const tsv = ['osm_id\tipr_id\tdlaždice\tvýsledek\tdůvod', ...outputRows.map(r =>
  [r.osmId, r.iprId, r.tile.replace(/^t_|\.bin$/g, '').replace('_', '/'), r.status, r.reason]
    .map(v => String(v ?? '').replace(/[\t\r\n]/g, ' ')).join('\t'))].join('\n') + '\n';
const report = {
  version: 1, district: { code: cityCode, geometrySha256: sha(readFileSync(boundaryPath)) },
  rule: 'tiles with >1 m² district intersection, buildings by center of envelope; N01/2 = tile x=1 z=3 (t_1_3.bin); 150 m match window',
  tiles: tiles.map(t => ({ tile: t.file, areaM2: +t.areaM2.toFixed(2), buildings: t.records.length,
    assigned: scopeTiles.has(`${t.tx},${t.tz}`) })),
  assigned: assigned.map(t => ({ tile: t.file, areaM2: +t.areaM2.toFixed(2), buildings: t.records.length })),
  sourceSheets: [...sourceSheets].sort(), windowCounts: Object.fromEntries(selectionCount),
  selection: { objects: issued.size, tiles: [...new Set([...issued.keys()].map(k => k.split('#')[0]))].sort(),
    cost: 'přínos/cena, součet změny LOD0 + LOD1 ≤ 1 800 tris' },
  candidates: candidates.map(({ object, ...c }) => c),
  results: outputRows,
};
writeFileSync(join(outDir, 'inventura.tsv'), tsv);
writeFileSync(join(outDir, 'p2-n01-inventory.json'), JSON.stringify(report, null, 2) + '\n');

// Volitelný přesný zkušební balíček pro výběr slotů. Znovu použije skutečný
// encodeBuildingTiles → IPRZ → gzip −9; žádný zkušební BIN se nezveřejní.
if (arg('plan')) {
  const plan = JSON.parse(readFileSync(resolve(arg('plan')), 'utf8'));
  if (!Array.isArray(plan)) throw new Error('--plan musí být pole {tile, osmId, slot}.');
  const byKey = new Map(candidates.map(c => [`${c.tile}#${c.osmId}`, c]));
  const selected = plan.map(row => {
    const c = byKey.get(`${row.tile}#${row.osmId}`);
    if (!c || !Number.isSafeInteger(row.slot) || row.slot < 1 || row.slot > 65535) {
      throw new Error(`Neplatný kandidát v plánu: ${JSON.stringify(row)}.`);
    }
    return { ...c.object, slot: row.slot };
  });
  if (new Set(selected.map(o => o.slot)).size !== selected.length || new Set(selected.map(o => o.id)).size !== selected.length) {
    throw new Error('Plán obsahuje duplicitní slot nebo IPR ID.');
  }
  const batch = batchCatalog();
  const ordered = selected.slice().sort((a, b) => {
    const fileA = plan.find(r => r.slot === a.slot).tile, fileB = plan.find(r => r.slot === b.slot).tile;
    return batch.paths.indexOf(`tools/ipr-3d/batches/${fileA.replace('.bin', '.json')}`) -
      batch.paths.indexOf(`tools/ipr-3d/batches/${fileB.replace('.bin', '.json')}`) || a.slot - b.slot;
  });
  const encoded = encodeBuildingTiles(ordered, { borders: new Map(), compactAbove: 16 * 1024 });
  const packed = encoded.map(f => ({ ...f, stored: packIprFile(f.bytes) }));
  const tileInfo = packed.map(f => ({ file: f.file, slots: f.slots, vertices: f.vertices, triangles: f.triangles,
    bytes: f.bytes.length, sha256: sha(f.bytes) }));
  const tileGzip = packed.map(f => ({ file: f.file, bytes: f.bytes.length, gzipBytes: gzipSync(f.stored, { level: 9 }).length,
    slots: f.slots.length, triangles: f.triangles }));
  const buildingLinks = ordered.map(o => ({ slot: o.slot, id: o.id }));
  const linkData = { version: 1, license: 'ODbL 1.0', attribution: '© přispěvatelé OpenStreetMap',
    sources: Object.fromEntries(packed.map(f => [`world/${f.file}`, sha(readFileSync(join(worldDir, f.file)))])),
    buildings: buildingLinks, bridges: [] };
  const tileManifest = { version: TILE_VERSION, attribution: ATTRIBUTION, license: LICENSE, horizontalEpsg: 5514, verticalEpsg: 5705,
    waterLevelAsl: terrain.waterLevelAsl, terrainSha256: sha(terrainBytes),
    converter: hashPipeline(root, 'tools/build-ipr-3d.mjs', ['package-lock.json', ...batch.paths]).pipelineHash,
    unitsPerMeter: QUANTIZATION,
    objects: ordered.map(({ slot, id, dates, second }) => ({ slot, id, dates, ...(second && { second }) })), tiles: tileInfo };
  const gzipOfJson = v => gzipSync(Buffer.from(JSON.stringify(v) + '\n'), { level: 9 }).length;
  const catalogGzip = gzipOfJson(tileManifest), linksGzip = gzipOfJson(linkData);
  const partGzip = tileGzip.reduce((s, r) => s + r.gzipBytes, catalogGzip + linksGzip);
  const measurement = { tiles: tileGzip, catalogGzip, linksGzip, partGzip, budget: 48 * 1024, objects: selected.length };
  writeFileSync(join(outDir, 'plan-measure.json'), JSON.stringify(measurement, null, 2) + '\n');
}
console.log(JSON.stringify({ assignedTiles: assigned.length, osmRecords: targetRecords.length,
  sourceSheets: [...sourceSheets].sort(), prepared: candidates.length,
  results: Object.groupBy ? Object.groupBy(outputRows, r => r.status) : outputRows.reduce((a, r) => ((a[r.status] ??= 0), a[r.status]++, a), {}),
  inventory: join(outDir, 'inventura.tsv') }, null, 2));
