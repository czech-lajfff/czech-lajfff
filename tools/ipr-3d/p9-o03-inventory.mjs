// Offline inventura O03: Praha 9, dlaždice 11/−4, 9/−8, 10/−7 a 11/−5.
// IoU ≥ 0,65, odstup ≤ 3 m, náskok ≥ 0,15, jednoznačné ID_BUD a fit zdroje i IPR3.
// node tools/ipr-3d/p9-o03-inventory.mjs --raw=… --praha9=… --out=… [--write-batch]
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { acceptedObjects, buildingFootprint } from './pilot.mjs';
import { buildingSheetExtent, buildingSheetSources, matchBuildingWindow, readBuildingSheets } from './building-sheets.mjs';
import { encodeBuildingTiles, QUANTIZATION, TILE_VERSION } from './tiles.mjs';
import { packIprFile } from './file-pack.mjs';
import { ATTRIBUTION, LICENSE, fileDigest, rawDirectory } from './sources.mjs';
import { batchCatalog } from './batches.mjs';
import { multiArea } from './geometry.mjs';
import { krovakBounds } from './projection.mjs';
import { toLocal } from '../lib/proj.mjs';
import { hashPipeline } from '../lib/pipelineHash.mjs';
import { benefitPerCost, envelopeCenter, pointInDistrict } from './p2-n05-rules.mjs';
import { LOD1_MARGIN, O03_DRAW_CALL_POLICIES, O03_FIRST_SLOT, O03_LAST_SLOT, O03_LIMITS, O03_TILES,
  selectAcrossTiles, sheetsFor, tileWindow } from './p9-o03-rules.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const arg = key => process.argv.find(v => v.startsWith(`--${key}=`))?.slice(key.length + 3);
const raw = rawDirectory(arg('raw'));
const boundaryPath = resolve(arg('praha9') ?? 'praha9.geojson');
const out = resolve(arg('out') ?? 'test-results/p9-o03');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value) + '\n';
const part = 'p9-03';
const boundarySha256 = '3ebbc9e5843ea0d9f15fb00f477ded03e41b8db482407e90321afe8cfc61ee97';
const worldDir = join(root, 'public/data/world');
const terrainBytes = await readFile(join(root, 'public/data/terrain.bin'));
const terrain = decodeTerrain(terrainBytes);
const terrainSha = hash(terrainBytes);
const converterHash = hashPipeline(root, 'tools/build-ipr-3d.mjs',
  ['package-lock.json', ...batchCatalog().paths]).pipelineHash;
const boundaryBytes = await readFile(boundaryPath);
const boundaryDigest = hash(boundaryBytes);
if (boundaryDigest !== boundarySha256) {
  throw new Error(`Hranice Praha 9 má neočekávaný SHA-256 ${boundaryDigest}; očekává se ${boundarySha256}.`);
}
const boundary = JSON.parse(boundaryBytes.toString('utf8'));
const features = boundary.features?.filter(f => Number(f.properties?.kod_mc) === 500216) ?? [];
if (features.length !== 1) throw new Error('Geoportál musí vrátit právě jeden polygon kod_mc=500216.');

function localGeometry(geometry) {
  const projectRing = ring => ring.map(([lon, lat]) => toLocal(lat, lon));
  if (geometry.type === 'Polygon') return { ...geometry, coordinates: geometry.coordinates.map(projectRing) };
  if (geometry.type === 'MultiPolygon') {
    return { ...geometry, coordinates: geometry.coordinates.map(poly => poly.map(projectRing)) };
  }
  throw new Error('Neplatná geometrie hranice Prahy 9.');
}

const polygon = localGeometry(features[0].geometry);
const tileRows = [];
const scopedOsmCounts = new Map();
for (const [tileIndex, tile] of O03_TILES.entries()) {
  const worldBytes = await readFile(join(worldDir, tileFile(...tile)));
  const worldTile = decodeTile(worldBytes);
  const scoped = worldTile.buildings.map(rec => ({ rec, center: envelopeCenter(rec.p) }))
    .filter(row => pointInDistrict(row.center, polygon)).sort((a, b) => a.rec.id - b.rec.id);
  for (const { rec } of scoped) scopedOsmCounts.set(rec.id, (scopedOsmCounts.get(rec.id) ?? 0) + 1);
  tileRows.push({ tile, tileIndex, worldTile, worldSha256: hash(worldBytes), scoped });
}
const duplicateOsmIds = new Set([...scopedOsmCounts].filter(([, count]) => count > 1).map(([id]) => id));
const uniqueBuildings = new Set(tileRows.flatMap(({ scoped }) => scoped.map(({ rec }) => rec.id))).size;

function footprintBounds(points, margin = 0) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    minX = Math.min(minX, points[i]); maxX = Math.max(maxX, points[i]);
    minZ = Math.min(minZ, points[i + 1]); maxZ = Math.max(maxZ, points[i + 1]);
  }
  return [minX - margin, minZ - margin, maxX + margin, maxZ + margin];
}

// Přesné pokrytí obdélníku obálkami listů (sjednocením, nikoli průnikem jediného listu).
function coveredBySheetUnion(box, extents) {
  const [x0, y0, x1, y1] = box, epsilon = 1e-6;
  const cuts = new Set([x0, x1]);
  for (const [a, , b] of extents) {
    if (a > x0 && a < x1) cuts.add(a);
    if (b > x0 && b < x1) cuts.add(b);
  }
  const xs = [...cuts].sort((a, b) => a - b);
  const probes = xs.flatMap((x, i) => i + 1 < xs.length ? [x, (x + xs[i + 1]) / 2] : [x]);
  for (const x of probes) {
    const intervals = extents.filter(([a, , b]) => a <= x + epsilon && b >= x - epsilon)
      .map(([, a, , b]) => [Math.max(y0, a), Math.min(y1, b)])
      .filter(([a, b]) => a <= b + epsilon).sort((a, b) => a[0] - b[0]);
    let coveredTo = y0;
    for (const [a, b] of intervals) {
      if (a > coveredTo + epsilon) break;
      coveredTo = Math.max(coveredTo, b);
      if (coveredTo >= y1 - epsilon) break;
    }
    if (coveredTo < y1 - epsilon) return false;
  }
  return true;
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

  for (const { tile, tileIndex, worldTile, worldSha256, scoped } of tileRows) {
    const tileName = tileFile(...tile), label = `${tile[0]}/${tile[1]}`;
    const batch = { tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) };
    const definedSources = buildingSheetSources(batch);
    const sheetExtents = definedSources.map(source => buildingSheetExtent(source.sheet));
    const { sources, objects } = await readBuildingSheets(raw, batch, terrain.waterLevelAsl);
    for (const source of sources) sourceRows.set(source.sheet, source);
    const idCount = new Map();
    for (const rec of worldTile.buildings) idCount.set(rec.id, (idCount.get(rec.id) ?? 0) + 1);
    const temp = i => 1 + tileIndex * 1000 + i;
    const tempSelection = scoped.map(({ rec }, i) => ({ rec, slot: temp(i) }))
      .filter(({ rec }) => idCount.get(rec.id) === 1 && !duplicateOsmIds.has(rec.id))
      .map(({ rec, slot }) => ({ slot, id: rec.id }));
    const { rows: matches, outlineCount } = tempSelection.length
      ? matchBuildingWindow(worldDir, batch, objects, tempSelection) : { rows: [], outlineCount: 0 };
    perTile.push({ tile: label, osmInTile: worldTile.buildings.length, scoped: scoped.length,
      uniqueBuildings: new Set(scoped.map(row => row.rec.id)).size, competitors: outlineCount,
      bounds: batch.bounds, sheets: sources.map(source => source.sheet), worldSha256 });
    const accepted = acceptedObjects(matches, objects);
    for (const object of accepted) {
      for (const iprId of new Set([object.id, object.second?.id].filter(Number.isSafeInteger))) {
        crossTileClaims.set(iprId, [...(crossTileClaims.get(iprId) ?? []), object.slot]);
      }
    }
    const bySlot = new Map(accepted.map(object => [object.slot, object]));
    const matchBySlot = new Map(matches.map(row => [row.slot, row]));

    // IPR ID_BUD s více nezávislými OSM nároky není bez doložených dílů vydatelný.
    const owners = new Map();
    for (const object of accepted) {
      for (const iprId of new Set([object.id, object.second?.id].filter(Number.isSafeInteger))) {
        owners.set(iprId, [...(owners.get(iprId) ?? []), object.slot]);
      }
    }
    for (const [iprId, slots] of owners) if (new Set(slots).size > 1) for (const slot of new Set(slots)) {
      const row = matchBySlot.get(slot);
      row.status = 'ambiguous';
      row.reason = `Dvojí nárok na IPR ${iprId}; bez doloženého dílování.`;
      bySlot.delete(slot);
    }

    const lodTile = lod.tiles.find(entry => entry.tx === tile[0] && entry.tz === tile[1]);
    for (const [i, { rec }] of scoped.entries()) {
      const slot = temp(i), match = matchBySlot.get(slot), object = bySlot.get(slot);
      const best = match?.candidates?.[0];
      const baseRow = { osmId: rec.id, iprId: best?.id ?? '', secondIprId: best?.secondIprId ?? '',
        secondOsmId: best?.secondOsmId ?? '', tile: label, iou: best?.iou ?? '', offsetM: best?.offset ?? '',
        margin: best && match.candidates[1] ? best.iou - match.candidates[1].iou : '',
        result: 'náhradní geometrie', reason: '', eaveM: '', facade: '', lod1: '', roofAreaM2: 0,
        binGzipBytes: 0, deltaLod0: 0, deltaLod1: 0, renderedDelta: 0, benefitPerCost: 0, slot };
      const skip = reason => { baseRow.reason = reason; reportRows.push(baseRow); };
      if (idCount.get(rec.id) > 1) {
        skip(`Díly budovy: ${idCount.get(rec.id)} obrysy se stejným OSM ID bez doloženého dílování.`); continue;
      }
      if (duplicateOsmIds.has(rec.id)) {
        skip('Více záznamů OSM se stejným ID v oddílu; bez doloženého dílování.'); continue;
      }
      // Konkurenční data i samotný půdorys s 100m lemem musí ležet v obálkách přidělených listů.
      const footprintWithMargin = krovakBounds(footprintBounds(rec.p, 100));
      if (!coveredBySheetUnion(footprintWithMargin, sheetExtents)) {
        skip('mimo definované listy IPR'); continue;
      }
      if (match?.status !== 'accepted') { skip(match?.reason ?? 'V inventuře chybí výsledek párování.'); continue; }
      if (!object) { skip(match?.reason ?? 'Neplatná nosná geometrie nebo dvojí nárok.'); continue; }
      if (isHiddenBuilding(rec)) { skip('Dům nahrazuje vlastní model památky.'); continue; }

      const ground = Array.from({ length: rec.p.length / 2 }, (_, j) => sampleHeight(terrain, rec.p[2 * j], rec.p[2 * j + 1]));
      const base = Math.min(...ground), top = Math.max(...ground) + rec.h;
      let roof;
      try { roof = fitIprRoof(rec, object.faces, base); }
      catch (e) { skip(`fitIprRoof: ${e.message}`); continue; }
      if (!roof) {
        const minRoofY = Math.min(...object.faces.filter(face => face.kind === 1).flatMap(face => face.points.map(point => point[1])));
        skip(minRoofY < base + IPR_LOW_EAVE ? `IPR_LOW_EAVE (${(minRoofY - base).toFixed(2)} m < ${IPR_LOW_EAVE} m).`
          : 'fitIprRoof odmítl nosnou geometrii.');
        continue;
      }

      // IPR3 -> dm/Float32 -> druhý fit, stejně jako po dekódování v herním workeru.
      const candidate = { ...object, slot };
      let decodedFaces, quantizedRoof;
      try {
        const encoded = encodeBuildingTiles([candidate], { borders: new Map(), compactAbove: 16 * 1024 });
        if (encoded.length !== 1 || encoded[0].file !== tileName) {
          skip(`Přesah střechy mimo dlaždici ${label}; chybí schválený důkaz hranice.`); continue;
        }
        baseRow.binGzipBytes = gzipSync(packIprFile(encoded[0].bytes), { level: 9 }).length;
        if (baseRow.binGzipBytes > O03_LIMITS.binGzip) {
          skip(`Samostatný IPRZ BIN překračuje 16 KiB (${baseRow.binGzipBytes} B gzip).`); continue;
        }
        decodedFaces = decodeIprTile(Uint8Array.from(encoded[0].bytes).buffer, ...tile).get(slot);
        quantizedRoof = fitIprRoof(rec, decodedFaces, base);
      } catch (e) { skip(`Kvantování/obal IPRZ: ${e.message}`); continue; }
      if (!quantizedRoof) { skip('fitIprRoof selhal po kvantování IPR3.'); continue; }
      const plain = iprPlainFacade(quantizedRoof.eave, base);
      const placed = { rec, base, top, iprRoof: quantizedRoof };
      const inLod = lodTile?.buildings.some(building => building.id === rec.id) ?? false;
      let lodMode = inLod ? 'výměna LOD1' : '';
      if (!inLod) {
        const additions = lodTile && iprLodAdditions(lodTile, worldTile.buildings, new Map([[rec.id, placed]]), lodIds);
        if (!additions?.some(building => building.b.id === rec.id)) {
          const why = rec.minH ? 'min_height' : rec.holes?.length ? 'otvory půdorysu'
            : isChurchBuilding(rec) ? 'kostelní geometrie' : !lodTile ? 'chybí dlaždice LOD1'
              : [...rec.p].some((value, j) => j % 2 === 0 ? Math.floor(value / TILE_SIZE) !== tile[0]
                : Math.floor(value / TILE_SIZE) !== tile[1]) ? 'obrys přesahuje dlaždici LOD1'
                : lodIds.has(rec.id) ? 'ID již patří jinému LOD1 obrysu' : 'pravidlo doplnění LOD1';
          skip(`LOD1: ${why}.`); continue;
        }
        lodMode = 'doplnění LOD1';
      }

      const nearBase = buildTileGeometry([{ rec, base, top }], isHiddenBuilding);
      const nearIpr = buildTileGeometry([placed], isHiddenBuilding);
      const deltaLod0 = ((nearIpr?.index?.length ?? 0) - (nearBase?.index?.length ?? 0)) / 3;
      const lodRow = lodTile?.buildings.find(building => building.id === rec.id) ?? rec;
      const farBase = buildLodGeometry([{ b: lodRow, base, tx: tile[0], tz: tile[1] }], undefined, true);
      const farIpr = buildLodGeometry([{ b: lodRow, base, tx: tile[0], tz: tile[1] }], undefined, true,
        new Map([[rec.id, placed]]));
      const deltaLod1 = ((farIpr?.index?.length ?? 0) - (farBase?.index?.length ?? 0)) / 3;
      const triangleDelta = Math.max(0, deltaLod0, deltaLod1);
      const areaM2 = multiArea(buildingFootprint(rec));
      const benefit = benefitPerCost({ areaM2, gzipBytes: baseRow.binGzipBytes, cameraTriangles: triangleDelta });
      const successReason = `Jednoznačná shoda; fitIprRoof zdroj i IPR3; IPR_LOW_EAVE ${IPR_LOW_EAVE} m; ` +
        `IPR_MIN_EAVE ${IPR_MIN_EAVE} m; ${lodMode}; ` +
        `${plain ? 'holá fasáda pod IPR_MIN_EAVE' : 'běžná fasáda'}; původní OSM kolize a průchody zachovány.`;
      Object.assign(baseRow, { eaveM: quantizedRoof.eave - base,
        facade: plain ? 'holá pod IPR_MIN_EAVE' : 'běžná', lod1: lodMode,
        roofAreaM2: areaM2, deltaLod0, deltaLod1, renderedDelta: triangleDelta, benefitPerCost: benefit,
        reason: successReason });
      const drawCallPolicy = O03_DRAW_CALL_POLICIES.find(policy => policy.tile === label);
      if (drawCallPolicy) {
        const [minX, minZ, maxX, maxZ] = drawCallPolicy.centerBounds;
        const [centerX, centerZ] = envelopeCenter(rec.p);
        if (centerX >= minX && centerX < maxX && centerZ >= minZ && centerZ < maxZ) {
          baseRow.reason = drawCallPolicy.reason;
          reportRows.push(baseRow);
          continue;
        }
      }
      eligible.push({ key: slot, tile, row: baseRow, object: candidate, osmId: rec.id, benefitPerCost: benefit,
        areaM2, binGzipBytes: baseRow.binGzipBytes, cameraTriangles: triangleDelta,
        lod0Triangles: deltaLod0, lod1Triangles: deltaLod1 });
      reportRows.push(baseRow);
    }
  }

  // Jeden IPR ID_BUD nesmí být nezávisle nárokován dvakrát v oddílu, ani přes hranici dlaždic.
  const disputedSlots = new Set();
  for (const [iprId, slots] of crossTileClaims) if (new Set(slots).size > 1) {
    for (const slot of slots) disputedSlots.add(slot);
    for (const row of reportRows) if (slots.includes(row.slot)) {
      row.reason = `Dvojí nárok na IPR ${iprId} v oddílu p9-03; bez doloženého dílování.`;
    }
  }
  for (let i = eligible.length - 1; i >= 0; i--) if (disputedSlots.has(eligible[i].key)) eligible.splice(i, 1);

  // Přesná velikost všech BINů i gzip manifestu/vazeb pro zkušební společný výběr.
  function measure(trial) {
    const objects = trial.map(entry => ({ ...entry.object, slot: entry.slot }));
    const files = encodeBuildingTiles(objects, { borders: new Map(), compactAbove: 16 * 1024 });
    const expected = new Set(trial.map(entry => tileFile(...entry.tile)));
    if (files.length !== expected.size || files.some(file => !expected.has(file.file))) return { reason: 'přesah mimo přidělenou dlaždici' };
    const filesBySlot = new Map();
    for (const file of files) for (const slot of file.slots) {
      filesBySlot.set(slot, [...(filesBySlot.get(slot) ?? []), file.file]);
    }
    for (const entry of trial) {
      const owner = tileFile(...entry.tile), emitted = filesBySlot.get(entry.slot) ?? [];
      if (emitted.length !== 1 || emitted[0] !== owner) {
        return { reason: `Přesah střechy OSM ${entry.osmId} mimo dlaždici ${entry.tile.join('/')}; chybí schválený důkaz hranice.` };
      }
    }
    const tiles = new Map();
    let partGzip = 0;
    for (const file of files) {
      const binGzip = gzipSync(packIprFile(file.bytes), { level: 9 }).length;
      tiles.set(file.file, { binGzip, fragments: 0, objects: file.slots.length });
      partGzip += binGzip;
    }
    const manifest = { version: TILE_VERSION, attribution: ATTRIBUTION, license: LICENSE,
      horizontalEpsg: 5514, verticalEpsg: 5705, waterLevelAsl: terrain.waterLevelAsl,
      terrainSha256: terrainSha, unitsPerMeter: QUANTIZATION, converter: converterHash,
      objects: objects.map(({ slot, id, dates, second }) => ({ slot, id, dates, ...(second && { second }) })),
      tiles: files.map(file => ({ file: file.file, slots: file.slots, vertices: file.vertices,
        triangles: file.triangles, bytes: file.bytes.length, sha256: hash(file.bytes),
        ...(file.preciseXZUnitsPerMeter ? { preciseXZUnitsPerMeter: file.preciseXZUnitsPerMeter } : {}),
        ...(file.cornerXZUnitsPerMeter ? { cornerXZUnitsPerMeter: file.cornerXZUnitsPerMeter } : {}) })),
    };
    const links = { version: 1, license: 'ODbL 1.0', attribution: '© přispěvatelé OpenStreetMap',
      sources: Object.fromEntries([...new Set(trial.map(entry => tileFile(...entry.tile)))].map(file => {
        const row = tileRows.find(entry => tileFile(...entry.tile) === file);
        return [`world/${file}`, row.worldSha256];
      })),
      buildings: trial.map(entry => ({ slot: entry.slot, id: entry.osmId,
        ...(entry.row.secondOsmId ? { secondOsmId: entry.row.secondOsmId } : {}) })), bridges: [] };
    partGzip += gzipSync(Buffer.from(json(manifest)), { level: 9 }).length +
      gzipSync(Buffer.from(json(links)), { level: 9 }).length;
    return { tiles, partGzip };
  }
  ({ selected: chosen, blocked, triangles } = selectAcrossTiles(eligible, measure));
  for (const row of reportRows) {
    const selection = chosen.find(entry => entry.key === row.slot);
    if (selection) { row.result = 'vydat'; row.finalSlot = selection.slot; }
    else if (eligible.some(entry => entry.key === row.slot)) {
      row.reason = `Jednoznačná shoda, ale nevešla se podle přínosu/ceny: ${blocked.get(row.slot) ??
        'nižší pořadí při vyčerpání limitu'}.`;
    }
  }

  if (process.argv.includes('--write-batch')) {
    for (const tile of O03_TILES) {
      const tileRows = chosen.filter(entry => entry.tile === tile);
      const batchFile = join(root, `tools/ipr-3d/batches/t_${tile[0]}_${tile[1]}.json`);
      if (!tileRows.length) { await rm(batchFile, { force: true }); continue; }
      await writeFile(batchFile, JSON.stringify({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile),
        buildings: tileRows.map(({ slot, osmId, row }) => ({ slot, id: osmId, iprId: row.iprId,
          ...(row.secondOsmId ? { secondOsmId: row.secondOsmId }
            : row.secondIprId ? { secondIprId: row.secondIprId } : {}) })) }, null, 2) + '\n');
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
const tileOrder = new Map(O03_TILES.map((tile, i) => [`${tile[0]}/${tile[1]}`, i]));
reportRows.sort((a, b) => tileOrder.get(a.tile) - tileOrder.get(b.tile) || a.osmId - b.osmId);
await mkdir(out, { recursive: true });
const columns = ['OSM ID', 'IPR ID', 'druhé IPR ID', 'druhý OSM ID', 'dlaždice', 'výsledek', 'IoU',
  'odstup [m]', 'náskok IoU', 'okap [m]', 'fasáda', 'LOD1', 'BIN gzip [B]', 'ΔLOD0', 'ΔLOD1',
  'max Δ', 'přínos/cena', 'výsledný slot', 'důvod'];
const tsv = [columns.join('\t'), ...reportRows.map(row => [row.osmId, row.iprId, row.secondIprId, row.secondOsmId,
  row.tile, row.result, row.iou, row.offsetM, row.margin, row.eaveM, row.facade, row.lod1,
  row.binGzipBytes, row.deltaLod0, row.deltaLod1, row.renderedDelta, row.benefitPerCost,
  row.finalSlot ?? '', row.reason].map(value => String(value ?? '').replace(/[\t\r\n]/g, ' ')).join('\t'))].join('\n') + '\n';
await writeFile(join(out, 'inventura.tsv'), tsv);
const countBy = (rows, key) => Object.fromEntries([...new Set(rows.map(row => row[key]))].sort()
  .map(value => [value, rows.filter(row => row[key] === value).length]));
const selected = chosen.map(({ slot, osmId, row, tile, areaM2, binGzipBytes, cameraTriangles,
  lod0Triangles, lod1Triangles, benefitPerCost: benefit }) => ({ slot, tile: `${tile[0]}/${tile[1]}`,
  id: osmId, iprId: row.iprId, ...(row.secondIprId ? { secondIprId: row.secondIprId } : {}),
  areaM2, binGzipBytes, deltaLod0: lod0Triangles, deltaLod1: lod1Triangles,
  cameraTriangles, benefitPerCost: benefit }));
const audit = { part, districtCode: 500216, sourceBoundarySha256: boundaryDigest,
  tiles: perTile, uniqueBuildings, firstSlot: O03_FIRST_SLOT, lastSlot: O03_LAST_SLOT,
  sourceSheets: sources, matchCounts: countBy(reportRows, 'reason'),
  triangleEstimate: Object.fromEntries(triangles), selected, candidateRows: reportRows };
await writeFile(join(out, 'audit.json'), JSON.stringify(audit, null, 2) + '\n');
console.log(JSON.stringify({ part, tiles: perTile, osmRecordsInDistrict: reportRows.length, uniqueBuildings,
  firstSlot: O03_FIRST_SLOT, lastSlot: chosen.length ? chosen.at(-1).slot : null,
  selected: chosen.length, slots: chosen.length ? [chosen[0].slot, chosen.at(-1).slot] : [],
  perTile: Object.fromEntries(O03_TILES.map(tile => {
    const label = `${tile[0]}/${tile[1]}`;
    return [label, chosen.filter(entry => entry.tile === tile).length];
  })), triangleEstimate: Object.fromEntries(triangles),
  counts: Object.fromEntries(O03_TILES.map(tile => {
    const label = `${tile[0]}/${tile[1]}`;
    return [label, countBy(reportRows.filter(row => row.tile === label), 'result')];
  })), lod1Margin: LOD1_MARGIN }, null, 2));
