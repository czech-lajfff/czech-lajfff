// Hromadná offline inventura C02: Praha 13, tři přidělené dlaždice.
// IPR CC BY 4.0; obrysy a vazby OSM © přispěvatelé OpenStreetMap, ODbL 1.0.
// Postup vychází z V16/T19: IoU, odstup, náskok, jednoznačnost ID_BUD, fitIprRoof zdroje i IPR3,
// fasáda a LOD1. Společný výběr řadí kandidáty podle přínosu/ceny.
//
// node tools/ipr-3d/p13-c02-inventory.mjs --raw=/…/data-raw --boundary=…/praha13.geojson --out=… [--write-batch]
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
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
import { krovakBounds } from './projection.mjs';
import { benefitPerCost, envelopeCenter, pointInDistrict } from './p2-n05-rules.mjs';
import { P13C02_FIRST_SLOT, P13C02_LIMITS, P13C02_REJECTIONS, P13C02_TILES, selectAcrossTiles, sheetsFor, tileWindow } from './p13-c02-rules.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const arg = key => process.argv.find(v => v.startsWith(`--${key}=`))?.slice(key.length + 3);
const raw = rawDirectory(arg('raw'));
const boundaryPath = resolve(arg('boundary') ?? 'praha13.geojson');
const out = resolve(arg('out') ?? 'test-results/p13-c02');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value) + '\n';
const part = 'p13-02';
const DISTRICT_CODE = 539694;
const BOUNDARY_SHA256 = 'e2633facb41225bfe5b760edf6640793dabb778ccaf3536cbb3148b6843ea6f7';
// Dočasné identifikátory inventury nejsou sloty vydané dávky.
const TEMP_SLOT = 40_000;
const worldDir = join(root, 'public/data/world');
const terrainBytes = await readFile(join(root, 'public/data/terrain.bin'));
const terrain = decodeTerrain(terrainBytes);
const terrainSha = hash(terrainBytes);
const boundaryBytes = await readFile(boundaryPath);
if (hash(boundaryBytes) !== BOUNDARY_SHA256) throw new Error('SHA-256 hranice Prahy 13 neodpovídá bbox-streams.json.');
const boundary = JSON.parse(boundaryBytes.toString('utf8'));
const features = boundary.features?.filter(f => Number(f.properties?.kod_mc) === DISTRICT_CODE) ?? [];
if (features.length !== 1) throw new Error(`Geoportál musí vrátit právě jeden polygon kod_mc=${DISTRICT_CODE}.`);
function localGeometry(g) {
  const projectRing = ring => ring.map(([lon, lat]) => toLocal(lat, lon));
  return g.type === 'Polygon' ? { ...g, coordinates: g.coordinates.map(projectRing) }
    : g.type === 'MultiPolygon' ? { ...g, coordinates: g.coordinates.map(poly => poly.map(projectRing)) }
      : (() => { throw new Error('Neplatná geometrie hranice Prahy 13.'); })();
}
const polygon = localGeometry(features[0].geometry);

// Hlavičky SHP připnutých listů EPSG:5514; žádný nový list se tímto nedefinuje.
function sheetExtent(rawPath, source) {
  const header = execFileSync('sh', ['-c', 'unzip -p "$1" "$2" | head -c 100', 'sh',
    join(rawPath, source.file), `${source.stem}.shp`], { encoding: 'buffer', maxBuffer: 1024 });
  if (header.length !== 100 || header.readInt32BE(0) !== 9994 || header.readInt32LE(28) !== 1000) {
    throw new Error(`Neplatná SHP hlavička listu ${source.sheet}.`);
  }
  return [36, 44, 52, 60].map(offset => header.readDoubleLE(offset));
}

// Konzervativní obálka půdorysu + 100 m se testuje celá proti sjednocení obálek listů.
function coveredBySheetUnion(box, extents) {
  if (!extents.length || extents.some(e => !e || e.length !== 4)) return false;
  const cuts = [box[1], box[3], ...extents.flatMap(e => [e[1], e[3]])
    .filter(y => y > box[1] && y < box[3])].sort((a, b) => a - b);
  for (let i = 0; i + 1 < cuts.length; i++) {
    const y = (cuts[i] + cuts[i + 1]) / 2;
    const intervals = extents.filter(e => e[1] <= y && e[3] >= y)
      .map(e => [Math.max(box[0], e[0]), Math.min(box[2], e[2])])
      .filter(([lo, hi]) => lo <= hi).sort((a, b) => a[0] - b[0]);
    let end = box[0];
    for (const [lo, hi] of intervals) {
      if (lo > end + 0.01) break;
      end = Math.max(end, hi);
      if (end >= box[2] - 0.01) break;
    }
    if (end < box[2] - 0.01) return false;
  }
  return cuts.length > 1;
}
function coveredFootprint(rec, extents) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < rec.p.length; i += 2) {
    minX = Math.min(minX, rec.p[i]); maxX = Math.max(maxX, rec.p[i]);
    minZ = Math.min(minZ, rec.p[i + 1]); maxZ = Math.max(maxZ, rec.p[i + 1]);
  }
  return coveredBySheetUnion(krovakBounds([minX - 100, minZ - 100, maxX + 100, maxZ + 100]), extents);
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

  for (const [tileIndex, tile] of P13C02_TILES.entries()) {
    const tileName = tileFile(...tile), label = `${tile[0]}/${tile[1]}`;
    const batch = { tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) };
    const worldTile = decodeTile(await readFile(join(worldDir, tileName)));
    const scoped = worldTile.buildings.map(rec => ({ rec, center: envelopeCenter(rec.p) }))
      .filter(row => pointInDistrict(row.center, polygon)).sort((a, b) => a.rec.id - b.rec.id);
    const idCount = new Map();
    for (const rec of worldTile.buildings) idCount.set(rec.id, (idCount.get(rec.id) ?? 0) + 1);
    const temp = i => TEMP_SLOT + tileIndex * 1000 + i;
    const recByTempSlot = new Map(scoped.map(({ rec }, i) => [temp(i), rec]));
    const tempSelection = scoped.map(({ rec }, i) => ({ slot: temp(i), id: rec.id }))
      .filter(row => idCount.get(row.id) === 1);
    const { sources, objects } = await readBuildingSheets(raw, batch, terrain.waterLevelAsl);
    for (const source of sources) sourceRows.set(source.sheet, source);
    const extents = sources.map(source => sheetExtent(raw, source));
    const { rows: matches, outlineCount } = tempSelection.length
      ? matchBuildingWindow(worldDir, batch, objects, tempSelection) : { rows: [], outlineCount: 0 };
    perTile.push({ tile: label, osmRecordsInTile: worldTile.buildings.length, osmRecordsInDistrict: scoped.length,
      uniqueBuildings: new Set(scoped.map(row => row.rec.id)).size, competingOutlines: outlineCount });
    const covered = new Set(scoped.filter(({ rec }) => idCount.get(rec.id) === 1 && coveredFootprint(rec, extents))
      .map(({ rec }) => rec.id));
    const accepted = acceptedObjects(matches, objects);
    for (const object of accepted) if (covered.has(recByTempSlot.get(object.slot)?.id)) {
      crossTileClaims.set(object.id, [...(crossTileClaims.get(object.id) ?? []), object.slot]);
    }
    const bySlot = new Map(accepted.map(o => [o.slot, o]));
    const matchBySlot = new Map(matches.map(r => [r.slot, r]));

    const owners = new Map();
    for (const object of accepted) if (covered.has(recByTempSlot.get(object.slot)?.id)) {
      owners.set(object.id, [...(owners.get(object.id) ?? []), object.slot]);
    }
    for (const [iprId, slots] of owners) if (slots.length > 1) for (const slot of slots) {
      const row = matchBySlot.get(slot);
      row.status = 'ambiguous'; row.reason = `Dvojí nárok na IPR ${iprId}; bez doloženého dílování.`;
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
      if (!covered.has(rec.id)) { skip('mimo definované listy IPR'); continue; }
      if (match?.status !== 'accepted') { skip(match?.reason ?? 'V inventuře chybí výsledek párování.'); continue; }
      if (!object) { skip(match?.reason ?? 'Neplatná nosná geometrie nebo dvojí nárok.'); continue; }
      if (isHiddenBuilding(rec)) { skip('Dům nahrazuje vlastní model památky.'); continue; }
      if (P13C02_REJECTIONS.has(rec.id)) { skip(P13C02_REJECTIONS.get(rec.id)); continue; }

      const ground = Array.from({ length: rec.p.length / 2 }, (_, j) => sampleHeight(terrain, rec.p[2 * j], rec.p[2 * j + 1]));
      const base = Math.min(...ground), top = Math.max(...ground) + rec.h;
      let roof;
      try { roof = fitIprRoof(rec, object.faces, base); } catch (e) { skip(`fitIprRoof: ${e.message}`); continue; }
      if (!roof) {
        const roofFaces = object.faces.filter(f => f.kind === 1);
        const minRoofY = Math.min(...roofFaces.flatMap(f => f.points.map(p => p[1])));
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
        if (baseRow.binGzipBytes > P13C02_LIMITS.binGzip) {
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
        reason: `Jednoznačná shoda; fitIprRoof zdroj i IPR3; IPR_LOW_EAVE ${IPR_LOW_EAVE} m; ` +
          `IPR_MIN_EAVE ${IPR_MIN_EAVE} m; ${lodMode}; ${plain ? 'holá fasáda pod IPR_MIN_EAVE' : 'běžná fasáda'}; ` +
          'původní OSM kolize a průchody zachovány.' });
      eligible.push({ key: slot, tile, row: baseRow, object: candidate, osmId: rec.id, benefitPerCost: benefit, areaM2,
        binGzipBytes: baseRow.binGzipBytes, cameraTriangles: triangleDelta,
        lod0Triangles: nearDelta, lod1Triangles: farDelta });
      reportRows.push(baseRow);
    }
  }

  const disputedSlots = new Set();
  for (const [iprId, slots] of crossTileClaims) if (slots.length > 1) {
    for (const slot of slots) disputedSlots.add(slot);
    for (const row of reportRows) if (slots.includes(row.slot)) {
      row.reason = `Dvojí nárok na IPR ${iprId} v oddílu p13-02; bez doloženého dílování.`;
    }
  }
  if (disputedSlots.size) {
    for (let i = eligible.length - 1; i >= 0; i--) if (disputedSlots.has(eligible[i].key)) eligible.splice(i, 1);
  }

  function measure(trial) {
    const objects = trial.map(entry => ({ ...entry.object, slot: entry.slot }));
    const files = encodeBuildingTiles(objects, { borders: new Map(), compactAbove: 16 * 1024 });
    const expected = new Set(trial.map(entry => tileFile(...entry.tile)));
    if (files.length !== expected.size || files.some(f => !expected.has(f.file))) return { reason: 'přesah dlaždice' };
    const tiles = new Map();
    let partGzip = 0;
    for (const file of files) {
      const binGzip = gzipSync(packIprFile(file.bytes), { level: 9 }).length;
      tiles.set(file.file, { binGzip, fragments: 0 });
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
    partGzip += gzipSync(Buffer.from(json(manifest)), { level: 9 }).length + gzipSync(Buffer.from(json(links)), { level: 9 }).length;
    return { tiles, partGzip };
  }
  ({ selected: chosen, blocked, triangles } = selectAcrossTiles(eligible, measure));
  for (const row of reportRows) {
    const selection = chosen.find(c => c.key === row.slot);
    if (selection) { row.result = 'vydat'; row.finalSlot = selection.slot; }
    else if (eligible.some(e => e.key === row.slot)) {
      row.reason = `Jednoznačná shoda, ale nevešla se podle přínosu/ceny: ${blocked.get(row.slot) ?? 'nižší pořadí při vyčerpání limitu'}.`;
    }
  }

  if (process.argv.includes('--write-batch')) {
    if (!chosen.length) throw new Error('Není žádná shoda k vydání; dávku nelze vytvořit.');
    for (const tile of P13C02_TILES) {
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
reportRows.sort((a, b) => a.tile.localeCompare(b.tile, undefined, { numeric: true }) || a.osmId - b.osmId);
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
const audit = { part, tiles: perTile, firstSlot: P13C02_FIRST_SLOT, sourceBoundarySha256: hash(boundaryBytes),
  sourceSheets: sources, matchCounts: countBy(reportRows, 'reason'),
  triangleEstimate: Object.fromEntries(triangles), selected, candidateRows: reportRows };
await writeFile(join(out, 'audit.json'), JSON.stringify(audit, null, 2) + '\n');
console.log(JSON.stringify({ part, tiles: perTile, selected: chosen.length,
  slots: chosen.length ? [Math.min(...chosen.map(c => c.slot)), Math.max(...chosen.map(c => c.slot))] : [],
  perTile: Object.fromEntries(P13C02_TILES.map(t => [`${t[0]}/${t[1]}`, chosen.filter(c => c.tile === t).length])),
  triangleEstimate: Object.fromEntries(triangles),
  counts: Object.fromEntries(P13C02_TILES.map(t => {
    const label = `${t[0]}/${t[1]}`;
    return [label, countBy(reportRows.filter(r => r.tile === label).map(r => ({ result: r.result === 'vydat' ? 'vydat' : 'náhradní geometrie' })), 'result')];
  })) }, null, 2));
