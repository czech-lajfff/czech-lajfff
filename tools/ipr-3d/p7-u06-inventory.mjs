// Hromadná inventura U06 (dlaždice 0/−4, 2/−3, −2/−3; oddíl p7-06), pouze offline.
// Datový podklad IPR: CC BY 4.0. Obrysy OSM: © přispěvatelé OpenStreetMap, ODbL 1.0.
// Párování, validace zdrojové i kvantované střechy, LOD1 a výběr podle přínosu/ceny.
//
// node tools/ipr-3d/p7-u06-inventory.mjs --raw=… --p7-boundary=… --p8-boundary=… --out=… [--write-batch]
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { acceptedObjects, buildingFootprint } from './pilot.mjs';
import { matchBuildingWindow, readBuildingSheets } from './building-sheets.mjs';
import { encodeBuildingTiles, TILE_VERSION } from './tiles.mjs';
import { packIprFile } from './file-pack.mjs';
import { ATTRIBUTION, LICENSE, fileDigest, rawDirectory } from './sources.mjs';
import { multiArea } from './geometry.mjs';
import { krovakBounds } from './projection.mjs';
import { toLocal } from '../lib/proj.mjs';
import { benefitPerCost, envelopeCenter, pointInDistrict } from './p2-n05-rules.mjs';
import { LOD1_MARGIN, U06_FIRST_SLOT, U06_LIMITS, U06_TILES, selectAcrossTiles, sheetsFor, tileWindow } from './p7-u06-rules.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const arg = key => process.argv.find(value => value.startsWith(`--${key}=`))?.slice(key.length + 3);
const raw = rawDirectory(arg('raw'));
const boundaryPaths = new Map([
  [500186, resolve(arg('p7-boundary') ?? 'praha7.geojson')],
  [500208, resolve(arg('p8-boundary') ?? 'praha8.geojson')],
]);
const out = resolve(arg('out') ?? 'test-results/p7-u06');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value) + '\n';
const part = 'p7-06';
const TEMP_SLOT = 1;
// Obálky těchto čtyř listů podle definic building-sheets.mjs (EPSG:5514).
// Kontrola používá obálku půdorysu rozšířenou o 100 m; chybějící pokrytí není „žádná shoda“.
const SHEET_EXTENTS = new Map([
  ['56-0', [-742508, -1042035, -739991, -1039998]],
  ['57-0', [-745032, -1042011, -742473, -1039951]],
  ['56-1', [-742542, -1044023, -739987, -1041975]],
  ['57-1', [-745007, -1044012, -742473, -1041929]],
]);
const worldDir = join(root, 'public/data/world');
const terrainBytes = await readFile(join(root, 'public/data/terrain.bin'));
const terrain = decodeTerrain(terrainBytes);
const terrainSha = hash(terrainBytes);
const districtNames = new Map([[500186, 'Praha 7'], [500208, 'Praha 8']]);
const districtPolygons = new Map();

function footprintInSheetEnvelopes(points, sheets) {
  const xs = points.filter((_, i) => i % 2 === 0), zs = points.filter((_, i) => i % 2 === 1);
  const bounds = krovakBounds([Math.min(...xs) - 100, Math.min(...zs) - 100,
    Math.max(...xs) + 100, Math.max(...zs) + 100]);
  const extents = sheets.map(sheet => SHEET_EXTENTS.get(sheet));
  const xCuts = [...new Set([bounds[0], bounds[2], ...extents.flatMap(extent =>
    [Math.max(bounds[0], extent[0]), Math.min(bounds[2], extent[2])])])].sort((a, b) => a - b);
  const yCuts = [...new Set([bounds[1], bounds[3], ...extents.flatMap(extent =>
    [Math.max(bounds[1], extent[1]), Math.min(bounds[3], extent[3])])])].sort((a, b) => a - b);
  for (let xi = 0; xi < xCuts.length - 1; xi++) for (let yi = 0; yi < yCuts.length - 1; yi++) {
    const x = (xCuts[xi] + xCuts[xi + 1]) / 2, y = (yCuts[yi] + yCuts[yi + 1]) / 2;
    if (x < bounds[0] || x > bounds[2] || y < bounds[1] || y > bounds[3]) continue;
    if (!extents.some(([minX, minY, maxX, maxY]) => x >= minX && x <= maxX && y >= minY && y <= maxY)) return false;
  }
  return true;
}

for (const [code, path] of boundaryPaths) {
  const district = JSON.parse(await readFile(path, 'utf8'));
  const features = district.features?.filter(feature => Number(feature.properties?.kod_mc) === code) ?? [];
  if (features.length !== 1) throw new Error(`Geoportál musí vrátit právě jeden polygon kod_mc=${code}.`);
  const geometry = features[0].geometry;
  function localGeometry(value) {
    const projectRing = ring => ring.map(([lon, lat]) => toLocal(lat, lon));
    return value.type === 'Polygon' ? { ...value, coordinates: value.coordinates.map(projectRing) }
      : value.type === 'MultiPolygon' ? { ...value, coordinates: value.coordinates.map(poly => poly.map(projectRing)) }
        : (() => { throw new Error(`Neplatná geometrie hranice kod_mc=${code}.`); })();
  }
  districtPolygons.set(code, localGeometry(geometry));
}

const { createServer } = await import('vite');
const vite = await createServer({ root, configFile: false, envFile: false,
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const reportRows = [], eligible = [], perTile = [], sourceRows = new Map();
const crossTileClaims = new Map();
let chosen = [], blocked = new Map(), triangles = new Map();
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

  for (const [tileIndex, tile] of U06_TILES.entries()) {
    const tileName = tileFile(...tile), label = `${tile[0]}/${tile[1]}`;
    const batch = { tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) };
    const worldTile = decodeTile(await readFile(join(worldDir, tileName)));
    const scoped = worldTile.buildings.map(rec => ({ rec, center: envelopeCenter(rec.p), district: undefined }))
      .map(row => ({ ...row, district: [...districtPolygons].find(([, polygon]) => pointInDistrict(row.center, polygon))?.[0] }))
      .filter(row => row.district !== undefined).sort((a, b) => a.rec.id - b.rec.id);
    const idCount = new Map();
    for (const rec of worldTile.buildings) idCount.set(rec.id, (idCount.get(rec.id) ?? 0) + 1);
    const temp = i => TEMP_SLOT + tileIndex * 1000 + i;
    const tempSelection = scoped.map(({ rec }, i) => ({ slot: temp(i), id: rec.id }))
      .filter(row => idCount.get(row.id) === 1);
    const { sources, objects } = await readBuildingSheets(raw, batch, terrain.waterLevelAsl);
    for (const source of sources) sourceRows.set(source.sheet, source);
    const { rows: matches, outlineCount } = tempSelection.length
      ? matchBuildingWindow(worldDir, batch, objects, tempSelection) : { rows: [], outlineCount: 0 };
    perTile.push({ tile: label, osmInTile: worldTile.buildings.length, scoped: scoped.length,
      uniqueBuildings: new Set(scoped.map(row => row.rec.id)).size,
      byDistrict: Object.fromEntries([...districtNames].map(([code, name]) =>
        [name, scoped.filter(row => row.district === code).length])), competitors: outlineCount });
    const accepted = acceptedObjects(matches, objects);
    for (const object of accepted) crossTileClaims.set(object.id,
      [...(crossTileClaims.get(object.id) ?? []), object.slot]);
    const bySlot = new Map(accepted.map(object => [object.slot, object]));
    const matchBySlot = new Map(matches.map(row => [row.slot, row]));

    const owners = new Map();
    for (const object of accepted) owners.set(object.id, [...(owners.get(object.id) ?? []), object.slot]);
    for (const [iprId, slots] of owners) if (slots.length > 1) for (const slot of slots) {
      const row = matchBySlot.get(slot);
      row.status = 'ambiguous';
      row.reason = `Dvojí nárok na IPR ${iprId}; bez doloženého dílování.`;
      bySlot.delete(slot);
    }

    const lodTile = lod.tiles.find(value => value.tx === tile[0] && value.tz === tile[1]);
    for (const [i, { rec, district }] of scoped.entries()) {
      const slot = temp(i), match = matchBySlot.get(slot), object = bySlot.get(slot);
      const best = match?.candidates?.[0];
      const baseRow = { osmId: rec.id, district: districtNames.get(district), iprId: best?.id ?? '', tile: label,
        result: 'náhradní geometrie', iou: best?.iou ?? '', offsetM: best?.offset ?? '',
        margin: best && match.candidates[1] ? best.iou - match.candidates[1].iou : '',
        eaveM: '', facade: '', lod1: '', roofAreaM2: 0, binGzipBytes: 0,
        deltaLod0: 0, deltaLod1: 0, renderedDelta: 0, benefitPerCost: 0, slot };
      const skip = reason => { baseRow.reason = reason; reportRows.push(baseRow); };
      if (idCount.get(rec.id) > 1) {
        skip(`Díly budovy: ${idCount.get(rec.id)} obrysy se stejným OSM ID bez doloženého dílování.`); continue;
      }
      if (!footprintInSheetEnvelopes(rec.p, batch.sheets)) {
        skip('mimo definované listy IPR: půdorys včetně stometrového lemu není celý uvnitř obálek.'); continue;
      }
      if (match?.status !== 'accepted') { skip(match?.reason ?? 'V inventuře chybí výsledek párování.'); continue; }
      if (!object) { skip(match?.reason ?? 'Neplatná nosná geometrie nebo dvojí nárok.'); continue; }
      if (isHiddenBuilding(rec)) { skip('Dům nahrazuje vlastní model památky.'); continue; }

      const ground = Array.from({ length: rec.p.length / 2 }, (_, j) => sampleHeight(terrain, rec.p[2 * j], rec.p[2 * j + 1]));
      const base = Math.min(...ground), top = Math.max(...ground) + rec.h;
      let roof;
      try { roof = fitIprRoof(rec, object.faces, base); } catch (error) { skip(`fitIprRoof: ${error.message}`); continue; }
      if (!roof) {
        const roofFaces = object.faces.filter(face => face.kind === 1);
        const minRoofY = Math.min(...roofFaces.flatMap(face => face.points.map(point => point[1])));
        skip(minRoofY < base + IPR_LOW_EAVE ? `IPR_LOW_EAVE (${(minRoofY - base).toFixed(2)} m < ${IPR_LOW_EAVE} m).`
          : 'fitIprRoof odmítl nosnou geometrii.');
        continue;
      }

      const candidate = { ...object, slot };
      let decodedFaces, quantizedRoof;
      try {
        const encoded = encodeBuildingTiles([candidate], { borders: new Map(), compactAbove: 16 * 1024 });
        if (encoded.length !== 1 || encoded[0].file !== tileName) {
          skip(`Přesah střechy mimo dlaždici ${label}; chybí schválený důkaz hranice.`); continue;
        }
        baseRow.binGzipBytes = gzipSync(packIprFile(encoded[0].bytes), { level: 9 }).length;
        if (baseRow.binGzipBytes > U06_LIMITS.binGzip) {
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
        const added = lodTile && iprLodAdditions(lodTile, worldTile.buildings,
          new Map([[rec.id, placed]]), lodIds);
        if (!added?.some(building => building.b.id === rec.id)) {
          const why = rec.minH ? 'min_height' : rec.holes?.length ? 'otvory půdorysu'
            : isChurchBuilding(rec) ? 'kostelní geometrie' : !lodTile ? 'chybí dlaždice LOD1'
              : [...rec.p].some((value, j) => j % 2 === 0 ? Math.floor(value / TILE_SIZE) !== tile[0]
                : Math.floor(value / TILE_SIZE) !== tile[1]) ? 'obrys přesahuje dlaždici LOD1'
                : lodIds.has(rec.id) ? 'ID již patří jinému LOD1 obrysu' : 'pravidlo doplnění LOD1';
          skip(`LOD1: ${why}.`); continue;
        }
        lodMode = 'doplnění LOD1';
      }

      // Měřený přírůstek každého stavu zvlášť, po stejném převodu jako hra.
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
        reason: `Jednoznačná shoda; fitIprRoof zdroj i IPR3; holá fasáda od ${IPR_MIN_EAVE} m; ${lodMode}; ` +
          `${plain ? 'holá fasáda pod IPR_MIN_EAVE' : 'běžná fasáda'}; původní OSM kolize a průchody zachovány.` });
      eligible.push({ key: slot, tile, row: baseRow, object: candidate, osmId: rec.id,
        benefitPerCost: benefit, areaM2, binGzipBytes: baseRow.binGzipBytes,
        cameraTriangles: triangleDelta, lod0Triangles: nearDelta, lod1Triangles: farDelta });
      reportRows.push(baseRow);
    }
  }

  const disputedSlots = new Set();
  for (const [iprId, slots] of crossTileClaims) if (slots.length > 1) {
    for (const slot of slots) disputedSlots.add(slot);
    for (const row of reportRows) if (slots.includes(row.slot)) {
      row.reason = `Dvojí nárok na IPR ${iprId} v oddílu p7-06; bez doloženého dílování.`;
    }
  }
  if (disputedSlots.size) {
    for (let i = eligible.length - 1; i >= 0; i--) if (disputedSlots.has(eligible[i].key)) eligible.splice(i, 1);
  }

  function measure(trial) {
    const objects = trial.map(entry => ({ ...entry.object, slot: entry.slot }));
    const files = encodeBuildingTiles(objects, { borders: new Map(), compactAbove: 16 * 1024 });
    const expected = new Set(trial.map(entry => tileFile(...entry.tile)));
    if (files.length !== expected.size || files.some(file => !expected.has(file.file))) return { reason: 'přesah dlaždice' };
    const tiles = new Map();
    let partGzip = 0;
    for (const file of files) {
      const binGzip = gzipSync(packIprFile(file.bytes), { level: 9 }).length;
      const tileEntries = trial.filter(entry => tileFile(...entry.tile) === file.file);
      const label = `${tileEntries[0].tile[0]}/${tileEntries[0].tile[1]}`;
      tiles.set(label, { binGzip, fragments: 0, objects: tileEntries.length });
      partGzip += binGzip;
    }
    const manifest = { version: TILE_VERSION, attribution: ATTRIBUTION, license: LICENSE, horizontalEpsg: 5514,
      verticalEpsg: 5705, waterLevelAsl: terrain.waterLevelAsl, terrainSha256: terrainSha,
      converter: '0123456789abcdef'.repeat(4),
      objects: objects.map(object => ({ slot: object.slot, id: object.id, dates: object.dates })),
      tiles: files.map(file => ({ file: file.file, slots: file.slots, vertices: file.vertices,
        triangles: file.triangles, bytes: file.bytes.length, sha256: hash(file.bytes),
        ...(file.preciseXZUnitsPerMeter ? { preciseXZUnitsPerMeter: file.preciseXZUnitsPerMeter } : {}),
        ...(file.cornerXZUnitsPerMeter ? { cornerXZUnitsPerMeter: file.cornerXZUnitsPerMeter } : {}) })),
    };
    const links = { version: 1, license: 'ODbL 1.0', attribution: '© přispěvatelé OpenStreetMap', sources: {},
      buildings: trial.map(entry => ({ slot: entry.slot, id: entry.osmId })), bridges: [] };
    partGzip += gzipSync(Buffer.from(json(manifest)), { level: 9 }).length +
      gzipSync(Buffer.from(json(links)), { level: 9 }).length;
    return { tiles, partGzip };
  }

  ({ selected: chosen, blocked, triangles } = selectAcrossTiles(eligible, measure));
  for (const row of reportRows) {
    const selection = chosen.find(entry => entry.key === row.slot);
    if (selection) { row.result = 'vydat'; row.finalSlot = selection.slot; }
    else if (eligible.some(entry => entry.key === row.slot)) {
      row.reason = `Jednoznačná shoda, ale nevešla se podle přínosu/ceny: ${blocked.get(row.slot) ?? 'nižší pořadí při vyčerpání limitu'}.`;
    }
  }

  if (process.argv.includes('--write-batch')) {
    if (!chosen.length) throw new Error('Není žádná shoda k vydání; dávku nelze vytvořit.');
    for (const tile of U06_TILES) {
      const rows = chosen.filter(entry => entry.tile === tile);
      if (!rows.length) continue;
      const batchFile = join(root, `tools/ipr-3d/batches/t_${tile[0]}_${tile[1]}.json`);
      await writeFile(batchFile, JSON.stringify({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile),
        buildings: rows.map(({ slot, osmId, row }) => ({ slot, id: osmId, iprId: row.iprId })) }, null, 2) + '\n');
    }
  }
} finally {
  await vite.close();
}

const sources = [];
for (const source of [...sourceRows.values()]) {
  const digest = await fileDigest(join(raw, source.file));
  sources.push({ sheet: source.sheet, file: source.file, bytes: digest.bytes, sha256: digest.sha256, url: source.url });
}
reportRows.sort((a, b) => a.osmId - b.osmId || a.tile.localeCompare(b.tile));
await mkdir(out, { recursive: true });
const tsv = ['OSM ID\tMČ\tIPR ID\tdlaždice\tvýsledek\tIoU\todstup [m]\tnáskok IoU\tokap [m]\tfasáda\tLOD1\tBIN gzip [B]\tΔLOD0\tΔLOD1\tmax Δ\tpřínos/cena\tdůvod', ...reportRows
  .map(row => [row.osmId, row.district, row.iprId, row.tile, row.result, row.iou, row.offsetM, row.margin, row.eaveM,
    row.facade, row.lod1, row.binGzipBytes, row.deltaLod0, row.deltaLod1, row.renderedDelta,
    row.benefitPerCost, row.reason].map(value => String(value ?? '').replace(/[\t\r\n]/g, ' ')).join('\t'))]
  .join('\n') + '\n';
await writeFile(join(out, 'inventura.tsv'), tsv);
const countBy = (rows, key) => Object.fromEntries([...new Set(rows.map(row => row[key]))].sort()
  .map(value => [value, rows.filter(row => row[key] === value).length]));
const selected = chosen.map(({ slot, osmId, row, tile, areaM2, binGzipBytes, cameraTriangles,
  lod0Triangles, lod1Triangles, benefitPerCost: benefit }) => ({ slot,
  tile: `${tile[0]}/${tile[1]}`, id: osmId, iprId: row.iprId, areaM2, binGzipBytes,
  deltaLod0: lod0Triangles, deltaLod1: lod1Triangles, cameraTriangles, benefitPerCost: benefit }));
const boundaries = Object.fromEntries(await Promise.all([...boundaryPaths].map(async ([code, path]) =>
  [districtNames.get(code), { sha256: hash(await readFile(path)) }])));
const audit = { part, tiles: perTile, firstSlot: U06_FIRST_SLOT, slotLimit: U06_LIMITS.slots,
  lod1Margin: LOD1_MARGIN, boundaries, sourceSheets: sources,
  matchCounts: countBy(reportRows, 'reason'), triangleEstimate: Object.fromEntries(triangles), selected,
  candidateRows: reportRows };
await writeFile(join(out, 'audit.json'), JSON.stringify(audit, null, 2) + '\n');
console.log(JSON.stringify({ part, tiles: perTile, selected: chosen.length,
  slots: chosen.length ? [chosen[0].slot, chosen.at(-1).slot] : [],
  perTile: Object.fromEntries(U06_TILES.map(tile => {
    const label = `${tile[0]}/${tile[1]}`;
    return [label, chosen.filter(entry => entry.tile === tile).length];
  })), triangleEstimate: Object.fromEntries(triangles),
  counts: Object.fromEntries(U06_TILES.map(tile => {
    const label = `${tile[0]}/${tile[1]}`;
    return [label, countBy(reportRows.filter(row => row.tile === label)
      .map(row => ({ result: row.result === 'vydat' ? 'vydat' : 'náhradní geometrie' })), 'result')];
  })) }, null, 2));
