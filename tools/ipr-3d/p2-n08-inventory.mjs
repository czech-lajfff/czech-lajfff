// Hromadná inventura N08, pouze offline. Datový podklad IPR: CC BY 4.0.
// Obrysy OSM: © přispěvatelé OpenStreetMap, ODbL 1.0.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
import { toLocal } from '../lib/proj.mjs';
import { keepReleased, levelEstimate, levelSums, levelsFit } from './p2-variant-b.mjs';
import {
  benefitPerCost, envelopeCenter, MAX_CAMERA_TRIANGLES, MAX_OBJECTS, MAX_SECTION_GZIP,
  MAX_TILE_GZIP, pointInDistrict, rankByBenefit, SECTION, SLOT_START, slotForIndex, TILE,
} from './p2-n08-rules.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const arg = key => process.argv.find(v => v.startsWith(`--${key}=`))?.slice(key.length + 3);
const raw = rawDirectory(arg('raw'));
const boundaryPath = resolve(arg('boundary') ?? join(process.env.HOME ?? '/home/user', 'vysledek/N08/praha2.geojson'));
const out = resolve(arg('out') ?? join(process.env.HOME ?? '/home/user', 'vysledek/N08'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value) + '\n';
const tile = TILE, tileName = tileFile(...tile), part = SECTION;
const bounds = [400, 1900, 1100, 2600]; // 100 m lem pro soutěž sousedních obrysů
const batch = { tile, bounds, sheets: ['56-2', '57-2'] };
const worldDir = join(root, 'public/data/world');
const targetPath = join(worldDir, tileName);
const terrainBytes = await readFile(join(root, 'public/data/terrain.bin'));
const terrain = decodeTerrain(terrainBytes);
const targetWorldBytes = await readFile(targetPath);
const worldTile = decodeTile(targetWorldBytes);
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
const tempSelection = scoped.map(({ rec }, i) => ({ slot: 60000 + i, id: rec.id }));
const { sources, objects } = await readBuildingSheets(raw, batch, terrain.waterLevelAsl);
const { rows: matches, outlineCount } = matchBuildingWindow(worldDir, batch, objects, tempSelection);
const accepted = acceptedObjects(matches, objects);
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

const { createServer } = await import('vite');
const vite = await createServer({ root, configFile: false, envFile: false,
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
let chosen = [], reportRows = [];
try {
  const [{ fitIprRoof }, { sampleHeight }, { buildTileGeometry, buildLodGeometry },
    { IPR_LOW_EAVE, iprPlainFacade }, { iprLodAdditions, lodBuildingIds },
    { isChurchBuilding, isHiddenBuilding }] = await Promise.all([
    vite.ssrLoadModule('/src/world/iprRoof.ts'), vite.ssrLoadModule('/src/world/heightfield.ts'),
    vite.ssrLoadModule('/src/world/buildingGeometry.ts'), vite.ssrLoadModule('/src/world/facade.ts'),
    vite.ssrLoadModule('/src/world/iprLodAdditions.ts'), vite.ssrLoadModule('/src/world/landmarkRules.ts'),
  ]);
  const lod = decodeLod(await readFile(join(worldDir, 'lod.bin')));
  const lodTile = lod.tiles.find(t => t.tx === tile[0] && t.tz === tile[1]);
  const lodIds = lodBuildingIds(lod);
  const eligible = [];

  for (const [i, { rec }] of scoped.entries()) {
    const slot = 60000 + i, match = matchBySlot.get(slot), object = bySlot.get(slot);
    const best = match?.candidates?.[0];
    const baseRow = { osmId: rec.id, iprId: best?.id ?? '', tile: `${tile[0]}/${tile[1]}`, iou: best?.iou ?? '',
      offsetM: best?.offset ?? '', margin: best && match.candidates[1] ? best.iou - match.candidates[1].iou : '',
      result: 'náhradní geometrie', reason: '', eaveM: '', facade: '', lod1: '',
      roofAreaM2: 0, binGzipBytes: 0, renderedDelta: 0, benefitPerCost: 0, slot };
    if (match?.status !== 'accepted') {
      baseRow.reason = match?.reason ?? 'V inventuře chybí výsledek párování.';
      reportRows.push(baseRow); continue;
    }
    if (!object) {
      baseRow.reason = match?.reason ?? 'Neplatná nosná geometrie nebo dvojí nárok.';
      reportRows.push(baseRow); continue;
    }
    if (isHiddenBuilding(rec)) {
      baseRow.reason = 'Dům nahrazuje vlastní model památky.';
      reportRows.push(baseRow); continue;
    }

    const ground = Array.from({ length: rec.p.length / 2 }, (_, j) => sampleHeight(terrain, rec.p[2*j], rec.p[2*j+1]));
    const base = Math.min(...ground), max = Math.max(...ground), top = max + rec.h;
    let roof;
    try { roof = fitIprRoof(rec, object.faces, base); } catch (e) {
      baseRow.reason = `fitIprRoof: ${e.message}`; reportRows.push(baseRow); continue;
    }
    if (!roof) {
      const minRoofY = Math.min(...object.faces.filter(f => f.kind === 1).flatMap(f => f.points.map(p => p[1])));
      baseRow.reason = minRoofY < base + IPR_LOW_EAVE ? `IPR_LOW_EAVE (${(minRoofY-base).toFixed(2)} m < ${IPR_LOW_EAVE} m).`
        : 'fitIprRoof odmítl nosnou geometrii.';
      reportRows.push(baseRow); continue;
    }

    // IPR3 -> kvantování do dm/Float32 -> fit znovu, stejně jako po načtení v workeru.
    const candidate = { ...object, slot };
    let encoded, packed, decodedFaces, quantizedRoof;
    try {
      encoded = encodeBuildingTiles([candidate], { borders: new Map(), compactAbove: 16 * 1024 });
      if (encoded.length !== 1 || encoded[0].file !== tileName) {
        baseRow.reason = `Přesah střechy mimo dlaždici ${tile[0]}/${tile[1]}; chybí schválený důkaz hranice.`;
        reportRows.push(baseRow); continue;
      }
      packed = packIprFile(encoded[0].bytes);
      baseRow.binGzipBytes = gzipSync(packed, { level: 9 }).length;
      if (baseRow.binGzipBytes > MAX_TILE_GZIP) {
        baseRow.reason = `Samostatný IPRZ BIN překračuje 16 KiB (${baseRow.binGzipBytes} B gzip).`;
        reportRows.push(baseRow); continue;
      }
      decodedFaces = decodeIprTile(Uint8Array.from(encoded[0].bytes).buffer, ...tile).get(slot);
      quantizedRoof = fitIprRoof(rec, decodedFaces, base);
    } catch (e) {
      baseRow.reason = `Kvantování/obal IPRZ: ${e.message}`; reportRows.push(baseRow); continue;
    }
    if (!quantizedRoof) {
      baseRow.reason = 'fitIprRoof selhal po kvantování IPR3.';
      reportRows.push(baseRow); continue;
    }
    const plain = iprPlainFacade(quantizedRoof.eave, base);
    // IPR mění pouze vykreslení: původní záznam OSM zůstává jediným zdrojem
    // kolizí, průchodů, říms a pochozích střech, jak vyžaduje řetězec D187.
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
        baseRow.reason = `LOD1: ${why}.`; reportRows.push(baseRow); continue;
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
    const triangleDelta = Math.max(0, nearDelta + farDelta);
    const areaM2 = multiArea(buildingFootprint(rec));
    const benefit = benefitPerCost({ areaM2, gzipBytes: baseRow.binGzipBytes, cameraTriangles: triangleDelta });
    Object.assign(baseRow, { eaveM: quantizedRoof.eave - base,
      facade: plain ? 'holá pod IPR_MIN_EAVE' : 'běžná', lod1: lodMode,
      roofAreaM2: areaM2, renderedDelta: triangleDelta, nearDelta, farDelta, benefitPerCost: benefit,
      reason: `Jednoznačná shoda; fitIprRoof zdroj i IPR3; ${lodMode}; ${plain ? 'holá fasáda' : 'běžná fasáda'}; původní OSM kolize a průchody zachovány.` });
    eligible.push({ row: baseRow, object: candidate, benefitPerCost: benefit, areaM2, binGzipBytes: baseRow.binGzipBytes,
      cameraTriangles: triangleDelta, nearTriangles: nearDelta, farTriangles: farDelta, date: object.dates });
    reportRows.push(baseRow);
  }

  // Plocha střechy na cenu = m² / max(BIN/16 KiB, tris/2 000, záznamů/128).
  // --doplnit: vydaná dávka zůstává se svými sloty (souvislý blok od SLOT_START), výběr ji doplní podle varianty B.
  const batchFile = join(root, `tools/ipr-3d/batches/t_${tile[0]}_${tile[1]}.json`);
  const kept = process.argv.includes('--doplnit') ? keepReleased(JSON.parse(readFileSync(batchFile, 'utf8')).buildings, eligible,
    (entry, b) => entry.row.osmId === b.id && entry.row.iprId === b.iprId) : [];
  kept.forEach((entry, i) => { if (entry.slot !== slotForIndex(i)) throw new Error(`Vydaný slot ${entry.slot} není v pořadí bloku.`); });
  const ranked = rankByBenefit(eligible).filter(entry => !kept.some(k => k.row === entry.row));
  const selected = [...kept], budgetBlocked = new Map();
  const terrainSha = hash(terrainBytes);
  function exactSectionSize(entries) {
    const objects = entries.map((entry, i) => ({ ...entry.object, slot: slotForIndex(i) }));
    const files = encodeBuildingTiles(objects, { borders: new Map(), compactAbove: 16 * 1024 });
    if (files.length !== 1 || files[0].file !== tileName) return { reason: 'přesah dlaždice' };
    const file = files[0], packed = packIprFile(file.bytes), binGzip = gzipSync(packed, { level: 9 }).length;
    const rows = entries.map((entry, i) => ({ slot: slotForIndex(i), id: entry.row.osmId, iprId: entry.row.iprId }));
    const manifest = { version: TILE_VERSION, attribution: ATTRIBUTION, license: LICENSE, horizontalEpsg: 5514,
      verticalEpsg: 5705, waterLevelAsl: terrain.waterLevelAsl, terrainSha256: terrainSha,
      converter: 'e292f86dce5e26836ca2660a2255f1d2a7645805855f5bf546ab5a26bc9035ff',
      objects: objects.map(o => ({ slot: o.slot, id: o.id, dates: o.dates })),
      tiles: [{ file: file.file, slots: file.slots, vertices: file.vertices, triangles: file.triangles,
        bytes: file.bytes.length, sha256: hash(file.bytes),
        ...(file.preciseXZUnitsPerMeter ? { preciseXZUnitsPerMeter: file.preciseXZUnitsPerMeter } : {}),
        ...(file.cornerXZUnitsPerMeter ? { cornerXZUnitsPerMeter: file.cornerXZUnitsPerMeter } : {}) }],
    };
    const links = { version: 1, license: 'ODbL 1.0', attribution: '© přispěvatelé OpenStreetMap',
      sources: { [`world/${tileName}`]: hash(targetWorldBytes) },
      buildings: rows.map(({ slot, id }) => ({ slot, id })), bridges: [] };
    const partGzip = binGzip + gzipSync(Buffer.from(json(manifest)), { level: 9 }).length +
      gzipSync(Buffer.from(json(links)), { level: 9 }).length;
    return { binGzip, partGzip, triangles: file.triangles, vertices: file.vertices, encoded: files };
  }
  for (const entry of ranked) {
    if (selected.length >= MAX_OBJECTS) { budgetBlocked.set(entry.row.slot, 'limit 128 objektů'); continue; }
    const trial = [...selected, entry];
    // Varianta B: mez platí pro LOD0 a LOD1 zvlášť.
    const levels = levelSums(trial), tris = levelEstimate(levels);
    if (!levelsFit(levels, MAX_CAMERA_TRIANGLES)) {
      budgetBlocked.set(entry.row.slot, `limit +2 000 tris (odhad ${tris}: LOD0 ${levels.near}, LOD1 ${levels.far})`); continue;
    }
    let size;
    try { size = exactSectionSize(trial); } catch (e) {
      budgetBlocked.set(entry.row.slot, `BIN/oddíl po přidání: ${e.message}`); continue;
    }
    if (size.reason) { budgetBlocked.set(entry.row.slot, size.reason); continue; }
    if (size.binGzip > MAX_TILE_GZIP) { budgetBlocked.set(entry.row.slot, `limit BIN 16 KiB (${size.binGzip} B)`); continue; }
    if (size.partGzip > MAX_SECTION_GZIP) { budgetBlocked.set(entry.row.slot, `limit oddílu ${SECTION} 48 KiB (${size.partGzip} B)`); continue; }
    selected.push(entry);
  }
  chosen = selected.map((entry, i) => ({ slot: slotForIndex(i), id: entry.row.osmId, iprId: entry.row.iprId,
    entry, sourceSlot: entry.row.slot }));
  for (const row of reportRows) {
    const selection = chosen.find(c => c.sourceSlot === row.slot);
    if (selection) { row.result = 'vydat'; row.finalSlot = selection.slot; }
    else if (eligible.some(e => e.row.slot === row.slot)) {
      row.reason = `Jednoznačná shoda, ale nevešla se podle přínosu/ceny: ${budgetBlocked.get(row.slot) ?? 'nižší pořadí při vyčerpání limitu'}.`;
    }
  }

  if (process.argv.includes('--write-batch')) {
    if (!chosen.length) throw new Error('Není žádná shoda k vydání; dávku nelze vytvořit.');
    await writeFile(batchFile, JSON.stringify({ ...batch, buildings: chosen.map(({ slot, id, iprId }) => ({ slot, id, iprId })) }, null, 2) + '\n');
  }
} finally {
  await vite.close();
}

for (const row of reportRows) {
  if (row.result !== 'vydat') row.result = 'náhradní geometrie';
}
const sourceRows = [];
for (const source of sources) {
  const digest = await fileDigest(join(raw, source.file));
  sourceRows.push({ sheet: source.sheet, file: source.file, bytes: digest.bytes, sha256: digest.sha256, url: source.url });
}
await mkdir(out, { recursive: true });
const tsv = ['OSM ID\tIPR ID\tdlaždice\tvýsledek\tdůvod', ...reportRows.sort((a,b)=>a.osmId-b.osmId)
  .map(r => [r.osmId, r.iprId, r.tile, r.result, r.reason].map(v => String(v ?? '').replace(/[\t\r\n]/g, ' ')).join('\t'))].join('\n') + '\n';
await writeFile(join(out, 'inventura.tsv'), tsv);
const countBy = key => Object.fromEntries([...new Set(reportRows.map(r => r[key]))].sort().map(k => [k, reportRows.filter(r => r[key] === k).length]));
  const audit = { tile: tileName, part, slotRange: [SLOT_START, SLOT_START + MAX_OBJECTS - 1],
  sourceBoundarySha256: hash(await readFile(boundaryPath)), sourceSheets: sourceRows,
  osmInTile: worldTile.buildings.length, scopedBuildings: scoped.length, competitorOutlines: outlineCount,
  matchCounts: countBy('reason'), selected: chosen.map(({ slot, id, iprId, entry }) => ({ slot, id, iprId,
    areaM2: entry.areaM2, binGzipBytes: entry.binGzipBytes, cameraTriangles: entry.cameraTriangles,
    nearTriangles: entry.nearTriangles, farTriangles: entry.farTriangles, benefitPerCost: entry.benefitPerCost, kept: !!entry.kept })),
  triangleLevels: levelSums(chosen.map(c => c.entry)),
  candidateRows: reportRows.sort((a,b)=>a.osmId-b.osmId) };
await writeFile(join(out, 'audit.json'), JSON.stringify(audit, null, 2) + '\n');
console.log(JSON.stringify({ tile: tileName, part, osmInTile: worldTile.buildings.length, scopedBuildings: scoped.length,
  competitors: outlineCount, selected: chosen.length, selectedOsmIds: chosen.map(c=>c.id), triangleLevels: audit.triangleLevels,
  counts: countBy('result') }, null, 2));
