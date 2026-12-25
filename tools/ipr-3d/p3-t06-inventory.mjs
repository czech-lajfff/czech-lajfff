// Hromadná offline inventura T06 (dlaždice 5/2, oddíl p3-06).
// Výběr používá samostatné rozpočty LOD0/LOD1 a cenu max(ΔLOD0, ΔLOD1).
// node tools/ipr-3d/p3-t06-inventory.mjs --raw=… --boundary=praha3.geojson --out=… [--write-batch]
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
import {
  benefitPerCost, envelopeCenter, pointInDistrict, selectAcrossTiles, sheetsFor, T06_FIRST_SLOT, T06_LIMITS,
  T06_TILES, tileWindow,
} from './p3-t06-rules.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const arg = key => process.argv.find(v => v.startsWith(`--${key}=`))?.slice(key.length + 3);
const raw = rawDirectory(arg('raw'));
const boundaryPath = resolve(arg('boundary') ?? 'praha3.geojson');
const out = resolve(arg('out') ?? 'test-results/p3-t06');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value) + '\n';
const part = 'p3-06';
const tile = T06_TILES[0];
const label = tile.join('/');
const name = tileFile(...tile);
const batchFile = join(root, `tools/ipr-3d/batches/${name.replace('.bin', '.json')}`);
const worldDir = join(root, 'public/data/world');
const terrainBytes = await readFile(join(root, 'public/data/terrain.bin'));
const terrain = decodeTerrain(terrainBytes);
const terrainSha = hash(terrainBytes);
const district = JSON.parse(await readFile(boundaryPath, 'utf8'));
const features = district.features?.filter(f => Number(f.properties?.kod_mc) === 500097) ?? [];
if (features.length !== 1) throw new Error('Geoportál musí vrátit právě jeden polygon kod_mc=500097.');
function localGeometry(g) {
  const projectRing = ring => ring.map(([lon, lat]) => toLocal(lat, lon));
  return g.type === 'Polygon' ? { ...g, coordinates: g.coordinates.map(projectRing) }
    : g.type === 'MultiPolygon' ? { ...g, coordinates: g.coordinates.map(poly => poly.map(projectRing)) }
      : (() => { throw new Error('Neplatná geometrie hranice Prahy 3.'); })();
}
const polygon = localGeometry(features[0].geometry);

const { createServer } = await import('vite');
const vite = await createServer({ root, configFile: false, envFile: false,
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const reportRows = [], eligible = [], sourceRows = new Map();
let chosen = [], blocked = new Map(), triangles = new Map(), fragmentUse = new Map();
let tileStats;
try {
  const [{ fitIprRoof }, { sampleHeight }, { buildTileGeometry, buildLodGeometry },
    { IPR_LOW_EAVE, IPR_MIN_EAVE, iprPlainFacade }, { iprLodAdditions, lodBuildingIds },
    { isChurchBuilding, isHiddenBuilding }] = await Promise.all([
    vite.ssrLoadModule('/src/world/iprRoof.ts'), vite.ssrLoadModule('/src/world/heightfield.ts'),
    vite.ssrLoadModule('/src/world/buildingGeometry.ts'), vite.ssrLoadModule('/src/world/facade.ts'),
    vite.ssrLoadModule('/src/world/iprLodAdditions.ts'), vite.ssrLoadModule('/src/world/landmarkRules.ts'),
  ]);
  const worldTile = decodeTile(await readFile(join(worldDir, name)));
  const scoped = worldTile.buildings.map(rec => ({ rec, center: envelopeCenter(rec.p) }))
    .filter(row => pointInDistrict(row.center, polygon)).sort((a, b) => a.rec.id - b.rec.id);
  const idCount = new Map();
  for (const rec of worldTile.buildings) idCount.set(rec.id, (idCount.get(rec.id) ?? 0) + 1);
  const batch = { tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) };
  const { sources, objects } = await readBuildingSheets(raw, batch, terrain.waterLevelAsl);
  for (const source of sources) sourceRows.set(source.sheet, source);

  // Dočasné identifikační sloty z bloku p3-06 se po každém párování znovu použijí;
  // žádný slot z cizího bloku se nepoužívá ani při inventuře.
  const selection = scoped.filter(({ rec }) => idCount.get(rec.id) === 1).map(({ rec }) => ({ slot: T06_FIRST_SLOT, id: rec.id }));
  const { rows: matches, outlineCount } = selection.length
    ? matchBuildingWindow(worldDir, batch, objects, selection) : { rows: [], outlineCount: 0 };
  tileStats = { tile: label, osmInTile: worldTile.buildings.length, districtOsmBuildings: scoped.length,
    competitors: outlineCount };
  const matchByOsm = new Map(matches.map(row => [row.osmIds[0], row]));
  const acceptedByOsm = new Map();
  // acceptedObjects se volá po jedné vazbě: dočasný slot je schválně sdílený.
  for (const row of matches) {
    const accepted = acceptedObjects([row], objects);
    if (accepted.length) acceptedByOsm.set(row.osmIds[0], accepted[0]);
  }
  const claims = new Map();
  for (const row of matches.filter(r => r.status === 'accepted')) {
    const id = row.candidates[0].id;
    claims.set(id, [...(claims.get(id) ?? []), row.osmIds[0]]);
  }
  for (const [iprId, osmIds] of claims) if (osmIds.length > 1) {
    for (const osmId of osmIds) {
      const row = matchByOsm.get(osmId);
      if (row) Object.assign(row, { status: 'ambiguous', reason: `Dvojí nárok na IPR ${iprId}; bez doloženého dílování.` });
      acceptedByOsm.delete(osmId);
    }
  }

  const lod = decodeLod(await readFile(join(worldDir, 'lod.bin')));
  const lodIds = lodBuildingIds(lod);
  const lodTile = lod.tiles.find(t => t.tx === tile[0] && t.tz === tile[1]);
  console.log(JSON.stringify(tileStats));
  for (const { rec } of scoped) {
    const match = matchByOsm.get(rec.id), object = acceptedByOsm.get(rec.id), best = match?.candidates?.[0];
    const row = { osmId: rec.id, iprId: best?.id ?? '', tile: label, iou: best?.iou ?? '', offsetM: best?.offset ?? '',
      margin: best && match.candidates[1] ? best.iou - match.candidates[1].iou : '',
      result: 'náhradní geometrie', reason: '', eaveM: '', facade: '', lod1: '',
      roofAreaM2: 0, binGzipBytes: 0, lod0Triangles: 0, lod1Triangles: 0, maxLodTriangles: 0, benefitPerCost: 0,
      slot: T06_FIRST_SLOT };
    const skip = reason => { row.reason = reason; reportRows.push(row); };
    if (idCount.get(rec.id) > 1) { skip(`Díly budovy: ${idCount.get(rec.id)} obrysy se stejným OSM ID bez doloženého dílování.`); continue; }
    if (match?.status !== 'accepted') { skip(match?.reason ?? 'V inventuře chybí výsledek párování.'); continue; }
    if (!object) { skip(match.reason ?? 'Neplatná nosná geometrie nebo dvojí nárok.'); continue; }
    if (isHiddenBuilding(rec)) { skip('Dům nahrazuje vlastní model památky.'); continue; }

    const ground = Array.from({ length: rec.p.length / 2 }, (_, j) => sampleHeight(terrain, rec.p[2 * j], rec.p[2 * j + 1]));
    const base = Math.min(...ground), top = Math.max(...ground) + rec.h;
    let sourceRoof;
    try { sourceRoof = fitIprRoof(rec, object.faces, base); } catch (e) { skip(`fitIprRoof nad zdrojem: ${e.message}`); continue; }
    if (!sourceRoof) {
      const minRoofY = Math.min(...object.faces.filter(f => f.kind === 1).flatMap(f => f.points.map(p => p[1])));
      skip(minRoofY < base + IPR_LOW_EAVE ? `IPR_LOW_EAVE (${(minRoofY - base).toFixed(2)} m < ${IPR_LOW_EAVE} m).`
        : 'fitIprRoof odmítl nosnou geometrii ze zdroje.');
      continue;
    }

    const candidate = { ...object, slot: T06_FIRST_SLOT };
    let encoded, decodedFaces, roof;
    try {
      encoded = encodeBuildingTiles([candidate], { borders: new Map(), compactAbove: 16 * 1024 });
      if (encoded.length !== 1 || encoded[0].file !== name) {
        skip(`Přesah střechy mimo dlaždici ${label}; chybí schválený důkaz hranice.`); continue;
      }
      row.binGzipBytes = gzipSync(packIprFile(encoded[0].bytes), { level: 9 }).length;
      if (row.binGzipBytes > T06_LIMITS.binGzip) { skip(`Samostatný IPRZ BIN překračuje 16 KiB (${row.binGzipBytes} B gzip).`); continue; }
      decodedFaces = decodeIprTile(Uint8Array.from(encoded[0].bytes).buffer, ...tile).get(T06_FIRST_SLOT);
      roof = fitIprRoof(rec, decodedFaces, base);
    } catch (e) { skip(`Kvantování/obal IPRZ: ${e.message}`); continue; }
    if (!roof) { skip('fitIprRoof selhal po kvantování IPR3.'); continue; }

    const plain = iprPlainFacade(roof.eave, base);
    const placed = { rec, base, top, iprRoof: roof };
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
    const lod0Triangles = ((nearIpr?.index?.length ?? 0) - (nearBase?.index?.length ?? 0)) / 3;
    const lodRow = lodTile?.buildings.find(b => b.id === rec.id) ?? rec;
    const farBase = buildLodGeometry([{ b: lodRow, base, tx: tile[0], tz: tile[1] }], undefined, true);
    const farIpr = buildLodGeometry([{ b: lodRow, base, tx: tile[0], tz: tile[1] }], undefined, true, new Map([[rec.id, placed]]));
    const lod1Triangles = ((farIpr?.index?.length ?? 0) - (farBase?.index?.length ?? 0)) / 3;
    const maxLodTriangles = Math.max(0, lod0Triangles, lod1Triangles);
    const areaM2 = multiArea(buildingFootprint(rec));
    const benefit = benefitPerCost({ areaM2, gzipBytes: row.binGzipBytes, maxLodTriangles });
    Object.assign(row, { eaveM: roof.eave - base, facade: plain ? 'holá pod IPR_MIN_EAVE' : 'běžná', lod1: lodMode,
      roofAreaM2: areaM2, lod0Triangles, lod1Triangles, maxLodTriangles, benefitPerCost: benefit,
      reason: `Jednoznačná shoda; fitIprRoof zdroj i kvantované IPR3; IPR_MIN_EAVE ${IPR_MIN_EAVE} m; ${lodMode}; ` +
        `${plain ? 'holá fasáda pod IPR_MIN_EAVE' : 'běžná fasáda'}; ΔLOD0 ${lod0Triangles}, ΔLOD1 ${lod1Triangles}; ` +
        'původní OSM kolize a průchody zachovány.' });
    eligible.push({ key: rec.id, tile, row, object: candidate, osmId: rec.id, benefitPerCost: benefit, areaM2,
      binGzipBytes: row.binGzipBytes, lod0Triangles, lod1Triangles, maxLodTriangles, fragments: 0 });
    reportRows.push(row);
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
      tiles.set(file.file, { binGzip });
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
  ({ selected: chosen, blocked, triangles, fragments: fragmentUse } = selectAcrossTiles(eligible, measure));
  const selectedByOsm = new Map(chosen.map(entry => [entry.osmId, entry]));
  for (const row of reportRows) {
    const selection = selectedByOsm.get(row.osmId);
    if (selection) { row.result = 'vydat'; row.finalSlot = selection.slot; }
    else if (eligible.some(entry => entry.osmId === row.osmId)) {
      row.reason = `Jednoznačná shoda, ale nevešla se podle přínosu/ceny: ${blocked.get(row.osmId) ?? 'nižší pořadí při vyčerpání limitu'}.`;
    }
  }

  if (process.argv.includes('--write-batch')) {
    if (!chosen.length) throw new Error('Není žádná shoda k vydání; dávku nelze vytvořit.');
    await writeFile(batchFile, JSON.stringify({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile),
      buildings: chosen.map(({ slot, osmId, row }) => ({ slot, id: osmId, iprId: row.iprId })) }, null, 2) + '\n');
  }
} finally {
  await vite.close();
}

const sources = [];
for (const source of sourceRows.values()) {
  const digest = await fileDigest(join(raw, source.file));
  sources.push({ sheet: source.sheet, file: source.file, bytes: digest.bytes, sha256: digest.sha256, url: source.url });
}
reportRows.sort((a, b) => a.osmId - b.osmId);
await mkdir(out, { recursive: true });
const columns = ['OSM ID', 'IPR ID', 'dlaždice', 'výsledek', 'první překážka', 'IoU', 'odstup [m]', 'náskok IoU',
  'BIN gzip [B]', 'ΔLOD0', 'ΔLOD1', 'max LOD', 'přínos/cena'];
const tsv = [columns.join('\t'), ...reportRows.map(r => [r.osmId, r.iprId, r.tile, r.result, r.reason, r.iou, r.offsetM,
  r.margin, r.binGzipBytes, r.lod0Triangles, r.lod1Triangles, r.maxLodTriangles, r.benefitPerCost]
  .map(v => String(v ?? '').replace(/[\t\r\n]/g, ' ')).join('\t'))].join('\n') + '\n';
await writeFile(join(out, 'inventura.tsv'), tsv);
const countBy = rows => Object.fromEntries([...new Set(rows.map(r => r.reason))].sort().map(reason => [reason,
  rows.filter(r => r.reason === reason).length]));
const selected = chosen.map(({ slot, osmId, row, areaM2, binGzipBytes, lod0Triangles, lod1Triangles, maxLodTriangles, benefitPerCost: score }) =>
  ({ slot, tile: label, osmId, iprId: row.iprId, areaM2, binGzipBytes, lod0Triangles, lod1Triangles, maxLodTriangles, benefitPerCost: score }));
const audit = { part, tiles: [{ ...tileStats, issued: chosen.length }], firstSlot: T06_FIRST_SLOT,
  lastSlot: chosen.length ? chosen.at(-1).slot : null, sourceBoundarySha256: hash(await readFile(boundaryPath)),
  sourceSheets: sources, blocked: countBy(reportRows.filter(r => r.result !== 'vydat')),
  triangleEstimate: Object.fromEntries(triangles), fragmentEstimate: Object.fromEntries(fragmentUse), selected,
  candidateRows: reportRows };
await writeFile(join(out, 'audit.json'), JSON.stringify(audit, null, 2) + '\n');
console.log(JSON.stringify({ part, tile: label, districtOsmBuildings: reportRows.length, selected: chosen.length,
  slots: chosen.length ? [chosen[0].slot, chosen.at(-1).slot] : [],
  triangleEstimate: Object.fromEntries(triangles), fragmentEstimate: Object.fromEntries(fragmentUse),
  blocked: countBy(reportRows.filter(r => r.result !== 'vydat')) }, null, 2));
