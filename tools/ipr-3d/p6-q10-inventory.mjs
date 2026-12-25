// Offline inventura Q10 (Praha 6, čtyři dlaždice, oddíl p6-10).
// Párování, kvantování IPR3, fasáda i LOD1 odpovídají inventurám T19/V16.
//
// node tools/ipr-3d/p6-q10-inventory.mjs --raw=/…/data-raw --boundary=praha6.geojson --out=… [--write-batch]
// Po celodlaždicovém měření lze z konce vybraného pořadí odebrat střechy:
// --drop-tail=-7/-6:1,-9/-2:2
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { acceptedObjects, buildingFootprint } from './pilot.mjs';
import { buildingSheetExtent, matchBuildingWindow, readBuildingSheets } from './building-sheets.mjs';
import { encodeBuildingTiles, TILE_VERSION } from './tiles.mjs';
import { packIprFile } from './file-pack.mjs';
import { ATTRIBUTION, LICENSE, fileDigest, rawDirectory } from './sources.mjs';
import { multiArea } from './geometry.mjs';
import { krovakBounds } from './projection.mjs';
import { toLocal } from '../lib/proj.mjs';
import { benefitPerCost, envelopeCenter, pointInDistrict } from './p2-n05-rules.mjs';
import {
  assignSlots, isBoxCoveredByExtents, LOD1_MARGIN, Q10_FIRST_SLOT, Q10_LIMITS,
  Q10_TILES, selectAcrossTiles, sheetsFor, tileWindow,
} from './p6-q10-rules.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const arg = key => process.argv.find(value => value.startsWith(`--${key}=`))?.slice(key.length + 3);
const raw = rawDirectory(arg('raw'));
const boundaryPath = resolve(arg('boundary') ?? 'praha6.geojson');
const out = resolve(arg('out') ?? 'test-results/p6-q10');
const part = 'p6-10';
const SHEET_MARGIN_M = 100;
const TEMP_SLOT = 1;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value) + '\n';
const tileKey = tile => `${tile[0]}/${tile[1]}`;

const streamConfig = JSON.parse(await readFile(join(root, 'tools/ipr-3d/p56-streams.json'), 'utf8'));
const districtConfig = streamConfig.districts.find(row => row.districtCode === 500178);
if (!districtConfig) throw new Error('V p56-streams.json chybí Praha 6 (500178).');
const boundaryBytes = await readFile(boundaryPath);
const boundarySha256 = hash(boundaryBytes);
if (boundarySha256 !== districtConfig.boundarySha256) {
  throw new Error(`SHA-256 hranice Prahy 6 nesouhlasí: ${boundarySha256} místo ${districtConfig.boundarySha256}.`);
}
const district = JSON.parse(boundaryBytes.toString('utf8'));
const features = district.features?.filter(feature => Number(feature.properties?.kod_mc) === 500178) ?? [];
if (features.length !== 1) throw new Error('Geoportál musí vrátit právě jeden polygon kod_mc=500178.');
function localGeometry(geometry) {
  const projectRing = ring => ring.map(([lon, lat]) => toLocal(lat, lon));
  return geometry.type === 'Polygon' ? { ...geometry, coordinates: geometry.coordinates.map(projectRing) }
    : geometry.type === 'MultiPolygon'
      ? { ...geometry, coordinates: geometry.coordinates.map(polygon => polygon.map(projectRing)) }
      : (() => { throw new Error('Neplatná geometrie hranice Prahy 6.'); })();
}
const polygon = localGeometry(features[0].geometry);

function footprintBounds(points) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    minX = Math.min(minX, points[i]); maxX = Math.max(maxX, points[i]);
    minZ = Math.min(minZ, points[i + 1]); maxZ = Math.max(maxZ, points[i + 1]);
  }
  if (![minX, minZ, maxX, maxZ].every(Number.isFinite) || minX >= maxX || minZ >= maxZ) {
    throw new Error('Neplatná obálka půdorysu OSM.');
  }
  return [minX, minZ, maxX, maxZ];
}

function parseDropTail(value) {
  const result = new Map();
  if (value === undefined) return result;
  if (!value) throw new Error('--drop-tail vyžaduje dvojice dlaždice:počet.');
  for (const item of value.split(',')) {
    const match = /^(-?\d+)\/(-?\d+):([1-9]\d*)$/.exec(item);
    if (!match) throw new Error(`Neplatný --drop-tail prvek ${item}.`);
    const tile = [Number(match[1]), Number(match[2])], count = Number(match[3]);
    if (!Q10_TILES.some(assigned => tileKey(assigned) === tileKey(tile)) || result.has(tileKey(tile))) {
      throw new Error(`Neplatná nebo duplicitní dlaždice --drop-tail ${tileKey(tile)}.`);
    }
    result.set(tileKey(tile), count);
  }
  return result;
}

const worldDir = join(root, 'public/data/world');
const terrainBytes = await readFile(join(root, 'public/data/terrain.bin'));
const terrain = decodeTerrain(terrainBytes);
const terrainSha = hash(terrainBytes);
const { createServer } = await import('vite');
const vite = await createServer({ root, configFile: false, envFile: false,
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const reportRows = [], eligible = [], perTile = [], sourceRows = new Map();
const crossTileClaims = new Map();
let chosen = [], blocked = new Map(), triangles = new Map(), trimmed = [];

try {
  const [{ fitIprRoof }, { sampleHeight }, { buildTileGeometry, buildLodGeometry },
    { IPR_LOW_EAVE, IPR_MIN_EAVE, iprPlainFacade }, { iprLodAdditions, lodBuildingIds },
    { isChurchBuilding, isHiddenBuilding }] = await Promise.all([
    vite.ssrLoadModule('/src/world/iprRoof.ts'), vite.ssrLoadModule('/src/world/heightfield.ts'),
    vite.ssrLoadModule('/src/world/buildingGeometry.ts'), vite.ssrLoadModule('/src/world/facade.ts'),
    vite.ssrLoadModule('/src/world/iprLodAdditions.ts'), vite.ssrLoadModule('/src/world/landmarkRules.ts'),
  ]);
  const lod = decodeLod(await readFile(join(worldDir, 'lod.bin')));
  const lodIds = lodBuildingIds(lod);

  for (const [tileIndex, tile] of Q10_TILES.entries()) {
    const tileName = tileFile(...tile), label = tileKey(tile);
    const batch = { tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) };
    const worldTile = decodeTile(await readFile(join(worldDir, tileName)));
    const scoped = worldTile.buildings.map(rec => ({ rec, center: envelopeCenter(rec.p) }))
      .filter(row => pointInDistrict(row.center, polygon)).sort((a, b) => a.rec.id - b.rec.id);
    const idCount = new Map();
    for (const rec of worldTile.buildings) idCount.set(rec.id, (idCount.get(rec.id) ?? 0) + 1);
    const temp = i => TEMP_SLOT + tileIndex * 1000 + i;
    const { sources, objects } = await readBuildingSheets(raw, batch, terrain.waterLevelAsl);
    for (const source of sources) sourceRows.set(source.sheet, source);
    const sheetExtents = sources.map(source => buildingSheetExtent(source.sheet));
    const insideSheetCoverage = new Map();
    for (const [i, { rec }] of scoped.entries()) {
      const [minX, minZ, maxX, maxZ] = footprintBounds(rec.p);
      const paddedBounds = krovakBounds([minX - SHEET_MARGIN_M, minZ - SHEET_MARGIN_M,
        maxX + SHEET_MARGIN_M, maxZ + SHEET_MARGIN_M]);
      insideSheetCoverage.set(temp(i), isBoxCoveredByExtents(paddedBounds, sheetExtents));
    }
    const tempSelection = scoped.map(({ rec }, i) => ({ slot: temp(i), id: rec.id }))
      .filter(row => idCount.get(row.id) === 1 && insideSheetCoverage.get(row.slot));
    const { rows: matches, outlineCount } = tempSelection.length
      ? matchBuildingWindow(worldDir, batch, objects, tempSelection) : { rows: [], outlineCount: 0 };
    perTile.push({ tile: label, osmInTile: worldTile.buildings.length, scoped: scoped.length,
      uniqueBuildings: new Set(scoped.map(row => row.rec.id)).size, competitors: outlineCount,
      outsideSheetCoverage: [...insideSheetCoverage.values()].filter(inside => !inside).length });
    const accepted = acceptedObjects(matches, objects);
    for (const object of accepted) crossTileClaims.set(object.id,
      [...(crossTileClaims.get(object.id) ?? []), object.slot]);
    const bySlot = new Map(accepted.map(object => [object.slot, object]));
    const matchBySlot = new Map(matches.map(row => [row.slot, row]));

    // Jeden ID_BUD nesmí nezávisle nárokovat více OSM obrysů.
    const owners = new Map();
    for (const object of accepted) owners.set(object.id, [...(owners.get(object.id) ?? []), object.slot]);
    for (const [iprId, slots] of owners) if (slots.length > 1) for (const slot of slots) {
      const row = matchBySlot.get(slot);
      row.status = 'ambiguous';
      row.reason = `Dvojí nárok na IPR ${iprId}; bez doloženého dílování.`;
      bySlot.delete(slot);
    }

    const lodTile = lod.tiles.find(candidate => candidate.tx === tile[0] && candidate.tz === tile[1]);
    for (const [i, { rec }] of scoped.entries()) {
      const slot = temp(i), match = matchBySlot.get(slot), object = bySlot.get(slot);
      const best = match?.candidates?.[0];
      const baseRow = { osmId: rec.id, iprId: best?.id ?? '', tile: label, iou: best?.iou ?? '',
        offsetM: best?.offset ?? '', margin: best && match.candidates[1] ? best.iou - match.candidates[1].iou : '',
        result: 'náhradní geometrie', reason: '', eaveM: '', facade: '', lod1: '',
        roofAreaM2: 0, binGzipBytes: 0, deltaLod0: 0, deltaLod1: 0, renderedDelta: 0, benefitPerCost: 0, slot };
      const skip = reason => { baseRow.reason = reason; reportRows.push(baseRow); };
      if (idCount.get(rec.id) > 1) {
        skip(`Díly budovy: ${idCount.get(rec.id)} obrysy se stejným OSM ID bez doloženého dílování.`); continue;
      }
      if (!insideSheetCoverage.get(slot)) { skip('mimo definované listy IPR'); continue; }
      if (match?.status !== 'accepted') { skip(match?.reason ?? 'V inventuře chybí výsledek párování.'); continue; }
      if (!object) { skip(match?.reason ?? 'Neplatná nosná geometrie nebo dvojí nárok.'); continue; }
      if (isHiddenBuilding(rec)) { skip('Dům nahrazuje vlastní model památky.'); continue; }

      const ground = Array.from({ length: rec.p.length / 2 }, (_, j) =>
        sampleHeight(terrain, rec.p[2 * j], rec.p[2 * j + 1]));
      const base = Math.min(...ground), top = Math.max(...ground) + rec.h;
      let roof;
      try { roof = fitIprRoof(rec, object.faces, base); }
      catch (error) { skip(`fitIprRoof: ${error.message}`); continue; }
      if (!roof) {
        const roofFaces = object.faces.filter(face => face.kind === 1);
        const minRoofY = Math.min(...roofFaces.flatMap(face => face.points.map(point => point[1])));
        skip(minRoofY < base + IPR_LOW_EAVE ? `IPR_LOW_EAVE (${(minRoofY - base).toFixed(2)} m < ${IPR_LOW_EAVE} m).`
          : 'fitIprRoof odmítl nosnou geometrii.');
        continue;
      }

      // IPR3 -> kvantování do dm/Float32 -> opakovaný fit nad skutečně dekódovaným IPR3.
      const candidate = { ...object, slot };
      let decodedFaces, quantizedRoof;
      try {
        const encoded = encodeBuildingTiles([candidate], { borders: new Map(), compactAbove: 16 * 1024 });
        if (encoded.length !== 1 || encoded[0].file !== tileName) {
          skip(`Přesah střechy mimo dlaždici ${label}; chybí schválený důkaz hranice.`); continue;
        }
        baseRow.binGzipBytes = gzipSync(packIprFile(encoded[0].bytes), { level: 9 }).length;
        if (baseRow.binGzipBytes > Q10_LIMITS.binGzip) {
          skip(`Samostatný IPRZ BIN překračuje 16 KiB (${baseRow.binGzipBytes} B gzip).`); continue;
        }
        decodedFaces = decodeIprTile(Uint8Array.from(encoded[0].bytes).buffer, ...tile).get(slot);
        quantizedRoof = fitIprRoof(rec, decodedFaces, base);
      } catch (error) { skip(`Kvantování/obal IPRZ: ${error.message}`); continue; }
      if (!quantizedRoof) { skip('fitIprRoof selhal po kvantování IPR3.'); continue; }
      const plain = iprPlainFacade(quantizedRoof.eave, base);
      const placed = { rec, base, top, iprRoof: quantizedRoof };
      const inLod = lodTile?.buildings.some(building => building.id === rec.id) ?? false;
      let lodMode = inLod ? 'výměna LOD1' : '';
      if (!inLod) {
        const added = lodTile && iprLodAdditions(lodTile, worldTile.buildings, new Map([[rec.id, placed]]), lodIds);
        if (!added?.some(building => building.b.id === rec.id)) {
          const why = rec.minH ? 'min_height' : rec.holes?.length ? 'otvory půdorysu'
            : isChurchBuilding(rec) ? 'kostelní geometrie' : !lodTile ? 'chybí dlaždice LOD1'
              : [...rec.p].some((value, j) => j % 2 === 0
                ? Math.floor(value / TILE_SIZE) !== tile[0] : Math.floor(value / TILE_SIZE) !== tile[1])
                ? 'obrys přesahuje dlaždici LOD1' : lodIds.has(rec.id)
                  ? 'ID již patří jinému LOD1 obrysu' : 'pravidlo doplnění LOD1';
          skip(`LOD1: ${why}.`); continue;
        }
        lodMode = 'doplnění LOD1';
      }

      // Odhad změny po budovách: plný LOD0 a LOD1 se vyhodnocují odděleně.
      const nearBase = buildTileGeometry([{ rec, base, top }], isHiddenBuilding);
      const nearIpr = buildTileGeometry([placed], isHiddenBuilding);
      const nearDelta = ((nearIpr?.index?.length ?? 0) - (nearBase?.index?.length ?? 0)) / 3;
      const lodRow = lodTile?.buildings.find(building => building.id === rec.id) ?? rec;
      const farBase = buildLodGeometry([{ b: lodRow, base, tx: tile[0], tz: tile[1] }], undefined, true);
      const farIpr = buildLodGeometry([{ b: lodRow, base, tx: tile[0], tz: tile[1] }], undefined, true,
        new Map([[rec.id, placed]]));
      const farDelta = ((farIpr?.index?.length ?? 0) - (farBase?.index?.length ?? 0)) / 3;
      const triangleDelta = Math.max(0, nearDelta, farDelta);
      const areaM2 = multiArea(buildingFootprint(rec));
      const benefit = benefitPerCost({ areaM2, gzipBytes: baseRow.binGzipBytes, cameraTriangles: triangleDelta });
      Object.assign(baseRow, { eaveM: quantizedRoof.eave - base,
        facade: plain ? 'holá pod IPR_MIN_EAVE' : 'běžná', lod1: lodMode,
        roofAreaM2: areaM2, deltaLod0: nearDelta, deltaLod1: farDelta,
        renderedDelta: triangleDelta, benefitPerCost: benefit,
        reason: `Jednoznačná shoda; fitIprRoof zdroj i IPR3; mez holé fasády IPR_MIN_EAVE ${IPR_MIN_EAVE} m; ` +
          `${lodMode}; ${plain ? 'holá fasáda pod IPR_MIN_EAVE' : 'běžná fasáda'}; ` +
          'původní OSM kolize a průchody zachovány.' });
      eligible.push({ key: slot, tile, row: baseRow, object: candidate, osmId: rec.id, benefitPerCost: benefit,
        areaM2, binGzipBytes: baseRow.binGzipBytes, cameraTriangles: triangleDelta,
        lod0Triangles: nearDelta, lod1Triangles: farDelta });
      reportRows.push(baseRow);
    }
  }

  // Jeden ID_BUD nesmí být nárokován dvěma OSM obrysy napříč čtyřmi dlaždicemi oddílu.
  const disputedSlots = new Set();
  for (const [iprId, slots] of crossTileClaims) if (slots.length > 1) {
    for (const slot of slots) disputedSlots.add(slot);
    for (const row of reportRows) if (slots.includes(row.slot)) {
      row.reason = `Dvojí nárok na IPR ${iprId} v oddílu p6-10; bez doloženého dílování.`;
    }
  }
  if (disputedSlots.size) {
    for (let i = eligible.length - 1; i >= 0; i--) if (disputedSlots.has(eligible[i].key)) eligible.splice(i, 1);
  }

  // Přesná velikost zakódovaných BINů a gzip oddílu (BIN + manifest + OSM vazby).
  function measure(trial) {
    const objects = trial.map(entry => ({ ...entry.object, slot: entry.slot }));
    const files = encodeBuildingTiles(objects, { borders: new Map(), compactAbove: 16 * 1024 });
    const expected = new Set(trial.map(entry => tileFile(...entry.tile)));
    const fileForSlot = new Map(trial.map(entry => [entry.slot, tileFile(...entry.tile)]));
    if (files.length !== expected.size || files.some(file => !expected.has(file.file) ||
        file.slots.some(slot => fileForSlot.get(slot) !== file.file))) return { reason: 'přesah dlaždice' };
    const tiles = new Map();
    let partGzip = 0;
    for (const file of files) {
      const binGzip = gzipSync(packIprFile(file.bytes), { level: 9 }).length;
      tiles.set(file.file, { binGzip, fragments: 0 }); // Přesahy jsou bez důkazu hranice odmítnuté.
      partGzip += binGzip;
    }
    const manifest = { version: TILE_VERSION, attribution: ATTRIBUTION, license: LICENSE, horizontalEpsg: 5514,
      verticalEpsg: 5705, waterLevelAsl: terrain.waterLevelAsl, terrainSha256: terrainSha,
      inputs: [...sourceRows.values()].map(source => ({ sheet: source.sheet, file: source.file,
        bytes: source.bytes, sha256: source.sha256 })).sort((a, b) => a.sheet.localeCompare(b.sheet)),
      converter: '0123456789abcdef'.repeat(4),
      objects: objects.map(object => ({ slot: object.slot, id: object.id, dates: object.dates })),
      tiles: files.map(file => ({ file: file.file, slots: file.slots, vertices: file.vertices, triangles: file.triangles,
        bytes: file.bytes.length, sha256: hash(file.bytes),
        ...(file.preciseXZUnitsPerMeter ? { preciseXZUnitsPerMeter: file.preciseXZUnitsPerMeter } : {}),
        ...(file.cornerXZUnitsPerMeter ? { cornerXZUnitsPerMeter: file.cornerXZUnitsPerMeter } : {}) })),
    };
    const links = { version: 1, license: 'ODbL 1.0', attribution: '© přispěvatelé OpenStreetMap', sources: {},
      buildings: trial.map(entry => ({ slot: entry.slot, id: entry.osmId })), bridges: [] };
    partGzip += gzipSync(Buffer.from(json(manifest)), { level: 9 }).length +
      gzipSync(Buffer.from(json(links)), { level: 9 }).length;
    return { tiles, partGzip };
  }

  ({ selected: chosen, blocked } = selectAcrossTiles(eligible, measure));
  const dropTail = parseDropTail(arg('drop-tail'));
  if (dropTail.size) {
    const removed = [];
    for (const tile of Q10_TILES) {
      const key = tileKey(tile), count = dropTail.get(key) ?? 0;
      const rows = chosen.filter(entry => tileKey(entry.tile) === key);
      if (count > rows.length) throw new Error(`--drop-tail ${key}:${count} převyšuje ${rows.length} vybraných střech.`);
      if (count) removed.push(...rows.slice(-count));
    }
    const removedKeys = new Set(removed.map(entry => entry.key));
    trimmed = removed.map(entry => ({ tile: tileKey(entry.tile), osmId: entry.osmId, key: entry.key }));
    chosen = assignSlots(chosen.filter(entry => !removedKeys.has(entry.key)));
    for (const entry of removed) blocked.set(entry.key, `Po měření celé dlaždice odebrán konec pořadí (${tileKey(entry.tile)}).`);
    const measured = measure(chosen);
    if (measured.reason) throw new Error(`Po ořezu nelze dávku zakódovat: ${measured.reason}.`);
  }

  const levels = new Map();
  for (const entry of chosen) {
    const tile = tileKey(entry.tile), sum = levels.get(tile) ?? { lod0: 0, lod1: 0 };
    levels.set(tile, { lod0: sum.lod0 + entry.lod0Triangles, lod1: sum.lod1 + entry.lod1Triangles });
  }
  triangles = new Map([...levels].map(([tile, sum]) => [tile, { ...sum, max: Math.max(sum.lod0, sum.lod1) }]));

  const selectedByKey = new Map(chosen.map(entry => [entry.key, entry]));
  const trimmedByKey = new Map(trimmed.map(entry => [entry.key, entry]));
  for (const row of reportRows) {
    const selection = selectedByKey.get(row.slot), removed = trimmedByKey.get(row.slot);
    if (selection) { row.result = 'vydat'; row.finalSlot = selection.slot; }
    else if (removed) {
      row.reason = `Po měření celé dlaždice odebrán konec pořadí; náhradní geometrie (${removed.tile}).`;
    } else if (eligible.some(entry => entry.key === row.slot)) {
      row.reason = `Jednoznačná shoda, ale nevešla se podle přínosu/ceny: ` +
        `${blocked.get(row.slot) ?? 'nižší pořadí při vyčerpání limitu'}.`;
    }
  }

  if (process.argv.includes('--write-batch')) {
    if (!chosen.length) throw new Error('Není žádná shoda k vydání; dávky nelze vytvořit.');
    for (const tile of Q10_TILES) {
      const rows = chosen.filter(entry => tileKey(entry.tile) === tileKey(tile));
      const batchFile = join(root, `tools/ipr-3d/batches/t_${tile[0]}_${tile[1]}.json`);
      if (!rows.length) { await rm(batchFile, { force: true }); continue; }
      await writeFile(batchFile, JSON.stringify({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile),
        buildings: rows.map(({ slot, osmId, row }) => ({ slot, id: osmId, iprId: row.iprId })) }, null, 2) + '\n');
    }
  }
} finally {
  await vite.close();
}

const sources = [];
for (const source of [...sourceRows.values()].sort((a, b) => a.sheet.localeCompare(b.sheet))) {
  const digest = await fileDigest(join(raw, source.file));
  sources.push({ sheet: source.sheet, file: source.file, bytes: digest.bytes, sha256: digest.sha256, url: source.url });
}
reportRows.sort((a, b) => Q10_TILES.findIndex(tile => tileKey(tile) === a.tile) -
  Q10_TILES.findIndex(tile => tileKey(tile) === b.tile) || a.osmId - b.osmId);
await mkdir(out, { recursive: true });
const tsv = ['OSM ID\tIPR ID\tdlaždice\tvýsledek\tIoU\todstup [m]\tnáskok IoU\tokap [m]\tfasáda\tLOD1\tBIN gzip [B]\tΔLOD0 odhad\tΔLOD1 odhad\tmax Δ odhad\tpřínos/cena\tdůvod', ...reportRows
  .map(row => [row.osmId, row.iprId, row.tile, row.result, row.iou, row.offsetM, row.margin, row.eaveM,
    row.facade, row.lod1, row.binGzipBytes, row.deltaLod0, row.deltaLod1, row.renderedDelta,
    row.benefitPerCost, row.reason].map(value => String(value ?? '').replace(/[\t\r\n]/g, ' ')).join('\t'))]
  .join('\n') + '\n';
await writeFile(join(out, 'inventura.tsv'), tsv);
const countBy = (rows, key) => Object.fromEntries([...new Set(rows.map(row => row[key]))].sort()
  .map(value => [value, rows.filter(row => row[key] === value).length]));
const selected = chosen.map(({ slot, osmId, row, tile, areaM2, binGzipBytes, cameraTriangles,
  lod0Triangles, lod1Triangles, benefitPerCost: benefit }) => ({ slot, tile: tileKey(tile), id: osmId,
  iprId: row.iprId, areaM2, binGzipBytes, deltaLod0: lod0Triangles, deltaLod1: lod1Triangles,
  cameraTriangles, benefitPerCost: benefit }));
const tileCounts = Object.fromEntries(Q10_TILES.map(tile => {
  const label = tileKey(tile), rows = reportRows.filter(row => row.tile === label);
  return [label, { records: rows.length, uniqueBuildings: new Set(rows.map(row => row.osmId)).size,
    selected: chosen.filter(entry => tileKey(entry.tile) === label).length,
    outcomes: countBy(rows, 'result'), estimated: triangles.get(label) ?? { lod0: 0, lod1: 0, max: 0 } }];
}));
const audit = { part, boundary: { districtCode: 500178, sha256: boundarySha256 },
  tiles: perTile, tileCounts, firstSlot: Q10_FIRST_SLOT, slotBlock: [32304, 32559],
  limits: { ...Q10_LIMITS, lod1Margin: LOD1_MARGIN }, sheetCoverageMarginM: SHEET_MARGIN_M,
  sourceSheets: sources, matchCounts: countBy(reportRows, 'reason'), triangleEstimate: Object.fromEntries(triangles),
  selected, trimmedAfterMeasurement: trimmed, candidateRows: reportRows };
await writeFile(join(out, 'audit.json'), JSON.stringify(audit, null, 2) + '\n');
console.log(JSON.stringify({ part, boundarySha256, tiles: perTile, selected: chosen.length,
  slots: chosen.length ? [chosen[0].slot, chosen.at(-1).slot] : [],
  perTile: Object.fromEntries(Q10_TILES.map(tile => [tileKey(tile), chosen.filter(entry =>
    tileKey(entry.tile) === tileKey(tile)).length])), triangleEstimate: Object.fromEntries(triangles),
  trimmedAfterMeasurement: trimmed, reasons: countBy(reportRows, 'result') }, null, 2));
