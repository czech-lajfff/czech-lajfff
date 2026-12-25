// Offline inventory for the Praha 1 triangle-limit change (variant B).
// It reads the published prefix and the verified source sheets, but never writes BINs or manifests.
// Usage: node tools/ipr-3d/p1b-inventory.mjs --raw=/…/data-raw --boundary=/…/praha1.geojson --out=/…/A1
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import polygonClipping from 'polygon-clipping';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { acceptedObjects, buildingFootprint, BRIDGES } from './pilot.mjs';
import { buildingSheetSource, buildingSheetSources, checkSheetMembers, matchBuildingWindow, prepareSheetObjects } from './building-sheets.mjs';
import { openShapeArchive } from './shapefile.mjs';
import { encodeBuildingTiles } from './tiles.mjs';
import { packIprFile } from './file-pack.mjs';
import { fileDigest, rawDirectory } from './sources.mjs';
import { asPolygon, inRing, multiArea } from './geometry.mjs';
import { krovakBounds } from './projection.mjs';
import { toLocal } from '../lib/proj.mjs';
import { benefitPerCost, envelopeCenter, rankByBenefit } from './p2-n05-rules.mjs';
import { P1B_FIRST_SLOT, P1B_LIMITS, P1B_SLOT_BLOCK_SIZE, P1B_SLOT_FREE_RANGE, P1_TILE_SCOPE } from './p1b-scope.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const arg = key => process.argv.find(value => value.startsWith(`--${key}=`))?.slice(key.length + 3);
const raw = rawDirectory(arg('raw'));
const boundaryPath = resolve(arg('boundary') ?? '');
const outDir = resolve(arg('out') ?? '');
if (!arg('raw') || !arg('boundary') || !arg('out')) throw new Error('Zadejte --raw, --boundary a --out.');

const hash = value => createHash('sha256').update(value).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const worldDir = join(root, 'public/data/world');
const iprDir = join(root, 'public/data/ipr-3d');
const catalogParts = JSON.parse(readFileSync(join(root, 'src/data/iprCatalogParts.json'), 'utf8'));
const buildingTiles = JSON.parse(readFileSync(join(root, 'src/data/iprBuildingTiles.json'), 'utf8'));
const index = JSON.parse(readFileSync(join(worldDir, 'index.json'), 'utf8'));
const tileNames = new Set(index.list.map(([tx, tz]) => tileFile(tx, tz)));
const partNames = readdirSync(iprDir).filter(name => /^manifest\.p1-\d\d\.json$/.test(name)).map(name => name.slice(9, -5));
const partManifests = new Map(partNames.map(section => [section, JSON.parse(readFileSync(join(iprDir, `manifest.${section}.json`), 'utf8'))]));
const partLinks = new Map(partNames.map(section => [section, JSON.parse(readFileSync(join(iprDir, `osm-links.${section}.json`), 'utf8'))]));

const boundaryBytes = readFileSync(boundaryPath);
const boundarySha256 = hash(boundaryBytes);
const expectedBoundarySha256 = '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc';
if (boundarySha256 !== expectedBoundarySha256) throw new Error(`Jiný otisk hranice Prahy 1: ${boundarySha256}.`);
const geojson = JSON.parse(boundaryBytes);
const feature = geojson.features?.find(row => Number(row.properties?.kod_mc) === 500054);
if (!feature || !['Polygon', 'MultiPolygon'].includes(feature.geometry?.type)) throw new Error('V GeoJSON chybí hranice MČ 500054.');
const district = (feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates)
  .map(poly => poly.map(ring => ring.map(([lon, lat]) => toLocal(lat, lon))));
const contains = point => district.some(([outer, ...holes]) => inRing(point, outer) && !holes.some(hole => inRing(point, hole)));
const boundaryRows = new Map();
for (const [tx, tz] of P1_TILE_SCOPE) {
  const file = tileFile(tx, tz);
  if (!tileNames.has(file)) throw new Error(`Pražská dlaždice ${file} chybí v world/index.json.`);
  const x = tx * TILE_SIZE, z = tz * TILE_SIZE;
  const area = multiArea(polygonClipping.intersection(district,
    asPolygon([[x, z], [x + TILE_SIZE, z], [x + TILE_SIZE, z + TILE_SIZE], [x, z + TILE_SIZE]])));
  if (area <= 1) throw new Error(`Dlaždice ${tx}/${tz} neprotíná hranici Prahy 1.`);
  boundaryRows.set(`${tx}/${tz}`, { tx, tz, file, areaM2: area });
}

const sourceInventory = JSON.parse(readFileSync(new URL('./inventory-snapshot.json', import.meta.url), 'utf8'));
const allSheets = sourceInventory.sheets.map(row => row.sheet).filter(sheet => {
  try { buildingSheetSource(sheet); return true; } catch { return false; }
});
function fullWindowSheets(batch) {
  // Začneme všemi známými listy a odstraníme jen ty, které buildingSheetSources označí jako mimo okno.
  // Tím se i pro north/Krav okna vyžádá úplná sada a nikdy se neuplatní vydaná výjimka.
  let sheets = [...allSheets];
  for (let attempt = 0; attempt <= allSheets.length; attempt++) {
    try { return { sheets, sources: buildingSheetSources({ ...batch, sheets }) }; }
    catch (error) {
      const extra = error.message.match(/^List IPR (.+) je mimo okno včetně lemu\.$/);
      if (extra) { sheets = sheets.filter(sheet => sheet !== extra[1]); continue; }
      const missing = error.message.match(/^V okně včetně lemu chybí list IPR (.+)\.$/);
      if (missing && !sheets.includes(missing[1])) { sheets.push(missing[1]); continue; }
      throw error;
    }
  }
  throw new Error(`Nelze určit úplnou množinu listů pro dlaždici ${batch.tile}.`);
}

const shapeCache = new Map(), verifiedSources = new Set(), usedSheetMetadata = new Map();

const tileWindow = ([tx, tz]) => [tx * 500 - 100, tz * 500 - 100, tx * 500 + 600, tz * 500 + 600];
const terrainBytes = readFileSync(join(root, 'public/data/terrain.bin'));
const terrain = decodeTerrain(terrainBytes);
const lod = decodeLod(readFileSync(join(worldDir, 'lod.bin')));
const lodIds = new Set(lod.tiles.flatMap(row => row.buildings.map(building => building.id)));

// Vydané ID (včetně druhých dílů) nesmějí být znovu nárokována novou střechou.
const claimedOsm = new Set(BRIDGES.flatMap(bridge => bridge.ids));
const claimedIpr = new Set(BRIDGES.map(bridge => bridge.iprId));
for (const rows of Object.values(buildingTiles)) for (const row of rows) {
  claimedOsm.add(row.id); if (row.secondOsmId) claimedOsm.add(row.secondOsmId);
  claimedIpr.add(row.iprId); if (row.secondIprId) claimedIpr.add(row.secondIprId);
}

// Dokumentované výjimky jiné než rozpočet výkonu. Neopravujeme profil, kolizi ani rozpor s RÚIAN
// automatickým přidáním střechy. Obecné kontroly níže navíc vylučují překryvy a nejednoznačné párování.
const documentedExclusions = new Map([
  [5144688, 'Truhlářská: sporný profil / odložené napojení (D14).'],
  [158484392, 'Truhlářská: sporný profil / odložené napojení (D14).'],
  [31719677, 'RÚIAN a neověřené dělení dvora (D14).'], [31719678, 'RÚIAN a neověřené dělení dvora (D14).'],
  [30761531, 'Bolzanova: nepotvrzený parter a výškový rozpor (D14).'],
  [42747854, 'Jelení: překryv v detailu se sousedem (D14).'], [42747855, 'Jelení: překryv v detailu se sousedem (D14).'],
  [30763886, 'Senovážné: překryv se třemi dalšími domy (D14).'],
  [161470, 'Truhlářská: nevyřešený překryv se zjednodušeným sousedem 161469 (D14).'],
  [36733870, 'Truhlářská: nevyřešený překryv se zjednodušeným sousedem 161469 (D14).'],
  [179172291, 'Truhlářská: nevyřešený styk se sousedem 35329644 (D14).'],
  [179172304, 'Truhlářská: nevyřešený styk se sousedem 35329644 (D14).'],
  [31773691, 'Jižní Petřín: překryv LOD1 se sousedem 31773710 (D14).'],
  [502724537, 'Jižní Petřín: sporný tvar střechy (D14).'],
  [179173599, 'Truhlářská: slité vrcholy při kvantování (D14).'],
  [141887056, 'Týn: křížení dvou ploch v obou LOD (D14).'],
  [1568419094, 'Východní Nerudova: překryv se sousedem 1568419097 v obou LOD (D16).'],
  [179173605, 'Těšnov: pořadí vrcholů LOD1 nebylo doloženo (před D168).'],
  [32122022, 'Přeshraniční střecha: neověřené pořadí vrcholů LOD1 (D17).'],
  [30091961, 'Neověřené pořadí vrcholů LOD1 (D17).'],
  [29168890, 'Zjednodušený soused zasahuje do obrysu (D17).'],
  [66876, 'Těšnov: po osazení chybí druhý díl (D17).'],
  [30761513, 'Bolzanova: okap pod minimem pro osazení (D17).'],
  [30094065, 'Senovážné: rozpor kót (D17).'], [30094062, 'Senovážné: rozpor kót (D17).'],
  [4440724, 'Nerudova: neprošla kontrolou stupně (D17).'], [140576, 'Nerudova: neprošla kontrolou stupně (D17).'],
  [34169195, 'Žitná: dvojí krytí (D17).'], [31777549, 'Washingtonova: dvojí krytí (D17).'],
  [31777533, 'Washingtonova: střet se sousedy (D17).'],
  [421744461, 'Hradčany: dosud nevyřešené podepření štítu (D17).'],
  [42749114, 'Hradčany: nevyřešená výjimka profilu (D17).'],
  [27853544, 'Centrum: dosud nevyřešený štít (D17).'], [37086998, 'Centrum: dosud nevyřešený štít (D17).'],
  [344866553, 'Centrum: nevyřešený překryv (D17).'], [29168994, 'Klárov: nevyřešené napojení na fasádu (D17).'],
  [179176509, 'Truhlářská: dosud nevyřešený štít (D17).'], [158483797, 'Truhlářská: dosud nevyřešený štít (D17).'],
  [30428742, 'Týn: štít a limit BIN vyžadují samostatnou opravu (D17).'],
  [30279415, 'Centrum: rozdíl kót zůstává k závěrečné kontrole (D17).'],
  [60006, 'Přesah: zjednodušený soused zasahuje do obrysu (D17).'],
]);

const { createServer } = await import('vite');
const vite = await createServer({ root, configFile: false, envFile: false,
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
const reportRows = [], eligible = [], objectBySlot = new Map();
const perTile = new Map();
const tempSlot = i => 1 + i;
let iCounter = 0;
const targetKeys = new Set();
for (const [tx, tz] of P1_TILE_SCOPE) {
  const file = tileFile(tx, tz), section = catalogParts[file];
  const issued = buildingTiles[file] ?? [];
  const batchFile = join(root, `tools/ipr-3d/batches/t_${tx}_${tz}.json`);
  const batchExists = existsSync(batchFile);
  const target = section?.startsWith('p1-') || (!section && !issued.length && !batchExists);
  if (target) targetKeys.add(`${tx}/${tz}`);
  perTile.set(`${tx}/${tz}`, { tx, tz, file, section: section ?? '', issuedCount: issued.length,
    inScope: target, scopeReason: target ? '' : issued.length ? 'vydaná dávka mimo oddílu p1-*; prefix beze změny' : 'oddíl patří jiné MČ' });
}

// Deltas jednotlivých již vydaných roofs are estimated from the exact published geometry,
// replacing each source OSM mesh separately as in the P7/P8 streams.
const { fitIprRoof } = await vite.ssrLoadModule('/src/world/iprRoof.ts');
const { sampleHeight } = await vite.ssrLoadModule('/src/world/heightfield.ts');
const { buildTileGeometry, buildLodGeometry } = await vite.ssrLoadModule('/src/world/buildingGeometry.ts');
const { IPR_LOW_EAVE } = await vite.ssrLoadModule('/src/world/facade.ts');
const { iprLodAdditions } = await vite.ssrLoadModule('/src/world/iprLodAdditions.ts');
const { isChurchBuilding, isHiddenBuilding } = await vite.ssrLoadModule('/src/world/landmarkRules.ts');
const decodedWorld = new Map();
const baseById = (rec, label) => {
  const heights = Array.from({ length: rec.p.length / 2 }, (_, i) => sampleHeight(terrain, rec.p[2 * i], rec.p[2 * i + 1]));
  if (!heights.every(Number.isFinite)) throw new Error(`Chybí terén pod OSM ${rec.id} na ${label}.`);
  return { base: Math.min(...heights), top: Math.max(...heights) + rec.h };
};
const deltaFor = (rec, base, top, placed, lodTile, tx, tz) => {
  const nearBase = buildTileGeometry([{ rec, base, top }], isHiddenBuilding);
  const nearIpr = buildTileGeometry(placed ? [{ rec, base, top, iprRoof: placed.iprRoof }] : [{ rec, base, top }], isHiddenBuilding);
  const near = ((nearIpr?.index?.length ?? 0) - (nearBase?.index?.length ?? 0)) / 3;
  if (!lodTile) return { near, far: 0 };
  const additions = iprLodAdditions(lodTile, decodedWorld.get(`${tx}/${tz}`).buildings,
    placed ? new Map([[rec.id, placed]]) : new Map(), lodIds);
  const lodEntry = lodTile.buildings.find(row => row.id === rec.id) ?? additions?.find(row => row.b.id === rec.id)?.b;
  if (!lodEntry) return { near, far: 0 };
  const args = { b: lodEntry, base, tx, tz };
  const farBase = buildLodGeometry([args], undefined, true);
  const farIpr = buildLodGeometry([args], undefined, true, placed ? new Map([[rec.id, placed]]) : undefined);
  return { near, far: ((farIpr?.index?.length ?? 0) - (farBase?.index?.length ?? 0)) / 3 };
};

try {
  const indexToTile = new Map(P1_TILE_SCOPE.map(([tx, tz], i) => [`${tx}/${tz}`, i]));
  for (const [tx, tz] of P1_TILE_SCOPE) {
    const key = `${tx}/${tz}`, file = tileFile(tx, tz), info = perTile.get(key);
    const rawTile = readFileSync(join(worldDir, file));
    const worldTile = decodeTile(rawTile);
    decodedWorld.set(key, worldTile);
    const records = worldTile.buildings.filter(rec => contains(envelopeCenter(rec.p))).sort((a, b) => a.id - b.id);
    info.osmInDistrict = records.length;
    info.tileObjects = worldTile.buildings.length;
    info.issuedCount = (buildingTiles[file] ?? []).length;
    info.candidates = 0; info.selected = 0; info.baseLod0 = 0; info.baseLod1 = 0;
    info.addLod0 = 0; info.addLod1 = 0; info.baseBinGzip = 0; info.fragments = 0;
    if (!info.inScope) {
      for (const rec of records) reportRows.push({ tile: key, osmId: rec.id, status: 'mimo rozsah', reason: info.scopeReason });
      continue;
    }
    const lodTile = lod.tiles.find(row => row.tx === tx && row.tz === tz);
    const idCount = new Map();
    for (const rec of worldTile.buildings) idCount.set(rec.id, (idCount.get(rec.id) ?? 0) + 1);

    // Read the released prefix from the exact part, decode it in memory, and estimate its per-roof LOD deltas.
    const issued = buildingTiles[file] ?? [];
    if (issued.length) {
      const section = catalogParts[file];
      if (!section?.startsWith('p1-')) throw new Error(`Vydaná dávka ${key} není v oddílu p1-* a nesmí se přestavět.`);
      const manifest = partManifests.get(section);
      const tileEntry = manifest.tiles.find(row => row.file === file || row.file.startsWith(file.replace('.bin', '.')));
      if (!tileEntry) throw new Error(`Manifest ${section} neobsahuje BIN dlaždice ${key}.`);
      const encoded = readFileSync(join(iprDir, tileEntry.file));
      info.baseBinGzip = gzipSync(encoded, { level: 9 }).length;
      const decoded = decodeIprTile(encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength), tx, tz);
      const recById = new Map(worldTile.buildings.map(rec => [rec.id, rec]));
      for (const row of issued) {
        const rec = recById.get(row.id) ?? recById.get(row.secondOsmId);
        const faces = decoded.get(row.slot);
        if (!rec || !faces) throw new Error(`Nelze obnovit vydaný slot ${row.slot} OSM ${row.id} v ${key}.`);
        const { base, top } = baseById(rec, key);
        let iprRoof;
        try { iprRoof = fitIprRoof(rec, faces, base); } catch (error) { throw new Error(`Vydaný slot ${row.slot}: ${error.message}`); }
        if (!iprRoof) throw new Error(`Vydaný slot ${row.slot} neprošel aktuálním fitIprRoof.`);
        const placed = { rec, base, top, iprRoof };
        const delta = deltaFor(rec, base, top, placed, lodTile, tx, tz);
        info.baseLod0 += delta.near; info.baseLod1 += delta.far;
        objectBySlot.set(`${key}/${row.slot}`, { row, rec, base, top, placed, faces });
        reportRows.push({ tile: key, osmId: row.id, iprId: row.iprId, status: 'vydaný prefix', reason: '',
          deltaLod0: delta.near, deltaLod1: delta.far, slot: row.slot });
      }
    }

    const releasedOsmHere = new Set(issued.flatMap(row => [row.id, row.secondOsmId].filter(Boolean)));
    const candidates = records.filter(rec => {
      if (releasedOsmHere.has(rec.id)) return false;
      if (claimedOsm.has(rec.id)) {
        reportRows.push({ tile: key, osmId: rec.id, status: 'vyřazeno',
          reason: 'OSM ID už patří jiné vydané dávce nebo mostu; duplicitní vazbu nelze vydat' });
        return false;
      }
      return true;
    });
    info.candidates = candidates.length;
    const tempRows = [];
    for (const [i, rec] of candidates.entries()) {
      const slot = tempSlot(indexToTile.get(key) * 1000 + i);
      if (idCount.get(rec.id) > 1) {
        reportRows.push({ tile: key, osmId: rec.id, status: 'vyřazeno', reason: `více obrysů se stejným OSM ID (${idCount.get(rec.id)}), bez doloženého dílování` });
        continue;
      }
      const bounds = rec.p.reduce((box, value, j) => {
        if (j % 2 === 0) { box[0] = Math.min(box[0], value); box[2] = Math.max(box[2], value); }
        else { box[1] = Math.min(box[1], value); box[3] = Math.max(box[3], value); }
        return box;
      }, [Infinity, Infinity, -Infinity, -Infinity]);
      tempRows.push({ slot, id: rec.id, rec, bounds });
    }
    const batch = { tile: [tx, tz], bounds: tileWindow([tx, tz]) };
    const { sheets, sources } = fullWindowSheets(batch);
    for (const source of sources) {
      if (!verifiedSources.has(source.sheet)) {
        const digest = await fileDigest(join(raw, source.file));
        if (digest.bytes !== source.bytes || digest.sha256 !== source.sha256) throw new Error(`Nesouhlasí připnutý list ${source.sheet}.`);
        checkSheetMembers(source.sheet, execFileSync('unzip', ['-Z1', join(raw, source.file)], { encoding: 'utf8' }).split(/\r?\n/));
        verifiedSources.add(source.sheet);
        usedSheetMetadata.set(source.sheet, { sheet: source.sheet, file: source.file, bytes: digest.bytes, sha256: digest.sha256, url: source.url });
      }
    }
    batch.sheets = sheets;
    let objects;
    if (tempRows.length) {
      const box = krovakBounds(batch.bounds);
      const groups = sources.map(source => {
        const cacheKey = source.sheet;
        if (!shapeCache.has(cacheKey)) shapeCache.set(cacheKey, openShapeArchive(join(raw, source.file), source.stem));
        return { sheet: cacheKey, records: shapeCache.get(cacheKey)(box) };
      });
      objects = prepareSheetObjects(groups, terrain.waterLevelAsl);
    } else objects = [];
    const selection = tempRows.map(({ slot, id }) => ({ slot, id }));
    const { rows: matches } = tempRows.length ? matchBuildingWindow(worldDir, batch, objects, selection) : { rows: [] };
    const matched = acceptedObjects(matches, objects);
    const matchBySlot = new Map(matches.map(row => [row.slot, row]));
    const objectByTemp = new Map(matched.map(object => [object.slot, object]));
    const inScope = [];
    for (const { slot, id: osmId, rec } of tempRows) {
      const match = matchBySlot.get(slot), object = objectByTemp.get(slot), best = match?.candidates?.[0];
      const baseRow = { tile: key, osmId, iprId: best?.id ?? '', status: 'vyřazeno', reason: '',
        iou: best?.iou ?? '', offsetM: best?.offset ?? '', gap: best && match.candidates[1] ? best.iou - match.candidates[1].iou : '',
        areaM2: multiArea(buildingFootprint(rec)), deltaLod0: '', deltaLod1: '', binGzip: '', benefitPerCost: '', slot: '' };
      const skip = reason => { baseRow.reason = reason; reportRows.push(baseRow); };
      if (documentedExclusions.has(osmId)) { skip(documentedExclusions.get(osmId)); continue; }
      if (match?.status !== 'accepted') { skip(match?.reason ?? 'chybí výsledek párování'); continue; }
      if (!object) { skip(match?.reason ?? 'neplatná nosná geometrie'); continue; }
      if (isHiddenBuilding(rec)) { skip('vlastní model památky má přednost'); continue; }
      const claimed = object.id;
      if (claimedIpr.has(claimed)) { skip(`ID_BUD ${claimed} už má slot ve vydané dávce`); continue; }
      const { base, top } = baseById(rec, key);
      let roof;
      try { roof = fitIprRoof(rec, object.faces, base); } catch (error) { skip(`fitIprRoof: ${error.message}`); continue; }
      if (!roof) {
        const minY = Math.min(...object.faces.filter(face => face.kind === 1).flatMap(face => face.points.map(point => point[1])));
        skip(minY < base + IPR_LOW_EAVE ? `IPR_LOW_EAVE (${(minY - base).toFixed(2)} m < ${IPR_LOW_EAVE} m)` : 'fitIprRoof odmítl nosnou geometrii');
        continue;
      }
      const candidate = { ...object, slot: 30000 + iCounter++ };
      let encoded, binGzip;
      try {
        encoded = encodeBuildingTiles([candidate], { borders: new Map(), compactAbove: 16 * 1024 });
        if (encoded.length !== 1 || encoded[0].file !== file) { skip(`přesah střechy mimo dlaždici ${key}`); continue; }
        const packed = packIprFile(encoded[0].bytes);
        binGzip = gzipSync(packed, { level: 9 }).length;
        if (binGzip > P1B_LIMITS.binGzipBytes) { skip(`samostatný BIN gzip ${binGzip} B > 16 KiB`); continue; }
      } catch (error) { skip(`kvantování/obal IPR3: ${error.message}`); continue; }
      const decodedFaces = decodeIprTile(Uint8Array.from(encoded[0].bytes).buffer, tx, tz).get(candidate.slot);
      const quantizedRoof = fitIprRoof(rec, decodedFaces, base);
      if (!quantizedRoof) { skip('fitIprRoof selhal po kvantování IPR3'); continue; }
      const placed = { rec, base, top, iprRoof: quantizedRoof };
      const lodMode = lodTile?.buildings.some(row => row.id === osmId) ? 'výměna LOD1'
        : iprLodAdditions(lodTile, worldTile.buildings, new Map([[osmId, placed]]), lodIds)?.some(row => row.b.id === osmId)
          ? 'doplnění LOD1' : '';
      if (!lodMode) {
        const reason = rec.minH ? 'LOD1: min_height' : rec.holes?.length ? 'LOD1: otvory půdorysu'
          : isChurchBuilding(rec) ? 'LOD1: kostelní geometrie' : !lodTile ? 'LOD1: chybí dlaždice'
            : 'LOD1: pravidlo doplnění';
        skip(reason); continue;
      }
      const delta = deltaFor(rec, base, top, placed, lodTile, tx, tz);
      const areaM2 = baseRow.areaM2;
      const benefit = benefitPerCost({ areaM2, gzipBytes: binGzip, cameraTriangles: Math.max(0, delta.near, delta.far) });
      Object.assign(baseRow, { status: 'kandidát', reason: `${lodMode}; zdroj i kvantovaná střecha prošly fitIprRoof; kolize OSM zůstávají beze změny`,
        deltaLod0: delta.near, deltaLod1: delta.far, binGzip, benefitPerCost: benefit,
        iprId: object.id, dates: object.dates, sourceSheets: sheets });
      inScope.push({ key: tempRows.find(row => row.slot === slot).rec.id, osmId, tile: [tx, tz], rec,
        row: baseRow, object: { ...candidate, slot: 0 }, areaM2, binGzipBytes: binGzip,
        lod0Triangles: delta.near, lod1Triangles: delta.far, benefitPerCost: benefit,
        singleTile: encoded[0] });
      reportRows.push(baseRow);
    }
    // Defer global duplicates until every tile has been inventoried.
    eligible.push(...inScope);
    const currentManifest = info.inScope && info.section ? partManifests.get(info.section) : undefined;
    const tileEntry = currentManifest?.tiles.find(row => row.file === file || row.file.startsWith(file.replace('.bin', '.')));
    info.baseBinGzip = info.baseBinGzip || (tileEntry ? gzipSync(readFileSync(join(iprDir, tileEntry.file)), { level: 9 }).length : 0);
    info.currentPartGzip = info.section ? gzipSync(readFileSync(join(iprDir, `manifest.${info.section}.json`)), { level: 9 }).length +
      gzipSync(readFileSync(join(iprDir, `osm-links.${info.section}.json`)), { level: 9 }).length : 0;
    info.sheets = sheets;
  }

  // A single candidate may not claim an OSM or IPR building already eligible in another tile.
  const multiOsm = new Map(), multiIpr = new Map();
  for (const entry of eligible) {
    multiOsm.set(entry.osmId, [...(multiOsm.get(entry.osmId) ?? []), entry]);
    multiIpr.set(entry.object.id, [...(multiIpr.get(entry.object.id) ?? []), entry]);
  }
  const disputed = new Map();
  for (const [id, rows] of multiOsm) if (rows.length > 1) for (const row of rows) disputed.set(row, `OSM ${id} se opakuje ve více dlaždicích.`);
  for (const [id, rows] of multiIpr) if (rows.length > 1) for (const row of rows) disputed.set(row, `ID_BUD ${id} má dvojí nárok v oddílu.`);
  for (const [row, reason] of disputed) { row.row.status = 'vyřazeno'; row.row.reason = reason; }
  const valid = eligible.filter(row => !disputed.has(row));

  // Variant B: rank by benefit/cost as P7/P8 streams; sum LOD0/LOD1 separately, reserving 64 LOD1 tris.
  const selectedByTile = new Map([...targetKeys].map(key => [key, []]));
  const blocked = new Map();
  for (const entry of rankByBenefit(valid)) {
    const key = `${entry.tile[0]}/${entry.tile[1]}`, info = perTile.get(key), selected = selectedByTile.get(key);
    if (info.issuedCount + selected.length >= P1B_LIMITS.objectsPerTile) { blocked.set(entry, 'limit 128 objektů na dlaždici'); continue; }
    const lod0 = info.baseLod0 + selected.reduce((sum, row) => sum + row.lod0Triangles, 0) + entry.lod0Triangles;
    const lod1 = info.baseLod1 + selected.reduce((sum, row) => sum + row.lod1Triangles, 0) + entry.lod1Triangles;
    if (lod0 > P1B_LIMITS.lod0 || lod1 > P1B_LIMITS.lod1 - P1B_LIMITS.lod1Margin) {
      blocked.set(entry, `limit varianta B: ΔLOD0 ${lod0}, ΔLOD1 ${lod1}; strop LOD1 ${P1B_LIMITS.lod1 - P1B_LIMITS.lod1Margin}`); continue;
    }
    const bin = info.baseBinGzip + selected.reduce((sum, row) => sum + row.binGzipBytes, 0) + entry.binGzipBytes;
    if (bin > P1B_LIMITS.binGzipBytes) { blocked.set(entry, `limit BIN 16 KiB (konzervativní součet ${bin} B)`); continue; }
    selected.push(entry);
  }
  for (const [key, rows] of selectedByTile) {
    const info = perTile.get(key);
    info.selected = rows.length;
    info.addLod0 = rows.reduce((sum, row) => sum + row.lod0Triangles, 0);
    info.addLod1 = rows.reduce((sum, row) => sum + row.lod1Triangles, 0);
    for (const row of rows) {
      row.row.status = 'vybráno'; row.row.reason = 'jednoznačná shoda; limit LOD0/LOD1 varianty B, 64 tris rezerva LOD1, limity BIN/objektů';
    }
  }
  for (const [entry, reason] of blocked) { entry.row.status = 'vyřazeno'; entry.row.reason = reason; }

  // Group tiles with positive additions. First try to append to their current section; create a new p1-NN only
  // when that complete part would exceed 48 KiB. Old rows remain the prefix and keep their slot numbers.
  const groupTiles = [...selectedByTile].filter(([, rows]) => rows.length).map(([key]) => perTile.get(key))
    .sort((a, b) => a.section.localeCompare(b.section) || a.tz - b.tz || a.tx - b.tx);
  function sectionEstimateNew(tiles) {
    const oldObjects = [], oldBuildings = [], manifestTiles = [], linkSources = {}, allRows = [];
    let binGzip = 0, oldFragments = 0;
    for (const info of tiles) {
      const key = `${info.tx}/${info.tz}`, part = info.section, file = info.file;
      const manifest = partManifests.get(part) ?? partManifests.get(partNames[0]);
      const links = partLinks.get(part) ?? partLinks.get(partNames[0]);
      const current = buildingTiles[file] ?? [], slots = new Set(current.map(row => row.slot));
      const objects = manifest.objects.filter(row => slots.has(row.slot));
      const buildingLinks = links.buildings.filter(row => slots.has(row.slot));
      oldObjects.push(...objects); oldBuildings.push(...buildingLinks);
      Object.assign(linkSources, links.sources ?? {});
      const tileEntry = manifest.tiles.find(row => row.file === file || row.file.startsWith(file.replace('.bin', '.')));
      if (tileEntry) {
        const encoded = readFileSync(join(iprDir, tileEntry.file));
        binGzip += gzipSync(encoded, { level: 9 }).length;
        decodeIprTile(encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength), info.tx, info.tz);
      }
      // Every published IPRB file has already passed decoder checks; additions are constrained inside one tile.
      oldFragments += 0;
      const added = selectedByTile.get(key);
      for (const entry of added) {
        allRows.push(entry);
        binGzip += entry.binGzipBytes;
      }
      const addSlots = added.map((row, i) => row.slot ?? P1B_FIRST_SLOT + allRows.length + i);
      const baseEntry = tileEntry ?? { file, slots: [], bytes: 0, triangles: 0, vertices: 0, sha256: '0'.repeat(64) };
      manifestTiles.push({ ...baseEntry, slots: [...baseEntry.slots, ...addSlots].sort((a, b) => a - b),
        bytes: baseEntry.bytes + added.reduce((sum, row) => sum + row.singleTile.bytes.length, 0),
        triangles: baseEntry.triangles + added.reduce((sum, row) => sum + row.singleTile.triangles, 0),
        vertices: baseEntry.vertices + added.reduce((sum, row) => sum + row.singleTile.vertices, 0) });
    }
    const sampleSection = tiles[0]?.section;
    const baseManifest = partManifests.get(sampleSection) ?? partManifests.get(partNames[0]);
    const baseLinks = partLinks.get(sampleSection) ?? partLinks.get(partNames[0]);
    const metadata = [...new Set(tiles.flatMap(info => info.sheets ?? []))].sort();
    for (const sheet of metadata) if (usedSheetMetadata.has(sheet)) linkSources[sheet] = usedSheetMetadata.get(sheet);
    const additions = allRows.map((row, i) => ({ slot: row.slot ?? P1B_FIRST_SLOT + i, id: row.object.id, dates: row.object.dates }));
    const linksAdditions = allRows.map((row, i) => ({ slot: row.slot ?? P1B_FIRST_SLOT + i, id: row.osmId }));
    const manifest = { ...baseManifest, objects: [...oldObjects, ...additions].sort((a, b) => a.slot - b.slot),
      tiles: manifestTiles.sort((a, b) => a.file.localeCompare(b.file)) };
    const links = { ...baseLinks, sources: linkSources, buildings: [...oldBuildings, ...linksAdditions].sort((a, b) => a.slot - b.slot), bridges: [] };
    const jsonBytes = gzipSync(Buffer.from(json(manifest)), { level: 9 }).length +
      gzipSync(Buffer.from(json(links)), { level: 9 }).length;
    return { estimate: binGzip + jsonBytes, binGzip, jsonGzip: jsonBytes, oldFragments };
  }
  function sectionEstimateExisting(section, tiles) {
    const manifest = JSON.parse(JSON.stringify(partManifests.get(section)));
    const links = JSON.parse(JSON.stringify(partLinks.get(section)));
    let binGzip = 0;
    for (const tile of manifest.tiles) binGzip += gzipSync(readFileSync(join(iprDir, tile.file)), { level: 9 }).length;
    let addedGzip = 0, serial = 0;
    for (const info of tiles) {
      const key = `${info.tx}/${info.tz}`, additions = selectedByTile.get(key);
      const entry = manifest.tiles.find(row => row.file === info.file || row.file.startsWith(info.file.replace('.bin', '.')));
      if (!entry) throw new Error(`Oddíl ${section} nemá tile ${key}.`);
      const slots = additions.map(row => row.slot ?? P1B_FIRST_SLOT + serial++);
      entry.slots = [...entry.slots, ...slots].sort((a, b) => a - b);
      entry.bytes += additions.reduce((sum, row) => sum + row.singleTile.bytes.length, 0);
      entry.vertices += additions.reduce((sum, row) => sum + row.singleTile.vertices, 0);
      entry.triangles += additions.reduce((sum, row) => sum + row.singleTile.triangles, 0);
      // SHA je stejně dlouhý; obsah se v tomto odhadu nepoužívá.
      entry.sha256 = '0'.repeat(64);
      for (const row of additions) {
        addedGzip += row.binGzipBytes;
        const slot = row.slot ?? P1B_FIRST_SLOT + serial++;
        manifest.objects.push({ slot, id: row.object.id, dates: row.object.dates });
        links.buildings.push({ slot, id: row.osmId });
      }
    }
    const sourceSheets = [...new Set(tiles.flatMap(info => info.sheets ?? []))];
    for (const info of tiles) {
      const key = `${info.tx}/${info.tz}`;
      if (!selectedByTile.get(key).length) continue;
      for (const sheet of sourceSheets) {
        const metadata = usedSheetMetadata.get(sheet);
        if (metadata) links.sources[`buildings/${sheet}`] = metadata;
      }
    }
    manifest.objects.sort((a, b) => a.slot - b.slot);
    links.buildings.sort((a, b) => a.slot - b.slot);
    const jsonGzip = gzipSync(Buffer.from(json(manifest)), { level: 9 }).length +
      gzipSync(Buffer.from(json(links)), { level: 9 }).length;
    return { estimate: binGzip + addedGzip + jsonGzip, binGzip: binGzip + addedGzip, jsonGzip, oldFragments: 0 };
  }
  const planGroup = tiles => {
    const sections = [...new Set(tiles.map(info => info.section).filter(Boolean))];
    if (sections.length === 1 && partManifests.has(sections[0])) {
      const estimate = sectionEstimateExisting(sections[0], tiles);
      if (estimate.estimate <= P1B_LIMITS.sectionGzipBytes) return { section: sections[0], estimate, reuse: true };
    }
    return { section: '', estimate: sectionEstimateNew(tiles), reuse: false };
  };
  const groups = [];
  for (const info of groupTiles) {
    let group = groups.at(-1);
    if (!group || group.tiles.length >= 4) { groups.push({ tiles: [info], plan: planGroup([info]) }); continue; }
    const trial = [...group.tiles, info], plan = planGroup(trial);
    if (plan.estimate.estimate <= P1B_LIMITS.sectionGzipBytes) { group.tiles.push(info); group.plan = plan; }
    else groups.push({ tiles: [info], plan: planGroup([info]) });
  }
  if (groups.length > 1 && groups.at(-1).tiles.length === 1 && groups.at(-2).tiles.length < 4) {
    const last = groups.at(-1).tiles[0], previous = groups.at(-2), trial = [...previous.tiles, last], plan = planGroup(trial);
    if (plan.estimate.estimate <= P1B_LIMITS.sectionGzipBytes) { previous.tiles.push(last); previous.plan = plan; groups.pop(); }
  }
  const streams = [];
  let newSection = 8;
  for (const [i, group] of groups.entries()) {
    const n = i + 1, infos = group.tiles;
    const section = group.plan.reuse ? group.plan.section : `p1-${String(newSection++).padStart(2, '0')}`;
    const slotStart = P1B_FIRST_SLOT + i * P1B_SLOT_BLOCK_SIZE;
    if (slotStart + P1B_SLOT_BLOCK_SIZE - 1 > P1B_SLOT_FREE_RANGE[1]) throw new Error('Došly volné sloty P1B.');
    const selected = infos.flatMap(info => selectedByTile.get(`${info.tx}/${info.tz}`));
    if (selected.length > P1B_SLOT_BLOCK_SIZE) throw new Error(`${section}: blok 256 slotů nestačí pro ${selected.length} střech.`);
    selected.sort((a, b) => a.tile[1] - b.tile[1] || a.tile[0] - b.tile[0] || b.benefitPerCost - a.benefitPerCost || a.osmId - b.osmId);
    selected.forEach((entry, j) => { entry.slot = slotStart + j; entry.row.slot = entry.slot; });
    const plan = planGroup(infos), estimate = plan.estimate;
    if (estimate.estimate > P1B_LIMITS.sectionGzipBytes) throw new Error(`${section}: odhad oddílu ${estimate.estimate} B překračuje 48 KiB; rozdělení selhalo.`);
    streams.push({ stream: `P1B-${String(n).padStart(2, '0')}`, section,
      slots: [slotStart, slotStart + P1B_SLOT_BLOCK_SIZE - 1], tiles: infos.map(info => [info.tx, info.tz]),
      roofs: selected.length, sectionGzipEstimate: estimate.estimate,
      tileGzipEstimate: Object.fromEntries(infos.map(info => [`${info.tx}/${info.tz}`,
        info.baseBinGzip + selectedByTile.get(`${info.tx}/${info.tz}`).reduce((sum, row) => sum + row.binGzipBytes, 0)])) });
  }

  // Materialize the final per-building and per-tile inventories; no batch, BIN or manifest is written.
  for (const row of reportRows) {
    if (row.status === 'kandidát') { row.status = 'vyřazeno'; row.reason = blocked.get(valid.find(entry => entry.row === row)) ?? 'limit oddílu nebo pořadí přínos/cena'; }
  }
  const tileTsv = ['dlaždice\toddíl nyní\tstav\tbudovy P1\tvydané\tkandidáti\tvybrané\tΔLOD0 vydané\tΔLOD1 vydané\tΔLOD0 nové\tΔLOD1 nové\tBIN nyní gzip B\tBIN odhad B\tsloty nových\tproud\toddíl nový\tlisty',
    ...[...perTile.values()].map(info => {
      const stream = streams.find(row => row.tiles.some(tile => tile[0] === info.tx && tile[1] === info.tz));
      const rows = selectedByTile.get(`${info.tx}/${info.tz}`) ?? [];
      const slots = rows.length ? `${Math.min(...rows.map(row => row.slot))}-${Math.max(...rows.map(row => row.slot))}` : '';
      return [info.tx + '/' + info.tz, info.section, info.inScope ? 'rozsah' : 'mimo rozsah', info.osmInDistrict ?? 0,
        info.issuedCount, info.candidates ?? 0, info.selected ?? 0, info.baseLod0 ?? 0, info.baseLod1 ?? 0,
        info.addLod0 ?? 0, info.addLod1 ?? 0, info.baseBinGzip ?? 0,
        info.selected ? info.baseBinGzip + rows.reduce((sum, row) => sum + row.binGzipBytes, 0) : info.baseBinGzip ?? 0,
        slots, stream?.stream ?? '', stream?.section ?? '', (info.sheets ?? []).join(',')].join('\t');
    })].join('\n') + '\n';
  const buildingTsv = ['dlaždice\tOSM ID\tIPR ID\tstav\tIoU\todstup m\tnáskok IoU\tΔLOD0\tΔLOD1\tBIN gzip B\tpřínos/cena\tslot\tdůvod',
    ...reportRows.sort((a, b) => a.tile.localeCompare(b.tile, 'cs', { numeric: true }) || Number(a.osmId) - Number(b.osmId))
      .map(row => [row.tile, row.osmId ?? '', row.iprId ?? '', row.status, row.iou ?? '', row.offsetM ?? '', row.gap ?? '',
        row.deltaLod0 ?? '', row.deltaLod1 ?? '', row.binGzip ?? '', row.benefitPerCost ?? '', row.slot ?? '', row.reason ?? '']
        .map(value => String(value).replace(/[\t\r\n]/g, ' ')).join('\t'))].join('\n') + '\n';
  const totalSelected = streams.reduce((sum, row) => sum + row.roofs, 0);
  const counts = Object.fromEntries([...new Set(reportRows.map(row => row.reason || row.status))].map(reason => [reason,
    reportRows.filter(row => (row.reason || row.status) === reason).length]));
  const inventory = { version: 1, base: 'origin/main', boundarySha256: boundarySha256, rules: P1B_LIMITS,
    tileScope: [...perTile.values()].map(info => ({ tile: [info.tx, info.tz], areaM2: boundaryRows.get(`${info.tx}/${info.tz}`).areaM2,
      section: info.section || null, inScope: info.inScope, scopeReason: info.scopeReason || null,
      buildings: info.osmInDistrict ?? 0, issued: info.issuedCount, candidates: info.candidates ?? 0, selected: info.selected ?? 0,
      issuedLod0: info.baseLod0 ?? 0, issuedLod1: info.baseLod1 ?? 0, addLod0: info.addLod0 ?? 0, addLod1: info.addLod1 ?? 0,
      binGzip: info.baseBinGzip ?? 0, sheets: info.sheets ?? [] })),
    streams, selected: valid.filter(entry => entry.row.status === 'vybráno').map(entry => ({ tile: entry.tile, id: entry.osmId,
      iprId: entry.object.id, deltaLod0: entry.lod0Triangles, deltaLod1: entry.lod1Triangles,
      binGzip: entry.binGzipBytes, slot: entry.slot, stream: streams.find(row => row.tiles.some(tile => tile[0] === entry.tile[0] && tile[1] === entry.tile[1]))?.stream })),
    counts, candidates: reportRows };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'P1B-po-budovach.tsv'), buildingTsv);
  writeFileSync(join(outDir, 'P1B-po-dlazdicich.tsv'), tileTsv);
  writeFileSync(join(outDir, 'P1B-inventura.json'), json(inventory));
  writeFileSync(join(outDir, 'p1b-streams.json'), json({ version: 1, district: 'Praha 1', districtCode: 500054,
    freeSlotRange: P1B_SLOT_FREE_RANGE, slotBlockSize: P1B_SLOT_BLOCK_SIZE, streams }));
  console.log(JSON.stringify({ boundarySha256, P1tiles: P1_TILE_SCOPE.length, inScopeTiles: targetKeys.size,
    candidates: valid.length, roofs: totalSelected, streams, counts }, null, 2));
} finally {
  await vite.close();
}
