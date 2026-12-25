// Hromadná inventura N09, pouze offline. Podklad IPR: CC BY 4.0; obrysy OSM: ODbL 1.0.
// Rozhodování používá současné párování, fitIprRoof, LOD1 a produkční IPRZ obal.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { acceptedObjects, buildingFootprint } from './pilot.mjs';
import { matchBuildingWindow, readBuildingSheets } from './building-sheets.mjs';
import { encodeBuildingTiles, QUANTIZATION, TILE_VERSION } from './tiles.mjs';
import { packIprFile } from './file-pack.mjs';
import { ATTRIBUTION, LICENSE, fileDigest, rawDirectory } from './sources.mjs';
import { multiArea } from './geometry.mjs';
import { toLocal } from '../lib/proj.mjs';
import { keepReleased, levelEstimate, levelSums, levelsFit } from './p2-variant-b.mjs';
import { hashPipeline } from '../lib/pipelineHash.mjs';
import { batchCatalog } from './batches.mjs';
import { benefitPerCost, envelopeCenter, n09Slot, pointInDistrict, rankByBenefit } from './p2-n09-rules.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const arg = key => process.argv.find(v => v.startsWith(`--${key}=`))?.slice(key.length + 3);
const raw = rawDirectory(arg('raw'));
const boundaryPath = resolve(arg('boundary') ?? 'praha2.geojson');
const out = resolve(arg('out') ?? 'test-results/p2-n09');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value) + '\n';
const TILE = [0, 4], TILE_NAME = tileFile(...TILE), PART = 'p2-09';
const BOUNDS = [-150, 1850, 650, 2650]; // 150 m soutěžní lem podle D187
const SHEETS = ['56-2', '57-2'];
const batch = { tile: TILE, bounds: BOUNDS, sheets: SHEETS };
const worldDir = join(root, 'public/data/world');
const targetPath = join(worldDir, TILE_NAME);
const batchPath = join(root, `tools/ipr-3d/batches/${TILE_NAME.replace('.bin', '.json')}`);
const terrainBytes = await readFile(join(root, 'public/data/terrain.bin'));
const terrain = decodeTerrain(terrainBytes);
const worldTileBytes = await readFile(targetPath);
const worldTile = decodeTile(worldTileBytes);
const worldTileSha = hash(worldTileBytes);
const district = JSON.parse(await readFile(boundaryPath, 'utf8'));
const features = district.features?.filter(f => Number(f.properties?.kod_mc) === 500089) ?? [];
if (features.length !== 1) throw new Error('Geoportál musí vrátit právě jeden polygon kod_mc=500089.');
const geometry = features[0].geometry;
function localGeometry(g) {
  const projectRing = ring => ring.map(([lon, lat]) => toLocal(lat, lon));
  return g.type === 'Polygon' ? { ...g, coordinates: g.coordinates.map(projectRing) }
    : g.type === 'MultiPolygon' ? { ...g, coordinates: g.coordinates.map(poly => poly.map(projectRing)) }
      : (() => { throw new Error('Neplatná geometrie hranice Prahy 2.'); })();
}
const polygon = localGeometry(geometry);
const scoped = worldTile.buildings.map(rec => ({ rec, center: envelopeCenter(rec.p) }))
  .filter(row => pointInDistrict(row.center, polygon)).sort((a, b) => a.rec.id - b.rec.id);
if (scoped.length > 10_000) throw new Error(`Nečekaný počet OSM záznamů v dlaždici: ${scoped.length}.`);

// Dočasné sloty slouží jen k propojení výsledků párování; před kódováním dostane
// každý kandidát platný slot z bloku N09 a všechny výstupní sloty se přidělí až po řazení.
const TEMP_SLOT_BASE = 50_000;
if (scoped.length && TEMP_SLOT_BASE + scoped.length - 1 > 65_535) throw new Error('Dočasný rozsah slotů přesáhl IPR3.');
const tempSelection = scoped.map(({ rec }, i) => ({ slot: TEMP_SLOT_BASE + i, id: rec.id }));
const { sources, objects } = await readBuildingSheets(raw, batch, terrain.waterLevelAsl);
const { rows: matches, outlineCount } = matchBuildingWindow(worldDir, batch, objects, tempSelection);
const accepted = acceptedObjects(matches, objects);
const bySlot = new Map(accepted.map(object => [object.slot, object]));
const matchBySlot = new Map(matches.map(row => [row.slot, row]));

// Jedno IPR ID nesmí získat nezávislé obrysy. Dvojice bez doložených dílů jsou nejednoznačné.
const owners = new Map();
for (const object of accepted) owners.set(object.id, [...(owners.get(object.id) ?? []), object.slot]);
for (const [iprId, slots] of owners) if (slots.length > 1) for (const slot of slots) {
  const row = matchBySlot.get(slot);
  row.status = 'ambiguous';
  row.reason = `Dvojí nárok na IPR ${iprId}; bez doloženého dílování.`;
  bySlot.delete(slot);
}

const { createServer } = await import('vite');
const vite = await createServer({ root, configFile: false, envFile: false,
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
let chosen = [], reportRows = [], section = null, converter = null;
try {
  const [{ fitIprRoof }, { sampleHeight }, { buildTileGeometry, buildLodGeometry },
    { IPR_LOW_EAVE, iprPlainFacade }, { isChurchBuilding, isHiddenBuilding },
    { IPR_LOD_EXCLUDED, iprLodAdditions, lodBuildingIds }, { isCityWall }] = await Promise.all([
    vite.ssrLoadModule('/src/world/iprRoof.ts'), vite.ssrLoadModule('/src/world/heightfield.ts'),
    vite.ssrLoadModule('/src/world/buildingGeometry.ts'), vite.ssrLoadModule('/src/world/facade.ts'),
    vite.ssrLoadModule('/src/world/landmarkRules.ts'), vite.ssrLoadModule('/src/world/iprLodAdditions.ts'),
    vite.ssrLoadModule('/src/world/cityWalls.ts'),
  ]);
  const lod = decodeLod(await readFile(join(worldDir, 'lod.bin')));
  const lodTile = lod.tiles.find(t => t.tx === TILE[0] && t.tz === TILE[1]);
  const lodIds = lodBuildingIds(lod);
  const reportBySlot = new Map();
  const eligible = [];

  for (const [i, { rec }] of scoped.entries()) {
    const slot = TEMP_SLOT_BASE + i;
    const match = matchBySlot.get(slot), object = bySlot.get(slot);
    const best = match?.candidates?.[0];
    const baseRow = { osmId: rec.id, iprId: best?.id ?? '', tile: '0/4', iou: best?.iou ?? '',
      offsetM: best?.offset ?? '', margin: best && match.candidates[1] ? best.iou - match.candidates[1].iou : '',
      result: 'náhradní geometrie', reason: '', eaveM: '', facade: '', lod1: '',
      roofAreaM2: 0, binGzipBytes: 0, renderedDelta: 0, benefitPerCost: 0, slot };
    reportBySlot.set(slot, baseRow);
    if (match?.status !== 'accepted') {
      baseRow.reason = match?.reason ?? 'V inventuře chybí výsledek párování.';
      continue;
    }
    if (!object) {
      baseRow.reason = match?.reason ?? 'Neplatná nosná geometrie nebo dvojí nárok.';
      continue;
    }
    if (isHiddenBuilding(rec)) { baseRow.reason = 'Dům nahrazuje vlastní model památky.'; continue; }
    if (isCityWall(rec)) { baseRow.reason = 'Hradební zeď zůstává podle pravidel kolizí beze změny.'; continue; }
    if (isChurchBuilding(rec)) { baseRow.reason = 'Kostelní geometrie zůstává u vlastního modelu.'; continue; }

    const ground = Array.from({ length: rec.p.length / 2 }, (_, j) => sampleHeight(terrain, rec.p[2*j], rec.p[2*j+1]));
    const base = Math.min(...ground), max = Math.max(...ground), top = max + rec.h;
    let roof;
    try { roof = fitIprRoof(rec, object.faces, base); } catch (error) {
      baseRow.reason = `fitIprRoof: ${error.message}`; continue;
    }
    if (!roof) {
      const roofYs = object.faces.filter(face => face.kind === 1).flatMap(face => face.points.map(point => point[1]));
      const minRoofY = roofYs.length ? Math.min(...roofYs) : Infinity;
      baseRow.reason = minRoofY < base + IPR_LOW_EAVE ?
        `IPR_LOW_EAVE (${(minRoofY - base).toFixed(2)} m < ${IPR_LOW_EAVE} m).` :
        'fitIprRoof odmítl krytí, stabilitu nebo nosnou geometrii.';
      continue;
    }

    // IPR3 → kvantování do dm/Float32 → fit znovu stejně jako po načtení v workeru.
    const candidate = { ...object, slot: n09Slot(0) };
    let encoded, packed, decodedFaces, quantizedRoof;
    try {
      encoded = encodeBuildingTiles([candidate], { borders: new Map(), compactAbove: 16 * 1024 });
      if (encoded.length !== 1 || encoded[0].file !== TILE_NAME) {
        baseRow.reason = 'Přesah střechy mimo dlaždici 0/4; chybí schválený důkaz hranice.'; continue;
      }
      packed = packIprFile(encoded[0].bytes);
      baseRow.binGzipBytes = gzipSync(packed, { level: 9 }).length;
      if (baseRow.binGzipBytes > 16 * 1024) {
        baseRow.reason = `Samostatný IPRZ BIN překračuje 16 KiB (${baseRow.binGzipBytes} B gzip).`; continue;
      }
      decodedFaces = decodeIprTile(Uint8Array.from(encoded[0].bytes).buffer, ...TILE).get(candidate.slot);
      quantizedRoof = fitIprRoof(rec, decodedFaces, base);
    } catch (error) {
      baseRow.reason = `Kvantování/obal IPRZ: ${error.message}`; continue;
    }
    if (!quantizedRoof) { baseRow.reason = 'fitIprRoof selhal po kvantování IPR3.'; continue; }

    const plain = iprPlainFacade(quantizedRoof.eave, base);
    const placed = { rec, base, top, iprRoof: quantizedRoof };
    const inLod = lodTile?.buildings.some(building => building.id === rec.id) ?? false;
    let lodMode = inLod ? 'výměna LOD1' : '';
    if (!inLod) {
      const added = lodTile && iprLodAdditions(lodTile, worldTile.buildings, new Map([[rec.id, placed]]), lodIds);
      if (!added?.some(row => row.b.id === rec.id)) {
        const why = IPR_LOD_EXCLUDED.get(rec.id) ? `výslovná výluka: ${IPR_LOD_EXCLUDED.get(rec.id)}`
          : rec.minH ? 'min_height' : rec.holes?.length ? 'otvory půdorysu' : !lodTile ? 'chybí dlaždice LOD1'
            : [...rec.p].some((value, j) => j % 2 === 0 ? Math.floor(value / TILE_SIZE) !== TILE[0] : Math.floor(value / TILE_SIZE) !== TILE[1])
              ? 'obrys přesahuje dlaždici LOD1' : lodIds.has(rec.id) ? 'ID již patří jinému LOD1 obrysu' : 'pravidlo doplnění LOD1';
        baseRow.reason = `LOD1: ${why}.`; continue;
      }
      lodMode = 'doplnění LOD1';
    }

    // IPR mění vykreslení; původní OSM/DMR výška kolizí, pochozí plochy a průchody zůstávají.
    const nearBase = buildTileGeometry([{ rec, base, top }], isHiddenBuilding);
    const nearIpr = buildTileGeometry([placed], isHiddenBuilding);
    const nearDelta = ((nearIpr?.index?.length ?? 0) - (nearBase?.index?.length ?? 0)) / 3;
    const lodRow = lodTile?.buildings.find(building => building.id === rec.id) ?? rec;
    const farBase = buildLodGeometry([{ b: lodRow, base, tx: TILE[0], tz: TILE[1] }], undefined, true);
    const farIpr = buildLodGeometry([{ b: lodRow, base, tx: TILE[0], tz: TILE[1] }], undefined, true, new Map([[rec.id, placed]]));
    const farDelta = ((farIpr?.index?.length ?? 0) - (farBase?.index?.length ?? 0)) / 3;
    const triangleDelta = Math.max(0, nearDelta + farDelta);
    const areaM2 = multiArea(buildingFootprint(rec));
    const benefit = benefitPerCost({ areaM2, gzipBytes: baseRow.binGzipBytes, cameraTriangles: triangleDelta });
    Object.assign(baseRow, { eaveM: quantizedRoof.eave - base,
      facade: plain ? 'holá pod IPR_MIN_EAVE' : 'běžná', lod1: lodMode,
      roofAreaM2: areaM2, renderedDelta: triangleDelta, nearDelta, farDelta, benefitPerCost: benefit,
      reason: `Jednoznačná shoda; krytí ≥ 75 %; fitIprRoof zdroj i IPR3; ${lodMode}; ${plain ? 'holá fasáda pod IPR_MIN_EAVE' : 'běžná fasáda'}; původní kolize, pochozí plochy a průchody zachovány.` });
    eligible.push({ row: baseRow, object: candidate, benefitPerCost: benefit, areaM2, binGzipBytes: baseRow.binGzipBytes,
      cameraTriangles: triangleDelta, nearTriangles: nearDelta, farTriangles: farDelta, date: object.dates });
  }

  // --doplnit: vydaná dávka zůstává se svými sloty (souvislý blok od n09Slot(0)), výběr ji doplní podle varianty B.
  const kept = process.argv.includes('--doplnit') ? keepReleased(JSON.parse(readFileSync(batchPath, 'utf8')).buildings, eligible,
    (entry, b) => entry.row.osmId === b.id && entry.row.iprId === b.iprId) : [];
  kept.forEach((entry, i) => { if (entry.slot !== n09Slot(i)) throw new Error(`Vydaný slot ${entry.slot} není v pořadí bloku.`); });
  const ranked = rankByBenefit(eligible).filter(entry => !kept.some(k => k.row === entry.row));
  const terrainSha = hash(terrainBytes);

  function exactSectionSize(entries, converterHash) {
    const encodedObjects = entries.map((entry, i) => ({ ...entry.object, slot: n09Slot(i) }));
    const files = encodeBuildingTiles(encodedObjects, { borders: new Map(), compactAbove: 16 * 1024 });
    if (files.length !== 1 || files[0].file !== TILE_NAME) return { reason: 'přesah dlaždice' };
    const file = files[0], packed = packIprFile(file.bytes), binGzip = gzipSync(packed, { level: 9 }).length;
    const manifest = { version: TILE_VERSION, attribution: ATTRIBUTION, license: LICENSE, horizontalEpsg: 5514,
      verticalEpsg: 5705, waterLevelAsl: terrain.waterLevelAsl, terrainSha256: terrainSha,
      unitsPerMeter: QUANTIZATION, converter: converterHash,
      objects: encodedObjects.map(object => ({ slot: object.slot, id: object.id, dates: object.dates })),
      tiles: [{ file: file.file, slots: file.slots, vertices: file.vertices, triangles: file.triangles,
        bytes: file.bytes.length, sha256: hash(file.bytes),
        ...(file.preciseXZUnitsPerMeter ? { preciseXZUnitsPerMeter: file.preciseXZUnitsPerMeter } : {}),
        ...(file.cornerXZUnitsPerMeter ? { cornerXZUnitsPerMeter: file.cornerXZUnitsPerMeter } : {}) }],
    };
    const links = { version: 1, license: 'ODbL 1.0', attribution: '© přispěvatelé OpenStreetMap',
      sources: { [`world/${TILE_NAME}`]: worldTileSha },
      buildings: entries.map((entry, i) => ({ slot: n09Slot(i), id: entry.row.osmId })), bridges: [] };
    const partGzip = binGzip + gzipSync(Buffer.from(json(manifest)), { level: 9 }).length +
      gzipSync(Buffer.from(json(links)), { level: 9 }).length;
    return { binGzip, partGzip, triangles: file.triangles, vertices: file.vertices, encoded: files };
  }

  function selectWithinBudgets(converterHash) {
    const selected = [...kept], blocked = new Map();
    for (const entry of ranked) {
      if (selected.length >= 128) { blocked.set(entry.row.slot, 'limit 128 objektů'); continue; }
      const trial = [...selected, entry];
      // Varianta B: mez platí pro LOD0 a LOD1 zvlášť.
      const levels = levelSums(trial), tris = levelEstimate(levels);
      if (!levelsFit(levels)) { blocked.set(entry.row.slot, `limit +2 000 tris (odhad ${tris}: LOD0 ${levels.near}, LOD1 ${levels.far})`); continue; }
      let size;
      try { size = exactSectionSize(trial, converterHash); } catch (error) {
        blocked.set(entry.row.slot, `BIN/oddíl po přidání: ${error.message}`); continue;
      }
      if (size.reason) { blocked.set(entry.row.slot, size.reason); continue; }
      if (size.binGzip > 16 * 1024) { blocked.set(entry.row.slot, `limit BIN 16 KiB (${size.binGzip} B)`); continue; }
      if (size.partGzip > 48 * 1024) { blocked.set(entry.row.slot, `limit oddílu p2-09 48 KiB (${size.partGzip} B)`); continue; }
      selected.push(entry);
    }
    return { selected, blocked };
  }

  async function currentConverterHash() {
    const { paths } = batchCatalog();
    return hashPipeline(root, 'tools/build-ipr-3d.mjs', ['package-lock.json', ...paths]).pipelineHash;
  }

  const initialHash = await currentConverterHash();
  let result = selectWithinBudgets(initialHash);
  let blocked = result.blocked;
  if (process.argv.includes('--write-batch')) {
    if (!result.selected.length) {
      await rm(batchPath, { force: true });
      chosen = [];
      converter = await currentConverterHash();
      section = null;
    } else {
      let stable = false;
      for (let iteration = 0; iteration < 8; iteration++) {
        const batchValue = { ...batch, buildings: result.selected.map((entry, i) =>
          ({ slot: n09Slot(i), id: entry.row.osmId, iprId: entry.row.iprId })) };
        await writeFile(batchPath, JSON.stringify(batchValue, null, 2) + '\n');
        converter = await currentConverterHash();
        const updated = selectWithinBudgets(converter);
        const before = result.selected.map(entry => entry.row.osmId).join(',');
        const after = updated.selected.map(entry => entry.row.osmId).join(',');
        result = updated;
        blocked = updated.blocked;
        if (before === after) { stable = true; break; }
      }
      if (!stable) throw new Error('Výběr podle ceny se po změně otisku převodníku neusadil.');
      const finalBatch = { ...batch, buildings: result.selected.map((entry, i) =>
        ({ slot: n09Slot(i), id: entry.row.osmId, iprId: entry.row.iprId })) };
      await writeFile(batchPath, JSON.stringify(finalBatch, null, 2) + '\n');
      converter = await currentConverterHash();
      const finalSelection = selectWithinBudgets(converter);
      if (finalSelection.selected.map(entry => entry.row.osmId).join(',') !== result.selected.map(entry => entry.row.osmId).join(',')) {
        throw new Error('Výběr podle ceny se změnil po zápisu konečné dávky.');
      }
      result = finalSelection;
      blocked = finalSelection.blocked;
      section = exactSectionSize(result.selected, converter);
      if (section.binGzip > 16 * 1024 || section.partGzip > 48 * 1024 ||
          !levelsFit(levelSums(result.selected)) || result.selected.length > 128) {
        throw new Error('Konečná dávka překračuje některý limit IPR3.');
      }
      chosen = result.selected.map((entry, i) => ({ slot: n09Slot(i), id: entry.row.osmId,
        iprId: entry.row.iprId, entry, sourceSlot: entry.row.slot }));
    }
  } else {
    result = selectWithinBudgets(initialHash);
    blocked = result.blocked;
    chosen = result.selected.map((entry, i) => ({ slot: n09Slot(i), id: entry.row.osmId,
      iprId: entry.row.iprId, entry, sourceSlot: entry.row.slot }));
    converter = initialHash;
    section = chosen.length ? exactSectionSize(result.selected, converter) : null;
  }

  for (const row of reportBySlot.values()) {
    const selection = chosen.find(item => item.sourceSlot === row.slot);
    if (selection) { row.result = 'vydat'; row.finalSlot = selection.slot; }
    else if (eligible.some(entry => entry.row.slot === row.slot)) {
      row.reason = `Jednoznačná shoda, ale nevešla se podle přínosu/ceny: ${blocked.get(row.slot) ?? 'nižší pořadí při vyčerpání limitu'}.`;
    }
  }
  reportRows = [...reportBySlot.values()];
} finally {
  await vite.close();
}

for (const row of reportRows) if (row.result !== 'vydat') row.result = 'náhradní geometrie';
const sourceRows = [];
for (const source of sources) {
  const digest = await fileDigest(join(raw, source.file));
  sourceRows.push({ sheet: source.sheet, file: source.file, bytes: digest.bytes, sha256: digest.sha256, url: source.url });
}
await mkdir(out, { recursive: true });
const tsv = ['OSM ID\tIPR ID\tdlaždice\tvýsledek\tdůvod', ...reportRows.sort((a,b) => a.osmId - b.osmId)
  .map(row => [row.osmId, row.iprId, row.tile, row.result, row.reason].map(value => String(value ?? '').replace(/[\t\r\n]/g, ' ')).join('\t'))].join('\n') + '\n';
await writeFile(join(out, 'inventura.tsv'), tsv);
const countBy = key => Object.fromEntries([...new Set(reportRows.map(row => row[key]))].sort().map(value =>
  [value, reportRows.filter(row => row[key] === value).length]));
const audit = { tile: TILE_NAME, part: PART, bounds: BOUNDS, competitorHaloM: 150,
  sourceBoundarySha256: hash(await readFile(boundaryPath)), sourceSheets: sourceRows,
  osmInTile: worldTile.buildings.length, scopedBuildings: scoped.length, competitorOutlines: outlineCount,
  resultCounts: countBy('result'), converter, section,
  totals: { objects: chosen.length, triangles: chosen.reduce((sum, item) => sum + item.entry.cameraTriangles, 0),
    triangleLevels: levelSums(chosen.map(item => item.entry)),
    binGzipBytes: section?.binGzip ?? 0, partGzipBytes: section?.partGzip ?? 0 },
  selected: chosen.map(({ slot, id, iprId, entry }) => ({ slot, id, iprId, areaM2: entry.areaM2,
    binGzipBytes: entry.binGzipBytes, cameraTriangles: entry.cameraTriangles, nearTriangles: entry.nearTriangles,
    farTriangles: entry.farTriangles, benefitPerCost: entry.benefitPerCost, kept: !!entry.kept })),
  candidateRows: reportRows.sort((a,b) => a.osmId - b.osmId) };
await writeFile(join(out, 'audit.json'), JSON.stringify(audit, null, 2) + '\n');
console.log(JSON.stringify({ tile: TILE_NAME, part: PART, osmInTile: worldTile.buildings.length,
  scopedBuildings: scoped.length, competitors: outlineCount, selected: chosen.length,
  selectedOsmIds: chosen.map(item => item.id), totals: audit.totals, counts: audit.resultCounts }, null, 2));
