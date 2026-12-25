// Hromadná inventura T02: Praha 3, dlaždice 3/0, oddíl p3-02; pouze offline.
// Datový podklad IPR: CC BY 4.0. Obrysy OSM: © přispěvatelé OpenStreetMap, ODbL 1.0.
// Párování a geometrie vycházejí z N12, pravidla výběru jsou vlastní pro Prahu 3.
//
// node tools/ipr-3d/p3-t02-inventory.mjs --raw=… --boundary=praha3.geojson --out=… [--write-batch]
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
import { toLocal } from '../lib/proj.mjs';
import { benefitPerCost, envelopeCenter, pointInDistrict, selectAcrossTiles,
  T02_FIRST_SLOT, T02_LIMITS, T02_TILES, tileWindow } from './p3-t02-rules.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const arg = key => process.argv.find(v => v.startsWith(`--${key}=`))?.slice(key.length + 3);
const raw = rawDirectory(arg('raw'));
const boundaryPath = resolve(arg('boundary') ?? 'praha3.geojson');
const out = resolve(arg('out') ?? 'test-results/p3-t02');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value) + '\n';
const part = 'p3-02', districtCode = 500097, sheets = ['56-1'];
const [tile] = T02_TILES, tileName = tileFile(...tile), bounds = tileWindow(tile);
const batch = { tile, bounds, sheets };
const worldDir = join(root, 'public/data/world');
const terrainBytes = await readFile(join(root, 'public/data/terrain.bin'));
const terrain = decodeTerrain(terrainBytes), terrainSha = hash(terrainBytes);
const district = JSON.parse(await readFile(boundaryPath, 'utf8'));
const features = district.features?.filter(f => Number(f.properties?.kod_mc) === districtCode) ?? [];
if (features.length !== 1) throw new Error(`Geoportál musí vrátit právě jeden polygon kod_mc=${districtCode}.`);

function localGeometry(g) {
  const projectRing = ring => ring.map(([lon, lat]) => toLocal(lat, lon));
  if (g.type === 'Polygon') return { ...g, coordinates: g.coordinates.map(projectRing) };
  if (g.type === 'MultiPolygon') return { ...g, coordinates: g.coordinates.map(poly => poly.map(projectRing)) };
  throw new Error('Neplatná geometrie hranice Prahy 3.');
}
const polygon = localGeometry(features[0].geometry);

const { createServer } = await import('vite');
const vite = await createServer({ root, configFile: false, envFile: false,
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const reportRows = [], eligible = [], sourceRows = new Map(), claims = new Map();
let chosen = [], blocked = new Map(), triangleDeltas = new Map(), tileAudit = {};
try {
  const [{ fitIprRoof }, { sampleHeight }, { buildTileGeometry, buildLodGeometry },
    { IPR_LOW_EAVE, IPR_MIN_EAVE, iprPlainFacade }, { iprLodAdditions, lodBuildingIds },
    { isChurchBuilding, isHiddenBuilding }] = await Promise.all([
    vite.ssrLoadModule('/src/world/iprRoof.ts'), vite.ssrLoadModule('/src/world/heightfield.ts'),
    vite.ssrLoadModule('/src/world/buildingGeometry.ts'), vite.ssrLoadModule('/src/world/facade.ts'),
    vite.ssrLoadModule('/src/world/iprLodAdditions.ts'), vite.ssrLoadModule('/src/world/landmarkRules.ts'),
  ]);
  const lod = decodeLod(await readFile(join(worldDir, 'lod.bin')));
  const lodIds = lodBuildingIds(lod), worldTile = decodeTile(await readFile(join(worldDir, tileName)));
  const scoped = worldTile.buildings.map(rec => ({ rec, center: envelopeCenter(rec.p) }))
    .filter(row => pointInDistrict(row.center, polygon)).sort((a, b) => a.rec.id - b.rec.id);
  const idCount = new Map();
  for (const { rec } of scoped) idCount.set(rec.id, (idCount.get(rec.id) ?? 0) + 1);
  const tempSlot = i => 50000 + i;
  const tempSelection = scoped.map(({ rec }, i) => ({ slot: tempSlot(i), id: rec.id }))
    .filter(row => idCount.get(row.id) === 1);

  const { sources, objects } = await readBuildingSheets(raw, batch, terrain.waterLevelAsl);
  for (const source of sources) sourceRows.set(source.sheet, source);
  const { rows: matches, outlineCount } = tempSelection.length
    ? matchBuildingWindow(worldDir, batch, objects, tempSelection) : { rows: [], outlineCount: 0 };
  tileAudit = { osmRecords: worldTile.buildings.length, osmInDistrict: scoped.length,
    uniqueBuildings: new Set(scoped.map(({ rec }) => rec.id)).size, competitors: outlineCount };
  const accepted = acceptedObjects(matches, objects);
  for (const object of accepted) claims.set(object.id, [...(claims.get(object.id) ?? []), object.slot]);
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

  const tileLod = lod.tiles.find(row => row.tx === tile[0] && row.tz === tile[1]);
  for (const [index, { rec }] of scoped.entries()) {
    const slot = tempSlot(index), match = matchBySlot.get(slot), object = bySlot.get(slot);
    const best = match?.candidates?.[0];
    const row = { osmId: rec.id, iprId: best?.id ?? '', tile: `${tile[0]}/${tile[1]}`,
      iou: best?.iou ?? '', offsetM: best?.offset ?? '', margin: best && match.candidates[1]
        ? best.iou - match.candidates[1].iou : '', result: 'náhradní geometrie', reason: '',
      eaveM: '', facade: '', lod1: '', roofAreaM2: 0, binGzipBytes: 0,
      deltaLod0: 0, deltaLod1: 0, cameraTriangles: 0, benefitPerCost: 0, slot };
    const skip = reason => { row.reason = reason; reportRows.push(row); };
    if (idCount.get(rec.id) > 1) {
      skip(`Díly budovy: ${idCount.get(rec.id)} obrysy se stejným OSM ID bez doloženého dílování.`); continue;
    }
    if (match?.status !== 'accepted') { skip(match?.reason ?? 'V inventuře chybí výsledek párování.'); continue; }
    if (!object) { skip(match?.reason ?? 'Neplatná nosná geometrie nebo dvojí nárok.'); continue; }
    if (isHiddenBuilding(rec)) { skip('Dům nahrazuje vlastní model památky.'); continue; }

    const ground = Array.from({ length: rec.p.length / 2 }, (_, i) =>
      sampleHeight(terrain, rec.p[2 * i], rec.p[2 * i + 1]));
    const base = Math.min(...ground), top = Math.max(...ground) + rec.h;
    let sourceRoof;
    try { sourceRoof = fitIprRoof(rec, object.faces, base); }
    catch (error) { skip(`fitIprRoof (zdroj): ${error.message}`); continue; }
    if (!sourceRoof) {
      const roofs = object.faces.filter(face => face.kind === 1).flatMap(face => face.points.map(point => point[1]));
      const minRoofY = roofs.length ? Math.min(...roofs) : Infinity;
      skip(minRoofY < base + IPR_LOW_EAVE
        ? `IPR_LOW_EAVE (${(minRoofY - base).toFixed(2)} m < ${IPR_LOW_EAVE} m).`
        : 'fitIprRoof odmítl nosnou geometrii ze zdrojového listu.');
      continue;
    }

    const candidate = { ...object, slot };
    let encoded, decodedFaces, roof;
    try {
      encoded = encodeBuildingTiles([candidate], { borders: new Map(), compactAbove: 16 * 1024 });
      if (encoded.length !== 1 || encoded[0].file !== tileName) {
        skip(`Přesah střechy mimo dlaždici ${tileName}; chybí schválený důkaz hranice.`); continue;
      }
      row.binGzipBytes = gzipSync(packIprFile(encoded[0].bytes), { level: 9 }).length;
      if (row.binGzipBytes > T02_LIMITS.binGzip) {
        skip(`Samostatný IPRZ BIN překračuje 16 KiB (${row.binGzipBytes} B gzip).`); continue;
      }
      decodedFaces = decodeIprTile(Uint8Array.from(encoded[0].bytes).buffer, ...tile).get(slot);
      roof = fitIprRoof(rec, decodedFaces, base);
    } catch (error) { skip(`Kvantování/obal IPR3: ${error.message}`); continue; }
    if (!roof) { skip('fitIprRoof selhal po kvantování IPR3.'); continue; }

    const plain = iprPlainFacade(roof.eave, base);
    const placed = { rec, base, top, iprRoof: roof };
    const inLod = tileLod?.buildings.some(building => building.id === rec.id) ?? false;
    let lodMode = inLod ? 'výměna LOD1' : '';
    if (!inLod) {
      const added = tileLod && iprLodAdditions(tileLod, worldTile.buildings, new Map([[rec.id, placed]]), lodIds);
      if (!added?.some(building => building.b.id === rec.id)) {
        const why = rec.minH ? 'min_height' : rec.holes?.length ? 'otvory půdorysu'
          : isChurchBuilding(rec) ? 'kostelní geometrie' : !tileLod ? 'chybí dlaždice LOD1'
            : [...rec.p].some((value, i) => i % 2 === 0
              ? Math.floor(value / TILE_SIZE) !== tile[0] : Math.floor(value / TILE_SIZE) !== tile[1])
              ? 'obrys přesahuje dlaždici LOD1' : lodIds.has(rec.id)
                ? 'ID již patří jinému LOD1 obrysu' : 'pravidlo doplnění LOD1';
        skip(`LOD1: ${why}.`); continue;
      }
      lodMode = 'doplnění LOD1';
    }

    // Přírůstky stavů se měří zvlášť. Pro rozpočet se používá jejich maximum,
    // nikoli součet; přechodové prolnutí LOD0/LOD1 sem nepatří.
    const nearBase = buildTileGeometry([{ rec, base, top }], isHiddenBuilding);
    const nearIpr = buildTileGeometry([placed], isHiddenBuilding);
    const deltaLod0 = ((nearIpr?.index?.length ?? 0) - (nearBase?.index?.length ?? 0)) / 3;
    const lodRow = tileLod?.buildings.find(building => building.id === rec.id) ?? rec;
    const farBase = buildLodGeometry([{ b: lodRow, base, tx: tile[0], tz: tile[1] }], undefined, true);
    const farIpr = buildLodGeometry([{ b: lodRow, base, tx: tile[0], tz: tile[1] }], undefined, true,
      new Map([[rec.id, placed]]));
    const deltaLod1 = ((farIpr?.index?.length ?? 0) - (farBase?.index?.length ?? 0)) / 3;
    const cameraTriangles = Math.max(0, deltaLod0, deltaLod1);
    const areaM2 = multiArea(buildingFootprint(rec));
    const benefit = benefitPerCost({ areaM2, gzipBytes: row.binGzipBytes, cameraTriangles });
    Object.assign(row, { eaveM: roof.eave - base, facade: plain ? 'holá pod IPR_MIN_EAVE' : 'běžná',
      lod1: lodMode, roofAreaM2: areaM2, deltaLod0, deltaLod1, cameraTriangles,
      benefitPerCost: benefit,
      reason: `Jednoznačná shoda; IoU ≥ 0,65, odstup a náskok ověřeny; fitIprRoof zdroj i kvantovaný IPR3; ` +
        `mez holé fasády IPR_MIN_EAVE ${IPR_MIN_EAVE} m; ${lodMode}; ` +
        `${plain ? 'holá fasáda pod IPR_MIN_EAVE' : 'běžná fasáda'}; původní kolize a průchody zachovány.` });
    eligible.push({ key: slot, tile, row, object: candidate, osmId: rec.id, areaM2,
      benefitPerCost: benefit, binGzipBytes: row.binGzipBytes, cameraTriangles,
      deltaLod0, deltaLod1, fragments: 0 });
    reportRows.push(row);
  }

  // Stejný ID_BUD nesmí patřit více nezávislým OSM obrysům oddílu.
  const disputed = new Set();
  for (const [iprId, slots] of claims) if (slots.length > 1) {
    for (const slot of slots) disputed.add(slot);
    for (const report of reportRows) if (slots.includes(report.slot)) {
      report.reason = `Dvojí nárok na IPR ${iprId} v oddílu p3-02; bez doloženého dílování.`;
    }
  }
  for (let i = eligible.length - 1; i >= 0; i--) if (disputed.has(eligible[i].key)) eligible.splice(i, 1);

  // Přesná velikost po gzip pro celou zkušební dávku se skutečnými sloty.
  function measure(trial) {
    const objects = trial.map(entry => ({ ...entry.object, slot: entry.slot }));
    const files = encodeBuildingTiles(objects, { borders: new Map(), compactAbove: 16 * 1024 });
    const expected = new Set(trial.map(entry => tileFile(...entry.tile)));
    if (files.length !== expected.size || files.some(file => !expected.has(file.file))) return { reason: 'přesah dlaždice' };
    const tiles = new Map();
    let partGzip = 0;
    for (const file of files) {
      const binGzip = gzipSync(packIprFile(file.bytes), { level: 9 }).length;
      tiles.set(file.file, { binGzip });
      partGzip += binGzip;
    }
    const manifest = { version: TILE_VERSION, attribution: ATTRIBUTION, license: LICENSE,
      horizontalEpsg: 5514, verticalEpsg: 5705, waterLevelAsl: terrain.waterLevelAsl,
      terrainSha256: terrainSha, converter: '0123456789abcdef'.repeat(4),
      objects: objects.map(object => ({ slot: object.slot, id: object.id, dates: object.dates })),
      tiles: files.map(file => ({ file: file.file, slots: file.slots, vertices: file.vertices,
        triangles: file.triangles, bytes: file.bytes.length, sha256: hash(file.bytes),
        ...(file.preciseXZUnitsPerMeter ? { preciseXZUnitsPerMeter: file.preciseXZUnitsPerMeter } : {}),
        ...(file.cornerXZUnitsPerMeter ? { cornerXZUnitsPerMeter: file.cornerXZUnitsPerMeter } : {}) })) };
    const links = { version: 1, license: 'ODbL 1.0', attribution: '© přispěvatelé OpenStreetMap',
      sources: {}, buildings: trial.map(entry => ({ slot: entry.slot, id: entry.osmId })), bridges: [] };
    partGzip += gzipSync(Buffer.from(json(manifest)), { level: 9 }).length +
      gzipSync(Buffer.from(json(links)), { level: 9 }).length;
    return { tiles, partGzip, fragments: new Map([[tileName, 0]]) };
  }

  ({ selected: chosen, blocked, triangles: triangleDeltas } = selectAcrossTiles(eligible, measure));
  for (const row of reportRows) {
    const selection = chosen.find(entry => entry.key === row.slot);
    if (selection) { row.result = 'vydat'; row.finalSlot = selection.slot; }
    else if (eligible.some(entry => entry.key === row.slot)) {
      row.reason = `Jednoznačná shoda, ale nevešla se podle přínosu/ceny: ` +
        `${blocked.get(row.slot) ?? 'nižší pořadí při vyčerpání limitu'}.`;
    }
  }

  if (process.argv.includes('--write-batch')) {
    if (!chosen.length) throw new Error('Není žádná shoda k vydání; dávku nelze vytvořit.');
    const path = join(root, `tools/ipr-3d/batches/${tileName.replace('.bin', '.json')}`);
    await writeFile(path, JSON.stringify({ tile, bounds, sheets,
      buildings: chosen.map(({ slot, osmId, row }) => ({ slot, id: osmId, iprId: row.iprId })) }, null, 2) + '\n');
  }
  const selectionByTile = [{ tile: `${tile[0]}/${tile[1]}`, ...tileAudit }];
  console.log(JSON.stringify({ part, tiles: selectionByTile, selected: chosen.length,
    slots: chosen.length ? [chosen[0].slot, chosen.at(-1).slot] : [],
    triangleDeltas: Object.fromEntries(triangleDeltas),
    counts: { vydat: chosen.length, náhradníGeometrie: reportRows.length - chosen.length } }, null, 2));
} finally {
  await vite.close();
}

const sources = [];
for (const source of sourceRows.values()) {
  const digest = await fileDigest(join(raw, source.file));
  sources.push({ sheet: source.sheet, file: source.file, bytes: digest.bytes,
    sha256: digest.sha256, url: source.url });
}
reportRows.sort((a, b) => a.osmId - b.osmId || String(a.iprId).localeCompare(String(b.iprId)));
await mkdir(out, { recursive: true });
const columns = ['osmId', 'iprId', 'tile', 'iou', 'offsetM', 'margin', 'result', 'reason', 'eaveM', 'facade',
  'lod1', 'deltaLod0', 'deltaLod1', 'cameraTriangles', 'binGzipBytes', 'benefitPerCost', 'slot', 'finalSlot'];
const tsv = [columns.join('\t'), ...reportRows.map(row => columns.map(key =>
  String(row[key] ?? '').replace(/[\t\r\n]/g, ' ')).join('\t'))].join('\n') + '\n';
await writeFile(join(out, 'inventura.tsv'), tsv);
const countByReason = Object.fromEntries([...new Set(reportRows.filter(row => row.result !== 'vydat')
  .map(row => row.reason))].sort().map(reason => [reason, reportRows.filter(row =>
  row.result !== 'vydat' && row.reason === reason).length]));
const audit = { part, districtCode, tiles: [{ tile: `${tile[0]}/${tile[1]}`,
  ...tileAudit, selected: chosen.length, selectedIds: chosen.map(entry => entry.osmId),
  triangleDeltas: triangleDeltas.get(`${tile[0]}/${tile[1]}`) ?? { lod0: 0, lod1: 0 } }],
  firstSlot: T02_FIRST_SLOT, sourceBoundarySha256: hash(await readFile(boundaryPath)),
  sourceSheets: sources, countByReason,
  selected: chosen.map(({ slot, osmId, row, areaM2, binGzipBytes, deltaLod0, deltaLod1, cameraTriangles, benefitPerCost: value }) =>
    ({ slot, tile: `${tile[0]}/${tile[1]}`, id: osmId, iprId: row.iprId, areaM2, binGzipBytes,
      deltaLod0, deltaLod1, cameraTriangles, benefitPerCost: value })),
  candidateRows: reportRows };
await writeFile(join(out, 'audit.json'), JSON.stringify(audit, null, 2) + '\n');
