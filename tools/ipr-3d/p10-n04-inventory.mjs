// Hromadná inventura N04 (Praha 10; dlaždice 6/6, 8/3, 7/5 a 8/4; oddíl p10-04), pouze offline.
// IPR © IPR Praha, CC BY 4.0; obrysy OSM © přispěvatelé OpenStreetMap, ODbL 1.0.
// IoU, odstup, náskok, jednoznačnost ID_BUD, fit zdroje i IPR3, fasáda, LOD1 a společný
// výběr podle přínosu/ceny. Rozpočet používá max(ΔLOD0, ΔLOD1), ne jejich součet.
//
// node tools/ipr-3d/p10-n04-inventory.mjs --raw=… --praha10=praha10.geojson --out=… [--write-batch]
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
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
import { toLocal } from '../lib/proj.mjs';
import { krovakBounds } from './projection.mjs';
import { benefitPerCost, envelopeCenter, pointInDistrict } from './p2-n05-rules.mjs';
import {
  N04_FIRST_SLOT, N04_LIMITS, N04_TILES, selectAcrossTiles, sheetBoundsCover,
  sheetsFor, tileWindow,
} from './p10-n04-rules.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const arg = key => process.argv.find(value => value.startsWith(`--${key}=`))?.slice(key.length + 3);
const raw = rawDirectory(arg('raw'));
const boundaryPath = resolve(arg('praha10') ?? 'praha10.geojson');
const out = resolve(arg('out') ?? 'test-results/p10-n04');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value) + '\n';
const part = 'p10-04';
// Dočasné klíče inventury nejsou sloty vydání; každá dlaždice má vlastní tisícovku.
const TEMP_SLOT = 1;
const worldDir = join(root, 'public/data/world');
const terrainBytes = await readFile(join(root, 'public/data/terrain.bin'));
const terrain = decodeTerrain(terrainBytes);
const terrainSha = hash(terrainBytes);
const boundaryBytes = await readFile(boundaryPath);
const boundary = JSON.parse(boundaryBytes);
const features = boundary.features?.filter(feature => Number(feature.properties?.kod_mc) === 500224) ?? [];
if (features.length !== 1) throw new Error('Geoportál musí vrátit právě jeden polygon kod_mc=500224.');

function localGeometry(geometry) {
  const projectRing = ring => ring.map(([lon, lat]) => toLocal(lat, lon));
  if (geometry.type === 'Polygon') return { ...geometry, coordinates: geometry.coordinates.map(projectRing) };
  if (geometry.type === 'MultiPolygon') {
    return { ...geometry, coordinates: geometry.coordinates.map(polygon => polygon.map(projectRing)) };
  }
  throw new Error('Neplatná geometrie hranice Prahy 10.');
}
const polygon = localGeometry(features[0].geometry);

// Obálka půdorysu rozšířená o 100 m v EPSG:5514 musí ležet celá ve sjednocení
// obálek připnutých listů. krovakBounds přidává 1 m kvůli převodu projekcí.
function bufferedBuildingExtent(points) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let index = 0; index < points.length; index += 2) {
    minX = Math.min(minX, points[index]); maxX = Math.max(maxX, points[index]);
    minZ = Math.min(minZ, points[index + 1]); maxZ = Math.max(maxZ, points[index + 1]);
  }
  return krovakBounds([minX - 100, minZ - 100, maxX + 100, maxZ + 100]);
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

  for (const [tileIndex, tile] of N04_TILES.entries()) {
    const tileName = tileFile(...tile), label = `${tile[0]}/${tile[1]}`;
    const batch = { tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) };
    const worldTile = decodeTile(await readFile(join(worldDir, tileName)));
    const scoped = worldTile.buildings.map(rec => ({ rec, center: envelopeCenter(rec.p) }))
      .filter(row => pointInDistrict(row.center, polygon)).sort((a, b) => a.rec.id - b.rec.id);
    const sheetExtents = batch.sheets.map(buildingSheetExtent);
    const outsideSheets = new Set(scoped.filter(({ rec }) =>
      !sheetBoundsCover(bufferedBuildingExtent(rec.p), sheetExtents)).map(({ rec }) => rec));

    // Nedoložené díly téhož OSM ID ani neúplně pokryté půdorysy nepouštíme do párování.
    const idCount = new Map();
    for (const rec of worldTile.buildings) idCount.set(rec.id, (idCount.get(rec.id) ?? 0) + 1);
    const temp = index => TEMP_SLOT + tileIndex * 1000 + index;
    const tempSelection = scoped.flatMap(({ rec }, index) =>
      idCount.get(rec.id) === 1 && !outsideSheets.has(rec) ? [{ slot: temp(index), id: rec.id }] : []);

    const { sources, objects } = await readBuildingSheets(raw, batch, terrain.waterLevelAsl);
    for (const source of sources) sourceRows.set(source.sheet, source);
    const { rows: matches, outlineCount } = tempSelection.length
      ? matchBuildingWindow(worldDir, batch, objects, tempSelection) : { rows: [], outlineCount: 0 };
    perTile.push({ tile: label, recordsInTile: worldTile.buildings.length,
      osmInDistrict: scoped.length, uniqueBuildings: new Set(scoped.map(row => row.rec.id)).size,
      outsideDefinedSheets: outsideSheets.size, competitors: outlineCount });
    const accepted = acceptedObjects(matches, objects);
    for (const object of accepted) crossTileClaims.set(object.id,
      [...(crossTileClaims.get(object.id) ?? []), object.slot]);
    const bySlot = new Map(accepted.map(object => [object.slot, object]));
    const matchBySlot = new Map(matches.map(row => [row.slot, row]));

    // Jeden ID_BUD nesmí získat dva nezávislé nároky v rámci jedné dlaždice.
    const owners = new Map();
    for (const object of accepted) owners.set(object.id, [...(owners.get(object.id) ?? []), object.slot]);
    for (const [iprId, slots] of owners) if (slots.length > 1) for (const slot of slots) {
      const row = matchBySlot.get(slot);
      row.status = 'ambiguous';
      row.reason = `Dvojí nárok na IPR ${iprId}; bez doloženého dílování.`;
      bySlot.delete(slot);
    }

    const lodTile = lod.tiles.find(row => row.tx === tile[0] && row.tz === tile[1]);
    for (const [index, { rec }] of scoped.entries()) {
      const slot = temp(index), match = matchBySlot.get(slot), object = bySlot.get(slot);
      const best = match?.candidates?.[0];
      const row = { osmId: rec.id, iprId: best?.id ?? '', tile: label, iou: best?.iou ?? '',
        offsetM: best?.offset ?? '', margin: best && match.candidates[1] ? best.iou - match.candidates[1].iou : '',
        result: 'náhradní geometrie', reason: '', eaveM: '', facade: '', lod1: '',
        roofAreaM2: 0, binGzipBytes: 0, deltaLod0: 0, deltaLod1: 0, renderedDelta: 0, benefitPerCost: 0, slot };
      const skip = reason => { row.reason = reason; reportRows.push(row); };
      if (outsideSheets.has(rec)) { skip('mimo definované listy IPR'); continue; }
      if (idCount.get(rec.id) > 1) {
        skip(`Díly budovy: ${idCount.get(rec.id)} obrysy se stejným OSM ID bez doloženého dílování.`); continue;
      }
      if (match?.status !== 'accepted') { skip(match?.reason ?? 'V inventuře chybí výsledek párování.'); continue; }
      if (!object) { skip(match?.reason ?? 'Neplatná nosná geometrie nebo dvojí nárok.'); continue; }
      if (isHiddenBuilding(rec)) { skip('Dům nahrazuje vlastní model památky.'); continue; }

      const ground = Array.from({ length: rec.p.length / 2 }, (_, vertex) =>
        sampleHeight(terrain, rec.p[2 * vertex], rec.p[2 * vertex + 1]));
      const base = Math.min(...ground), top = Math.max(...ground) + rec.h;
      let roof;
      try { roof = fitIprRoof(rec, object.faces, base); }
      catch (error) { skip(`fitIprRoof: ${error.message}`); continue; }
      if (!roof) {
        const eaves = object.faces.filter(face => face.kind === 1).flatMap(face => face.points.map(point => point[1]));
        const minRoofY = eaves.length ? Math.min(...eaves) : Infinity;
        skip(minRoofY < base + IPR_LOW_EAVE ?
          `IPR_LOW_EAVE (${(minRoofY - base).toFixed(2)} m < ${IPR_LOW_EAVE} m).` :
          'fitIprRoof odmítl nosnou geometrii.');
        continue;
      }

      // IPR3 → kvantování do dm/Float32 → nový fit jako po dekódování ve workeru.
      const candidate = { ...object, slot };
      let decodedFaces, quantizedRoof;
      try {
        const encoded = encodeBuildingTiles([candidate], { borders: new Map(), compactAbove: 16 * 1024 });
        if (encoded.length !== 1 || encoded[0].file !== tileName) {
          skip(`Přesah střechy mimo dlaždici ${label}; chybí schválený důkaz hranice.`); continue;
        }
        row.binGzipBytes = gzipSync(packIprFile(encoded[0].bytes), { level: 9 }).length;
        if (row.binGzipBytes > N04_LIMITS.binGzip) {
          skip(`Samostatný IPRZ BIN překračuje 16 KiB (${row.binGzipBytes} B gzip).`); continue;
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
          const reason = rec.minH ? 'min_height' : rec.holes?.length ? 'otvory půdorysu'
            : isChurchBuilding(rec) ? 'kostelní geometrie' : !lodTile ? 'chybí dlaždice LOD1'
              : [...rec.p].some((value, coordinate) => coordinate % 2 === 0
                ? Math.floor(value / TILE_SIZE) !== tile[0] : Math.floor(value / TILE_SIZE) !== tile[1])
                ? 'obrys přesahuje dlaždici LOD1' : lodIds.has(rec.id) ? 'ID již patří jinému LOD1 obrysu'
                  : 'pravidlo doplnění LOD1';
          skip(`LOD1: ${reason}.`); continue;
        }
        lodMode = 'doplnění LOD1';
      }

      // Odhad přírůstku na každé úrovni současného přechodu LOD0/LOD1.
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
      const benefit = benefitPerCost({ areaM2, gzipBytes: row.binGzipBytes, cameraTriangles: triangleDelta });
      Object.assign(row, { eaveM: quantizedRoof.eave - base,
        facade: plain ? 'holá pod IPR_MIN_EAVE' : 'běžná', lod1: lodMode,
        roofAreaM2: areaM2, deltaLod0: nearDelta, deltaLod1: farDelta,
        renderedDelta: triangleDelta, benefitPerCost: benefit,
        reason: `Jednoznačná shoda; fitIprRoof zdroj i IPR3; mez holé fasády IPR_MIN_EAVE ${IPR_MIN_EAVE} m; ` +
          `${lodMode}; ${plain ? 'holá fasáda pod IPR_MIN_EAVE' : 'běžná fasáda'}; původní OSM kolize a průchody zachovány.` });
      eligible.push({ key: slot, tile, row, object: candidate, osmId: rec.id, benefitPerCost: benefit, areaM2,
        binGzipBytes: row.binGzipBytes, cameraTriangles: triangleDelta,
        lod0Triangles: nearDelta, lod1Triangles: farDelta });
      reportRows.push(row);
    }
  }

  // Jeden ID_BUD nesmí být nezávisle nárokován dvěma budovami v celém oddílu.
  const disputedSlots = new Set();
  for (const [iprId, slots] of crossTileClaims) if (slots.length > 1) {
    for (const slot of slots) disputedSlots.add(slot);
    for (const row of reportRows) if (slots.includes(row.slot)) {
      row.reason = `Dvojí nárok na IPR ${iprId} v oddílu p10-04; bez doloženého dílování.`;
    }
  }
  if (disputedSlots.size) {
    for (let index = eligible.length - 1; index >= 0; index--) {
      if (disputedSlots.has(eligible[index].key)) eligible.splice(index, 1);
    }
  }

  // Přesná velikost výsledných IPRZ BINů a oddílu pro každý zkušební výběr.
  function measure(trial) {
    const objects = trial.map(entry => ({ ...entry.object, slot: entry.slot }));
    const files = encodeBuildingTiles(objects, { borders: new Map(), compactAbove: 16 * 1024 });
    const expected = new Set(trial.map(entry => tileFile(...entry.tile)));
    if (files.length !== expected.size || files.some(file => !expected.has(file.file))) {
      return { reason: 'přesah střechy mimo vlastní dlaždici; chybí schválený důkaz hranice.' };
    }
    const tiles = new Map();
    let partGzip = 0;
    for (const file of files) {
      const binGzip = gzipSync(packIprFile(file.bytes), { level: 9 }).length;
      tiles.set(file.file, { binGzip, fragments: 0 });
      partGzip += binGzip;
    }
    const manifest = {
      version: TILE_VERSION, attribution: ATTRIBUTION, license: LICENSE, horizontalEpsg: 5514,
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
    const selection = chosen.find(candidate => candidate.key === row.slot);
    if (selection) { row.result = 'vydat'; row.finalSlot = selection.slot; }
    else if (eligible.some(candidate => candidate.key === row.slot)) {
      row.reason = `Jednoznačná shoda, ale nevešla se podle přínosu/ceny: ` +
        `${blocked.get(row.slot) ?? 'nižší pořadí při vyčerpání limitu'}.`;
    }
  }

  if (process.argv.includes('--write-batch')) {
    if (!chosen.length) throw new Error('Není žádná shoda k vydání; dávku nelze vytvořit.');
    for (const tile of N04_TILES) {
      const rows = chosen.filter(candidate => candidate.tile[0] === tile[0] && candidate.tile[1] === tile[1]);
      if (!rows.length) continue;
      const path = join(root, `tools/ipr-3d/batches/t_${tile[0]}_${tile[1]}.json`);
      await writeFile(path, JSON.stringify({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile),
        buildings: rows.map(({ slot, osmId, row }) => ({ slot, id: osmId, iprId: row.iprId })) }, null, 2) + '\n');
    }
  }
} finally {
  await vite.close();
}

const sources = [];
for (const source of sourceRows.values()) {
  const digest = await fileDigest(join(raw, source.file));
  sources.push({ sheet: source.sheet, file: source.file, bytes: digest.bytes, sha256: digest.sha256, url: source.url });
}
const tileIndex = new Map(N04_TILES.map((tile, index) => [`${tile[0]}/${tile[1]}`, index]));
reportRows.sort((a, b) => tileIndex.get(a.tile) - tileIndex.get(b.tile) || a.osmId - b.osmId);
await mkdir(out, { recursive: true });
const tsv = ['OSM ID\tIPR ID\tdlaždice\tvýsledek\tIoU\todstup [m]\tnáskok IoU\tokap [m]\tfasáda\tLOD1\tBIN gzip [B]\tΔLOD0\tΔLOD1\tmax Δ\tpřínos/cena\tdůvod',
  ...reportRows.map(row => [row.osmId, row.iprId, row.tile, row.result, row.iou, row.offsetM, row.margin,
    row.eaveM, row.facade, row.lod1, row.binGzipBytes, row.deltaLod0, row.deltaLod1, row.renderedDelta,
    row.benefitPerCost, row.reason].map(value => String(value ?? '').replace(/[\t\r\n]/g, ' ')).join('\t'))]
  .join('\n') + '\n';
await writeFile(join(out, 'inventura.tsv'), tsv);
const countBy = (rows, key) => Object.fromEntries([...new Set(rows.map(row => row[key]))].sort()
  .map(value => [value, rows.filter(row => row[key] === value).length]));
const selected = chosen.map(({ slot, osmId, row, tile, areaM2, binGzipBytes, cameraTriangles,
  lod0Triangles, lod1Triangles, benefitPerCost: benefit }) => ({ slot, tile: `${tile[0]}/${tile[1]}`,
  id: osmId, iprId: row.iprId, areaM2, binGzipBytes, deltaLod0: lod0Triangles,
  deltaLod1: lod1Triangles, cameraTriangles, benefitPerCost: benefit }));
const audit = {
  part, tiles: perTile, firstSlot: N04_FIRST_SLOT,
  sourceBoundarySha256: { praha10: hash(boundaryBytes) }, sourceSheets: sources,
  matchCounts: countBy(reportRows, 'reason'), triangleEstimate: Object.fromEntries(triangles),
  selected, candidateRows: reportRows,
};
await writeFile(join(out, 'audit.json'), JSON.stringify(audit, null, 2) + '\n');
const perTileCounts = Object.fromEntries(N04_TILES.map(tile => {
  const label = `${tile[0]}/${tile[1]}`;
  return [label, countBy(reportRows.filter(row => row.tile === label).map(row => ({
    result: row.result === 'vydat' ? 'vydat' : 'náhradní geometrie',
  })), 'result')];
}));
const slotBlockExhausted = chosen.length === N04_LIMITS.slots && [...blocked.values()]
  .some(reason => reason.includes('slotů oddílu'));
console.log(JSON.stringify({ part, tiles: perTile, selected: chosen.length,
  slots: chosen.length ? [chosen[0].slot, chosen.at(-1).slot] : [], perTileCounts,
  triangleEstimate: Object.fromEntries(triangles), slotBlockExhausted,
  countsByReason: countBy(reportRows, 'reason') }, null, 2));
