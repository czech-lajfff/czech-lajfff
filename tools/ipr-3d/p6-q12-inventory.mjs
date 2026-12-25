// Hromadná inventura Q12 (čtyři dlaždice Prahy 6; oddíl p6-12), pouze offline.
// Datový podklad IPR: CC BY 4.0. Obrysy OSM: © přispěvatelé OpenStreetMap, ODbL 1.0.
// Řetězec odpovídá N12: IoU, odstup, náskok, jednoznačnost ID_BUD, fitIprRoof zdroje i IPR3,
// fasáda a LOD1. Cena geometrie počítá max(ΔLOD0, ΔLOD1), nikoli jejich součet.
//
// node tools/ipr-3d/p6-q12-inventory.mjs --raw=… --boundary=praha6.geojson --out=… [--write-batch]
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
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
import { assignSlots, envelopeCoveredBySheets, LOD1_MARGIN, Q12_FIRST_SLOT, Q12_LIMITS, Q12_TILES,
  selectAcrossTiles, sheetsFor, tileWindow } from './p6-q12-rules.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const arg = key => process.argv.find(v => v.startsWith(`--${key}=`))?.slice(key.length + 3);
const raw = rawDirectory(arg('raw'));
const boundaryPath = resolve(arg('boundary') ?? 'praha6.geojson');
const out = resolve(arg('out') ?? 'test-results/p6-q12');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value) + '\n';
const part = 'p6-12';
// Dočasné sloty kandidátů (nevydávají se), mimo bloky oddílů; každá dlaždice vlastní tisícovka.
const TEMP_SLOT = 1;
const sheetExtentCache = new Map();
function readSheetEnvelope(source) {
  if (sheetExtentCache.has(source.sheet)) return sheetExtentCache.get(source.sheet);
  // Hlavička SHP obsahuje konzervativní obálku listu EPSG:5514: minX, minY, maxX, maxY.
  const shp = execFileSync('unzip', ['-p', join(raw, source.file), `${source.stem}.shp`], { maxBuffer: 128 * 1024 * 1024 });
  if (shp.length < 68) throw new Error(`Neúplná hlavička SHP listu ${source.sheet}.`);
  const bounds = [36, 44, 52, 60].map(offset => shp.readDoubleLE(offset));
  if (!bounds.every(Number.isFinite) || bounds[0] >= bounds[2] || bounds[1] >= bounds[3]) {
    throw new Error(`Neplatná obálka SHP listu ${source.sheet}.`);
  }
  sheetExtentCache.set(source.sheet, bounds);
  return bounds;
}
const worldDir = join(root, 'public/data/world');
const terrainBytes = await readFile(join(root, 'public/data/terrain.bin'));
const terrain = decodeTerrain(terrainBytes);
const terrainSha = hash(terrainBytes);
const districtCode = 500178;
const streamAllocation = JSON.parse(await readFile(join(root, 'tools/ipr-3d/p56-streams.json'), 'utf8'));
const expectedBoundarySha = streamAllocation.districts.find(d => d.districtCode === districtCode)?.boundarySha256;
const boundaryBytes = await readFile(boundaryPath);
if (!expectedBoundarySha || hash(boundaryBytes) !== expectedBoundarySha) {
  throw new Error(`SHA-256 hranice Prahy 6 neodpovídá p56-streams.json: ${hash(boundaryBytes)}.`);
}
const district = JSON.parse(boundaryBytes.toString('utf8'));
const features = district.features?.filter(f => Number(f.properties?.kod_mc) === districtCode) ?? [];
if (features.length !== 1) throw new Error(`Geoportál musí vrátit právě jeden polygon kod_mc=${districtCode}.`);
const polygon = localGeometry(features[0].geometry);
function localGeometry(g) {
  const projectRing = ring => ring.map(([lon, lat]) => toLocal(lat, lon));
  return g.type === 'Polygon' ? { ...g, coordinates: g.coordinates.map(projectRing) }
    : g.type === 'MultiPolygon' ? { ...g, coordinates: g.coordinates.map(poly => poly.map(projectRing)) }
      : (() => { throw new Error('Neplatná geometrie hranice Prahy 6.'); })();
}

const { createServer } = await import('vite');
const vite = await createServer({ root, configFile: false, envFile: false,
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const reportRows = [], eligible = [], perTile = [], sourceRows = new Map();
const crossTileClaims = new Map();
let chosen = [], blocked = new Map(), triangles = new Map();
const trimmed = new Map();
let trimEndArgument = null;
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

  for (const [tileIndex, tile] of Q12_TILES.entries()) {
    const tileName = tileFile(...tile), label = `${tile[0]}/${tile[1]}`;
    const batch = { tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) };
    const worldTile = decodeTile(await readFile(join(worldDir, tileName)));
    const scoped = worldTile.buildings.map(rec => ({ rec, center: envelopeCenter(rec.p) }))
      .filter(row => pointInDistrict(row.center, polygon)).sort((a, b) => a.rec.id - b.rec.id);
    // Více obrysů se stejným OSM ID (díly budovy) potřebuje doložené dílování; bez něj zůstávají na náhradě.
    const idCount = new Map();
    for (const rec of worldTile.buildings) idCount.set(rec.id, (idCount.get(rec.id) ?? 0) + 1);
    const temp = i => TEMP_SLOT + tileIndex * 1000 + i;
    const tempSelection = scoped.map(({ rec }, i) => ({ slot: temp(i), id: rec.id }))
      .filter(row => idCount.get(row.id) === 1);
    const { sources, objects } = await readBuildingSheets(raw, batch, terrain.waterLevelAsl);
    for (const s of sources) sourceRows.set(s.sheet, s);
    const sheetEnvelopes = sources.map(readSheetEnvelope);
    const { rows: matches, outlineCount } = tempSelection.length
      ? matchBuildingWindow(worldDir, batch, objects, tempSelection) : { rows: [], outlineCount: 0 };
    perTile.push({ tile: label, osmInTile: worldTile.buildings.length, scoped: scoped.length,
      uniqueBuildings: new Set(scoped.map(row => row.rec.id)).size, competitors: outlineCount });
    const accepted = acceptedObjects(matches, objects);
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
      const xs = Array.from({ length: rec.p.length / 2 }, (_, j) => rec.p[2 * j]);
      const zs = Array.from({ length: rec.p.length / 2 }, (_, j) => rec.p[2 * j + 1]);
      const footprintWithMargin = krovakBounds([
        Math.min(...xs) - 100, Math.min(...zs) - 100, Math.max(...xs) + 100, Math.max(...zs) + 100,
      ]);
      if (!envelopeCoveredBySheets(footprintWithMargin, sheetEnvelopes)) {
        skip('mimo definovaných listů IPR'); continue;
      }
      if (idCount.get(rec.id) > 1) { skip(`Díly budovy: ${idCount.get(rec.id)} obrysy se stejným OSM ID bez doloženého dílování.`); continue; }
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
        if (baseRow.binGzipBytes > Q12_LIMITS.binGzip) {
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
      row.reason = `Dvojí nárok na IPR ${iprId} v oddílu p6-12; bez doloženého dílování.`;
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
      tiles.set(file.file, { binGzip, fragments: 0, objects: file.slots.length }); // Bez dokladu hranice se IPRB fragmenty nevydávají.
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
  trimEndArgument = arg('trim-end') ?? null;
  if (trimEndArgument) {
    const match = /^(-?\d+)\/(-?\d+):(\d+)$/.exec(trimEndArgument);
    if (!match || !Q12_TILES.some(t => `${t[0]}/${t[1]}` === `${match[1]}/${match[2]}`) || Number(match[3]) < 1) {
      throw new Error('--trim-end musí mít tvar dlaždice:počet, například --trim-end=-9/-4:1.');
    }
    const tile = [Number(match[1]), Number(match[2])], count = Number(match[3]);
    let remaining = count;
    for (let i = chosen.length - 1; i >= 0 && remaining; i--) if (`${chosen[i].tile[0]}/${chosen[i].tile[1]}` === `${tile[0]}/${tile[1]}`) {
      const [removed] = chosen.splice(i, 1);
      trimmed.set(removed.key, `Odebráno z konce pořadí po měření celé dlaždice ${match[1]}/${match[2]}.`);
      remaining--;
    }
    if (remaining) throw new Error(`--trim-end požadoval odebrat ${count} střech, výběr obsahuje méně.`);
    chosen = assignSlots(chosen);
    const levels = new Map();
    for (const entry of chosen) {
      const key = `${entry.tile[0]}/${entry.tile[1]}`;
      const sum = levels.get(key) ?? { lod0: 0, lod1: 0 };
      sum.lod0 += entry.lod0Triangles;
      sum.lod1 += entry.lod1Triangles;
      levels.set(key, sum);
    }
    triangles = new Map([...levels].map(([key, sum]) => [key, { ...sum, max: Math.max(sum.lod0, sum.lod1) }]));
  }
  for (const row of reportRows) {
    const selection = chosen.find(c => c.key === row.slot);
    if (selection) { row.result = 'vydat'; row.finalSlot = selection.slot; }
    else if (trimmed.has(row.slot)) row.reason = trimmed.get(row.slot);
    else if (eligible.some(e => e.key === row.slot)) {
      row.reason = `Jednoznačná shoda, ale nevešla se podle přínosu/ceny: ${blocked.get(row.slot) ?? 'nižší pořadí při vyčerpání limitu'}.`;
    }
  }

  if (process.argv.includes('--write-batch')) {
    if (!chosen.length) throw new Error('Není žádná shoda k vydání; dávku nelze vytvořit.');
    for (const tile of Q12_TILES) {
      const rows = chosen.filter(c => c.tile === tile);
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
const audit = { part, tiles: perTile, firstSlot: Q12_FIRST_SLOT,
  sourceBoundarySha256: hash(boundaryBytes),
  limits: { ...Q12_LIMITS, lod1Margin: LOD1_MARGIN },
  sourceSheets: sources, trimEnd: trimEndArgument ? { argument: trimEndArgument, removed: trimmed.size } : null,
  matchCounts: countBy(reportRows, 'reason'),
  triangleEstimate: Object.fromEntries(triangles), selected, candidateRows: reportRows };
await writeFile(join(out, 'audit.json'), JSON.stringify(audit, null, 2) + '\n');
console.log(JSON.stringify({ part, tiles: perTile, selected: chosen.length,
  slots: chosen.length ? [chosen[0].slot, chosen.at(-1).slot] : [],
  perTile: Object.fromEntries(Q12_TILES.map(t => [`${t[0]}/${t[1]}`, chosen.filter(c => c.tile === t).length])),
  triangleEstimate: Object.fromEntries(Q12_TILES.map(t => {
    const label = `${t[0]}/${t[1]}`;
    return [label, triangles.get(label) ?? { lod0: 0, lod1: 0, max: 0 }];
  })),
  counts: Object.fromEntries(Q12_TILES.map(t => {
    const label = `${t[0]}/${t[1]}`;
    return [label, countBy(reportRows.filter(r => r.tile === label).map(r => ({ result: r.result === 'vydat' ? 'vydat' : 'náhradní geometrie' })), 'result')];
  })) }, null, 2));
