// Hromadná inventura O05 (dlaždice 10/−9, 11/−8, 11/−9; oddíl p9-05), pouze offline.
// Datový podklad IPR: CC BY 4.0. Obrysy OSM: © přispěvatelé OpenStreetMap, ODbL 1.0.
// Řetězec odpovídá N12: pokrytí listy, IoU, odstup, náskok, jednoznačnost ID_BUD, fitIprRoof zdroje i IPR3,
// fasáda a LOD1. Cena geometrie počítá max(ΔLOD0, ΔLOD1), nikoli jejich součet.
//
// node tools/ipr-3d/p9-o05-inventory.mjs --raw=… --boundary=praha9.geojson --out=… [--write-batch]
// Po měření: --trim-tail=11/-9:5 --measured-lod0=1776 --measured-lod1=2026 (pak znovu --write-batch).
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
import { toLatLon, toLocal } from '../lib/proj.mjs';
import { wgsToKrovak } from '../fetch-dem.mjs';
import { benefitPerCost, envelopeCenter, pointInDistrict } from './p2-n05-rules.mjs';
import {
  O05_BOUNDARY_SHA256, O05_FIRST_SLOT, O05_LIMITS, O05_TILES, O05_WALL_REJECTIONS,
  selectAcrossTiles, sheetsFor, tileWindow, trimLast,
  withinSheetUnion,
} from './p9-o05-rules.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const arg = key => process.argv.find(v => v.startsWith(`--${key}=`))?.slice(key.length + 3);
const raw = rawDirectory(arg('raw'));
const boundaryPath = resolve(arg('boundary') ?? 'praha9.geojson');
const out = resolve(arg('out') ?? 'test-results/p9-o05');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value) + '\n';
const part = 'p9-05';
const SHEET_MARGIN_M = 100;
const trimArg = arg('trim-tail');
const trimTail = (() => {
  if (!trimArg) return null;
  const [tileArg, countArg, ...extra] = trimArg.split(':');
  const tile = tileArg?.split('/').map(Number);
  const count = Number(countArg);
  const measuredLod0 = Number(arg('measured-lod0'));
  const measuredLod1 = Number(arg('measured-lod1'));
  if (extra.length || tile?.length !== 2 || !tile.every(Number.isSafeInteger) ||
      !Number.isSafeInteger(count) || count < 1 ||
      !Number.isSafeInteger(measuredLod0) || !Number.isSafeInteger(measuredLod1) ||
      (measuredLod0 <= O05_LIMITS.tileTriangles && measuredLod1 <= O05_LIMITS.tileTriangles)) {
    throw new Error('--trim-tail vyžaduje <x>/<z>:<počet>, --measured-lod0 a --measured-lod1; měření musí překročit 2 000 tris.');
  }
  return { tile, count, measuredLod0, measuredLod1 };
})();
// Dočasné sloty kandidátů (nevydávají se), mimo bloky oddílů; každá dlaždice vlastní tisícovka.
const TEMP_SLOT = 1;
const worldDir = join(root, 'public/data/world');
const terrainBytes = await readFile(join(root, 'public/data/terrain.bin'));
const terrain = decodeTerrain(terrainBytes);
const terrainSha = hash(terrainBytes);
const boundaryBytes = await readFile(boundaryPath);
const boundarySha = hash(boundaryBytes);
if (boundarySha !== O05_BOUNDARY_SHA256) {
  throw new Error(`SHA-256 hranice Prahy 9 nesouhlasí: ${boundarySha} (očekáváno ${O05_BOUNDARY_SHA256}).`);
}
const district = JSON.parse(boundaryBytes.toString('utf8'));
const features = district.features?.filter(f => Number(f.properties?.kod_mc) === 500216) ?? [];
if (features.length !== 1) throw new Error('Geoportál musí vrátit právě jeden polygon kod_mc=500216.');
function localGeometry(g) {
  const projectRing = ring => ring.map(([lon, lat]) => toLocal(lat, lon));
  return g.type === 'Polygon' ? { ...g, coordinates: g.coordinates.map(projectRing) }
    : g.type === 'MultiPolygon' ? { ...g, coordinates: g.coordinates.map(poly => poly.map(projectRing)) }
      : (() => { throw new Error('Neplatná geometrie hranice Prahy 9.'); })();
}
const polygon = localGeometry(features[0].geometry);

function footprintWithSheetMargin(rec) {
  const points = [];
  for (let i = 0; i < rec.p.length; i += 2) {
    points.push(wgsToKrovak(...toLatLon(rec.p[i], rec.p[i + 1])));
  }
  return [Math.min(...points.map(p => p[0])) - SHEET_MARGIN_M,
    Math.min(...points.map(p => p[1])) - SHEET_MARGIN_M,
    Math.max(...points.map(p => p[0])) + SHEET_MARGIN_M,
    Math.max(...points.map(p => p[1])) + SHEET_MARGIN_M];
}

const { createServer } = await import('vite');
const vite = await createServer({ root, configFile: false, envFile: false,
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const reportRows = [], eligible = [], perTile = [], sourceRows = new Map();
const crossTileClaims = new Map();
let chosen = [], blocked = new Map(), triangles = new Map();
let triangleEstimateBeforeTrim = new Map(), trimmedAfterMeasurement = [];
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

  for (const [tileIndex, tile] of O05_TILES.entries()) {
    const tileName = tileFile(...tile), label = `${tile[0]}/${tile[1]}`;
    const batch = { tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) };
    const worldTile = decodeTile(await readFile(join(worldDir, tileName)));
    const scoped = worldTile.buildings.map(rec => ({ rec, center: envelopeCenter(rec.p) }))
      .filter(row => pointInDistrict(row.center, polygon)).sort((a, b) => a.rec.id - b.rec.id);
    // Více obrysů se stejným OSM ID (díly budovy) potřebuje doložené dílování; bez něj zůstávají na náhradě.
    const idCount = new Map();
    for (const rec of worldTile.buildings) idCount.set(rec.id, (idCount.get(rec.id) ?? 0) + 1);
    const temp = i => TEMP_SLOT + tileIndex * 1000 + i;
    const { sources, objects } = await readBuildingSheets(raw, batch, terrain.waterLevelAsl);
    for (const s of sources) sourceRows.set(s.sheet, s);
    const sourceExtents = sources.map(source => buildingSheetExtent(source.sheet));
    const coveredSlots = new Set(scoped.flatMap(({ rec }, i) =>
      withinSheetUnion(footprintWithSheetMargin(rec), sourceExtents) ? [temp(i)] : []));
    const tempSelection = scoped.map(({ rec }, i) => ({ slot: temp(i), id: rec.id }))
      .filter(row => idCount.get(row.id) === 1 && coveredSlots.has(row.slot));
    const wallRejectedSlots = new Set(tempSelection.filter(row => O05_WALL_REJECTIONS.has(row.id)).map(row => row.slot));
    const { rows: matches, outlineCount } = tempSelection.length
      ? matchBuildingWindow(worldDir, batch, objects, tempSelection) : { rows: [], outlineCount: 0 };
    perTile.push({ tile: label, osmInTile: worldTile.buildings.length, osmInDistrict: scoped.length,
      uniqueBuildings: new Set(scoped.map(row => row.rec.id)).size, competitors: outlineCount });
    const accepted = acceptedObjects(matches, objects)
      .filter(object => coveredSlots.has(object.slot) && !wallRejectedSlots.has(object.slot));
    for (const object of accepted) crossTileClaims.set(object.id,
      [...(crossTileClaims.get(object.id) ?? []), object.slot]);
    const bySlot = new Map(accepted.map(o => [o.slot, o]));
    const matchBySlot = new Map(matches.map(r => [r.slot, r]));

    // Nezávislý nárok na stejný ID_BUD bez deklarovaných dílů nelze vydat.
    const owners = new Map();
    for (const object of accepted) owners.set(object.id, [...(owners.get(object.id) ?? []), object.slot]);
    for (const [iprId, slots] of owners) if (slots.length > 1) for (const slot of slots) {
      const row = matchBySlot.get(slot);
      row.status = 'ambiguous';
      row.reason = `Dvojí nárok na IPR ${iprId}; bez doloženého dílování.`;
      bySlot.delete(slot);
    }

    const lodTile = lod.tiles.find(t => t.tx === tile[0] && t.tz === tile[1]);
    for (const [i, { rec }] of scoped.entries()) {
      const slot = temp(i), match = matchBySlot.get(slot), object = bySlot.get(slot);
      const best = match?.candidates?.[0];
      const baseRow = { osmId: rec.id, iprId: best?.id ?? '', tile: label, iou: best?.iou ?? '',
        offsetM: best?.offset ?? '', margin: best && match.candidates[1] ? best.iou - match.candidates[1].iou : '',
        result: 'náhradní geometrie', reason: '', eaveM: '', facade: '', lod1: '',
        roofAreaM2: 0, binGzipBytes: 0, deltaLod0: 0, deltaLod1: 0, renderedDelta: 0, benefitPerCost: 0, slot };
      const skip = reason => { baseRow.reason = reason; reportRows.push(baseRow); };
      if (idCount.get(rec.id) > 1) { skip(`Díly budovy: ${idCount.get(rec.id)} obrysy se stejným OSM ID bez doloženého dílování.`); continue; }
      if (!coveredSlots.has(slot)) { skip('mimo definované listy IPR (půdorys s lemem 100 m).'); continue; }
      if (O05_WALL_REJECTIONS.has(rec.id) && match?.status === 'accepted') {
        skip(O05_WALL_REJECTIONS.get(rec.id)); continue;
      }
      if (match?.status !== 'accepted') { skip(match?.reason ?? 'V inventuře chybí výsledek párování.'); continue; }
      if (!object) { skip(match?.reason ?? 'Neplatná nosná geometrie nebo dvojí nárok.'); continue; }
      if (isHiddenBuilding(rec)) { skip('Dům nahrazuje vlastní model památky.'); continue; }

      const ground = Array.from({ length: rec.p.length / 2 }, (_, j) => sampleHeight(terrain, rec.p[2 * j], rec.p[2 * j + 1]));
      const base = Math.min(...ground), top = Math.max(...ground) + rec.h;
      let roof;
      try { roof = fitIprRoof(rec, object.faces, base); } catch (e) { skip(`fitIprRoof: ${e.message}`); continue; }
      if (!roof) {
        const minRoofY = Math.min(...object.faces.filter(f => f.kind === 1).flatMap(f => f.points.map(p => p[1])));
        skip(minRoofY < base + IPR_LOW_EAVE ? `IPR_LOW_EAVE (${(minRoofY - base).toFixed(2)} m < ${IPR_LOW_EAVE} m).`
          : 'fitIprRoof odmítl nosnou geometrii.');
        continue;
      }

      // IPR3 -> kvantování do dm/Float32 -> fit znovu, stejně jako po načtení ve workeru.
      const candidate = { ...object, slot };
      let decodedFaces, quantizedRoof;
      try {
        const encoded = encodeBuildingTiles([candidate], { borders: new Map(), compactAbove: 16 * 1024 });
        if (encoded.length !== 1 || encoded[0].file !== tileName) {
          skip(`Přesah střechy mimo dlaždici ${label}; chybí schválený důkaz hranice.`); continue;
        }
        baseRow.binGzipBytes = gzipSync(packIprFile(encoded[0].bytes), { level: 9 }).length;
        if (baseRow.binGzipBytes > O05_LIMITS.binGzip) {
          skip(`Samostatný IPRZ BIN překračuje 16 KiB (${baseRow.binGzipBytes} B gzip).`); continue;
        }
        decodedFaces = decodeIprTile(Uint8Array.from(encoded[0].bytes).buffer, ...tile).get(slot);
        quantizedRoof = fitIprRoof(rec, decodedFaces, base);
      } catch (e) { skip(`Kvantování/obal IPRZ: ${e.message}`); continue; }
      if (!quantizedRoof) { skip('fitIprRoof selhal po kvantování IPR3.'); continue; }
      const plain = iprPlainFacade(quantizedRoof.eave, base);
      const placed = { rec, base, top, iprRoof: quantizedRoof };
      const inLod = lodTile?.buildings.some(b => b.id === rec.id) ?? false;
      let lodMode = inLod ? 'výměna LOD1' : '';
      if (!inLod) {
        const added = lodTile && iprLodAdditions(lodTile, worldTile.buildings, new Map([[rec.id, placed]]), lodIds);
        if (!added?.some(b => b.b.id === rec.id)) {
          const why = rec.minH ? 'min_height' : rec.holes?.length ? 'otvory půdorysu'
            : isChurchBuilding(rec) ? 'kostelní geometrie' : !lodTile ? 'chybí dlaždice LOD1'
              : [...rec.p].some((v, j) => j % 2 === 0 ? Math.floor(v / TILE_SIZE) !== tile[0] : Math.floor(v / TILE_SIZE) !== tile[1])
                ? 'obrys přesahuje dlaždici LOD1' : lodIds.has(rec.id) ? 'ID již patří jinému LOD1 obrysu' : 'pravidlo doplnění LOD1';
          skip(`LOD1: ${why}.`); continue;
        }
        lodMode = 'doplnění LOD1';
      }

      // Měřený přírůstek obou sítí (stav při současném přechodu LOD0/LOD1).
      const nearBase = buildTileGeometry([{ rec, base, top }], isHiddenBuilding);
      const nearIpr = buildTileGeometry([placed], isHiddenBuilding);
      const nearDelta = ((nearIpr?.index?.length ?? 0) - (nearBase?.index?.length ?? 0)) / 3;
      const lodRow = lodTile?.buildings.find(b => b.id === rec.id) ?? rec;
      const farBase = buildLodGeometry([{ b: lodRow, base, tx: tile[0], tz: tile[1] }], undefined, true);
      const farIpr = buildLodGeometry([{ b: lodRow, base, tx: tile[0], tz: tile[1] }], undefined, true, new Map([[rec.id, placed]]));
      const farDelta = ((farIpr?.index?.length ?? 0) - (farBase?.index?.length ?? 0)) / 3;
      const triangleDelta = Math.max(0, nearDelta, farDelta);
      const areaM2 = multiArea(buildingFootprint(rec));
      const benefit = benefitPerCost({ areaM2, gzipBytes: baseRow.binGzipBytes, cameraTriangles: triangleDelta });
      Object.assign(baseRow, { eaveM: quantizedRoof.eave - base,
        facade: plain ? 'holá pod IPR_MIN_EAVE' : 'běžná', lod1: lodMode,
        roofAreaM2: areaM2, deltaLod0: nearDelta, deltaLod1: farDelta,
        renderedDelta: triangleDelta, benefitPerCost: benefit,
        reason: `Jednoznačná shoda; fitIprRoof zdroj i IPR3; mez holé fasády IPR_MIN_EAVE ${IPR_MIN_EAVE} m; ${lodMode}; ${plain ? 'holá fasáda pod IPR_MIN_EAVE' : 'běžná fasáda'}; původní OSM kolize a průchody zachovány.` });
      eligible.push({ key: slot, tile, row: baseRow, object: candidate, osmId: rec.id, benefitPerCost: benefit, areaM2,
        binGzipBytes: baseRow.binGzipBytes, cameraTriangles: triangleDelta,
        lod0Triangles: nearDelta, lod1Triangles: farDelta });
      reportRows.push(baseRow);
    }
  }

  // Jeden ID_BUD nesmí být nárokován dvěma OSM obrysy napříč oddílem.
  const disputedSlots = new Set();
  for (const [iprId, slots] of crossTileClaims) if (slots.length > 1) {
    for (const slot of slots) disputedSlots.add(slot);
    for (const row of reportRows) if (slots.includes(row.slot)) {
      row.reason = `Dvojí nárok na IPR ${iprId} v oddílu p9-05; bez doloženého dílování.`;
    }
  }
  if (disputedSlots.size) {
    for (let i = eligible.length - 1; i >= 0; i--) if (disputedSlots.has(eligible[i].key)) eligible.splice(i, 1);
  }

  // Přesná velikost všech BIN a oddílu (manifest + vazby) pro zkušební výběr se skutečnými sloty.
  function measure(trial) {
    const objects = trial.map(entry => ({ ...entry.object, slot: entry.slot }));
    const files = encodeBuildingTiles(objects, { borders: new Map(), compactAbove: 16 * 1024 });
    const expected = new Set(trial.map(entry => tileFile(...entry.tile)));
    if (files.length !== expected.size || files.some(f => !expected.has(f.file))) return { reason: 'přesah dlaždice' };
    const tiles = new Map();
    let partGzip = 0;
    for (const file of files) {
      const binGzip = gzipSync(packIprFile(file.bytes), { level: 9 }).length;
      tiles.set(file.file, { binGzip, fragments: 0 }); // Bez dokladu hranice se IPRB fragmenty nevydávají.
      partGzip += binGzip;
    }
    const manifest = { version: TILE_VERSION, attribution: ATTRIBUTION, license: LICENSE, horizontalEpsg: 5514,
      verticalEpsg: 5705, waterLevelAsl: terrain.waterLevelAsl, terrainSha256: terrainSha,
      converter: '0123456789abcdef'.repeat(4),
      objects: objects.map(o => ({ slot: o.slot, id: o.id, dates: o.dates })),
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
  ({ selected: chosen, blocked, triangles } = selectAcrossTiles(eligible, measure));
  triangleEstimateBeforeTrim = new Map(triangles);
  if (trimTail) {
    const trimmed = trimLast(chosen, trimTail.tile, trimTail.count);
    if (!trimmed.removed.length) throw new Error('Měření překročilo limit, ale nebylo možné odebrat střechy z konce pořadí.');
    trimmedAfterMeasurement = trimmed.removed;
    chosen = trimmed.selected;
    triangles = new Map();
    for (const entry of chosen) {
      const tile = `${entry.tile[0]}/${entry.tile[1]}`;
      const sums = triangles.get(tile) ?? { lod0: 0, lod1: 0 };
      sums.lod0 += entry.lod0Triangles;
      sums.lod1 += entry.lod1Triangles;
      triangles.set(tile, sums);
    }
    for (const sums of triangles.values()) sums.max = Math.max(sums.lod0, sums.lod1);
  }
  const trimmedKeys = new Set(trimmedAfterMeasurement.map(entry => entry.key));
  const measuredLimitReason = trimTail && `Celodlaždicové měření ${trimTail.tile.join('/')} ` +
    `(ΔLOD0 ${trimTail.measuredLod0}, ΔLOD1 ${trimTail.measuredLod1}) překročilo limit 2 000 tris; ` +
    'střecha odebrána z konce pořadí.';
  for (const row of reportRows) {
    const selection = chosen.find(c => c.key === row.slot);
    if (selection) { row.result = 'vydat'; row.finalSlot = selection.slot; }
    else if (trimmedKeys.has(row.slot)) { row.reason = measuredLimitReason; }
    else if (eligible.some(e => e.key === row.slot)) {
      row.reason = `Jednoznačná shoda, ale nevešla se podle přínosu/ceny: ${blocked.get(row.slot) ?? 'nižší pořadí při vyčerpání limitu'}.`;
    }
  }

  if (process.argv.includes('--write-batch')) {
    if (!chosen.length) throw new Error('Není žádná shoda k vydání; dávku nelze vytvořit.');
    for (const tile of O05_TILES) {
      const rows = chosen.filter(c => c.tile === tile);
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
reportRows.sort((a, b) => a.osmId - b.osmId);
await mkdir(out, { recursive: true });
const tsv = ['OSM ID\tIPR ID\tdlaždice\tvýsledek\tIoU\todstup [m]\tnáskok IoU\tokap [m]\tfasáda\tLOD1\tBIN gzip [B]\tΔLOD0\tΔLOD1\tmax Δ\tpřínos/cena\tdůvod', ...reportRows
  .map(r => [r.osmId, r.iprId, r.tile, r.result, r.iou, r.offsetM, r.margin, r.eaveM, r.facade, r.lod1,
    r.binGzipBytes, r.deltaLod0, r.deltaLod1, r.renderedDelta, r.benefitPerCost, r.reason]
    .map(v => String(v ?? '').replace(/[\t\r\n]/g, ' ')).join('\t'))].join('\n') + '\n';
await writeFile(join(out, 'inventura.tsv'), tsv);
const countBy = (rows, key) => Object.fromEntries([...new Set(rows.map(r => r[key]))].sort().map(k => [k, rows.filter(r => r[key] === k).length]));
const selected = chosen.map(({ slot, osmId, row, tile, areaM2, binGzipBytes, cameraTriangles, lod0Triangles, lod1Triangles, benefitPerCost: b }) =>
  ({ slot, tile: `${tile[0]}/${tile[1]}`, id: osmId, iprId: row.iprId, areaM2, binGzipBytes,
    deltaLod0: lod0Triangles, deltaLod1: lod1Triangles, cameraTriangles, benefitPerCost: b }));
const trimmed = trimmedAfterMeasurement.map(({ slot, osmId, row, tile, lod0Triangles, lod1Triangles }) =>
  ({ slot, tile: `${tile[0]}/${tile[1]}`, id: osmId, iprId: row.iprId,
    deltaLod0: lod0Triangles, deltaLod1: lod1Triangles }));
const audit = { part, tiles: perTile, firstSlot: O05_FIRST_SLOT, sourceBoundarySha256: boundarySha,
  expectedBoundarySha256: O05_BOUNDARY_SHA256,
  sourceSheets: sources, matchCounts: countBy(reportRows, 'reason'),
  ...(trimTail && { measurementBeforeTrim: { tile: trimTail.tile.join('/'),
    deltaLod0: trimTail.measuredLod0, deltaLod1: trimTail.measuredLod1 },
  triangleEstimateBeforeTrim: Object.fromEntries(triangleEstimateBeforeTrim), trimmedAfterMeasurement: trimmed }),
  triangleEstimate: Object.fromEntries(triangles), selected, candidateRows: reportRows };
await writeFile(join(out, 'audit.json'), JSON.stringify(audit, null, 2) + '\n');
console.log(JSON.stringify({ part, tiles: perTile, selected: chosen.length,
  slots: chosen.length ? [chosen[0].slot, chosen.at(-1).slot] : [],
  perTile: Object.fromEntries(O05_TILES.map(t => [`${t[0]}/${t[1]}`, chosen.filter(c => c.tile === t).length])),
  triangleEstimate: Object.fromEntries(triangles),
  counts: Object.fromEntries(O05_TILES.map(t => {
    const label = `${t[0]}/${t[1]}`;
    return [label, countBy(reportRows.filter(r => r.tile === label).map(r => ({ result: r.result === 'vydat' ? 'vydat' : 'náhradní geometrie' })), 'result')];
  })) }, null, 2));
