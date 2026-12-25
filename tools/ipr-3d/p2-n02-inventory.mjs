// Praha 2, pracovní oddíl p2-02. Hromadný průchod nad aktuálním světem a
// řetězcem párování Prahy 1; surové archivy i výstup TSV zůstávají offline.
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import polygonClipping from 'polygon-clipping';
import { decodeLod, decodeTerrain, decodeTile, TILE_SIZE, tileFile } from '../../src/data/worldCodec.mjs';
import { IPR3_MAX_OBJECTS } from '../../src/data/ipr3dCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield.ts';
import { buildLodGeometry } from '../../src/world/buildingGeometry.ts';
import { fitIprRoof } from '../../src/world/iprRoof.ts';
import { IPR_LOW_EAVE, IPR_MIN_EAVE, iprPlainFacade } from '../../src/world/facade.ts';
import { iprLodAdditions, lodBuildingIds } from '../../src/world/iprLodAdditions.ts';
import { collectIprLodNeighbours } from '../../src/world/iprLodSeams.ts';
import { acceptedObjects, matchBuildings } from './pilot.mjs';
import { buildingSheetSources, checkSheetMembers, prepareSheetObjects } from './building-sheets.mjs';
import { readShapeArchive } from './shapefile.mjs';
import { fileDigest } from './sources.mjs';
import { krovakBounds } from './projection.mjs';
import { asPolygon, inRing, multiArea } from './geometry.mjs';
import { encodeTiles } from './tiles.mjs';
import { packIprFile } from './file-pack.mjs';
import { toLocal } from '../lib/proj.mjs';
import { chooseRoofCandidates, mappingsOutsideSection, roofBenefit, roofScorePerPrice, toTsv } from './p2-n02-selection.mjs';

const AREA = 500089;
const SECTION = 'p2-02';
const MY_TILES = [[2, 3]]; // Opravené zadání: jediná dlaždice světa x=2, z=3.
const FIRST_SLOT = 5000 + 1 * 128; // p2-02: 128-slotový blok po p2-01.
const COMPETITOR_MARGIN = 150; // D187: soutěž v lemu 150 m.
// Mez sestavy: konzervativní součet viditelných trojúhelníků LOD0 a LOD1 ≤ +2 000 v kameře
// (jako N05, N07, N10, N11). Rezerva LOD1 se generuje z dávky (IPR_LOD_RESERVE_WRITE=1),
// výběr proto neomezuje.
const MAX_LOCAL_PROXY_TRIANGLES = 2_000;
const SHEETS_BY_FILE = { 't_2_3.bin': ['56-2'] };
const TILE_GZIP_LIMIT = 16 * 1024;
const SECTION_GZIP_LIMIT = 48 * 1024;
const HASH = bytes => createHash('sha256').update(bytes).digest('hex');
const rectOf = p => {
  const xs = [], zs = [];
  for (let i = 0; i < p.length; i += 2) { xs.push(p[i]); zs.push(p[i + 1]); }
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
};
const intersects = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
function districtPolygon(feature) {
  const polygons = feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
  if (!['Polygon', 'MultiPolygon'].includes(feature.geometry.type)) throw new Error('Hranice Prahy 2 není polygon.');
  return polygons.map(poly => poly.map(ring => ring.map(([lon, lat]) => toLocal(lat, lon))));
}


function readArgs(argv) {
  const get = key => argv.find(a => a.startsWith(`--${key}=`))?.slice(key.length + 3);
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  return {
    root,
    raw: resolve(get('raw') ?? join(root, 'data-raw')),
    district: resolve(get('district') ?? 'praha2.geojson'),
    out: resolve(get('out') ?? 'test-results/p2-n02'),
    writeBatches: argv.includes('--write-batches'),
    writePreview: argv.includes('--write-preview'),
  };
}

function windowForTile([tx, tz]) {
  return [tx * TILE_SIZE - COMPETITOR_MARGIN, tz * TILE_SIZE - COMPETITOR_MARGIN,
    (tx + 1) * TILE_SIZE + COMPETITOR_MARGIN, (tz + 1) * TILE_SIZE + COMPETITOR_MARGIN];
}



function getObjectArea(object) { return multiArea(object.footprint ?? []); }

function matchTileWindow(universe, targets, bounds, objects, tile) {
  const near = universe.filter(r => intersects(r.box, bounds));
  const position = new Map(near.map((r, i) => [`${r.file}:${r.index}`, i]));
  const input = near.map((r, i) => ({ ...r.b, file: r.file, osmId: r.b.id,
    sourceKey: `${r.file}:${r.index}`, id: i + 1, slot: i + 1 }));
  const all = matchBuildings(input, objects, input);
  const index = new Map(all.map(row => [row.slot, row]));
  const rows = targets.map(target => {
    const i = position.get(`${target.file}:${target.index}`);
    if (i === undefined) throw new Error(`OSM ${target.b.id} je mimo párovací okno ${tile}.`);
    const match = index.get(i + 1);
    return { ...match, slot: target.index + 1, osmIds: [target.b.id], sourceKey: `${target.file}:${target.index}` };
  });
  return { rows, outlineCount: input.length };
}

function makeBorderProof(object, ownerTile) {
  const unwrapped = encodeTiles([object]);
  const touched = [...new Set(unwrapped.map(f => f.file))];
  if (touched.length === 1 && touched[0] === ownerTile) return { proof: null, reason: null };
  const neighbour = touched.find(f => f !== ownerTile);
  return { proof: null, reason: `Přesah do ${neighbour}; schválený důkaz hranice v border-roofs.mjs chybí.` };
}

function packSelection(objects, proofs) {
  const borders = new Map(proofs.map(p => [p.slot, p]));
  return encodeTiles(objects, { borders });
}

function packedCosts(files) {
  return files.map(f => {
    const packed = packIprFile(f.bytes);
    return { file: f.file, slots: f.slots, triangles: f.triangles, bytes: f.bytes.length,
      gzipBytes: gzipSync(packed, { level: 9 }).length, packedBytes: packed.length };
  });
}

function estimateVisibleTriangles(object, roof) {
  // Konzervativní cenový proxy pro prolnutí obou LOD. Konečné +tris se
  // přijímá jen z kamer v Chromium/Firefox; toto číslo neoznačujeme za měření.
  return roof.near.length + roof.far.length + roof.details.length + roof.risers.length + roof.farRisers.length;
}

const lodBaseline = new Map();
function measureLod1Growth(file, rows, terrain, { lodByKey, osmByFile, lodIds }) {
  const height = (x, z) => sampleHeight(terrain, x, z);
  const [tx, tz] = file.match(/^t_(-?\d+)_(-?\d+)\.bin$/).slice(1).map(Number);
  const localLod = lodByKey.get(`${tx},${tz}`);
  const sourceBuildings = osmByFile.get(file).buildings;
  let baseline = lodBaseline.get(file);
  if (!baseline) {
    const lodRows = localLod.buildings.map(b => {
      const values = Array.from({ length: b.p.length / 2 }, (_, i) => height(b.p[i * 2], b.p[i * 2 + 1]));
      const base = Math.min(...values), max = Math.max(...values);
      return { b: { ...b, h: b.h + max - base }, base, tx, tz };
    });
    const geometry = buildLodGeometry(lodRows, height, true);
    if (!geometry) throw new Error(`Chybí výchozí LOD1 geometrie dlaždice ${file}.`);
    baseline = { rows: lodRows, vertices: geometry.position.length / 3, indices: geometry.index.length };
    lodBaseline.set(file, baseline);
  }
  const placements = new Map(rows.map(r => [r.osmId, r.lodPlacement]));
  const additions = iprLodAdditions(localLod, sourceBuildings, placements, lodIds);
  const neighbours = collectIprLodNeighbours(sourceBuildings, [...placements.values()].map(p => p.rec));
  const geometry = buildLodGeometry([...baseline.rows, ...additions], height, true, placements, neighbours);
  if (!geometry) throw new Error(`Chybí výsledná LOD1 geometrie dlaždice ${file}.`);
  return {
    vertices: Math.max(0, geometry.position.length / 3 - baseline.vertices),
    indices: Math.max(0, geometry.index.length - baseline.indices),
  };
}

async function main() {
  const args = readArgs(process.argv.slice(2));
  const worldDir = join(args.root, 'public/data/world');
  const rawIpr = join(args.raw, 'ipr-3d');
  const districtFeatures = JSON.parse(readFileSync(args.district, 'utf8')).features ?? [];
  const feature = districtFeatures.find(f => f.properties?.kod_mc === AREA);
  if (!feature) throw new Error('V geoportálovém výřezu chybí Praha 2 (kod_mc=500089).');
  const district = districtPolygon(feature);
  const catalog = JSON.parse(readFileSync(join(args.root, 'tools/ipr-3d/inventory-snapshot.json'), 'utf8'));
  const inventorySheets = new Map(catalog.sheets.filter(s => s.url).map(s => [s.sheet, s]));
  const { list } = JSON.parse(readFileSync(join(worldDir, 'index.json'), 'utf8'));
  const tiles = MY_TILES.map(([tx, tz]) => ({ tx, tz }));
  const partition = { ordered: tiles, tiles, start: 0, end: tiles.length };
  const ownFiles = new Set(partition.tiles.map(({ tx, tz }) => tileFile(tx, tz)));
  const osmByFile = new Map();
  const osmUniverse = [];
  const targetRows = [];
  for (const [tx, tz] of list) {
    const file = tileFile(tx, tz), tile = decodeTile(readFileSync(join(worldDir, file)));
    if (tile.tx !== tx || tile.tz !== tz) throw new Error(`Neodpovídá obálka dlaždice ${file}.`);
    osmByFile.set(file, tile);
    for (let i = 0; i < tile.buildings.length; i++) {
      const b = tile.buildings[i], box = rectOf(b.p), row = { file, tx, tz, index: i, b, box };
      osmUniverse.push(row);
      if (!ownFiles.has(file)) continue;
      const center = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
      if (district.some(([outer, ...holes]) => inRing(center, outer) && !holes.some(h => inRing(center, h)))) targetRows.push(row);
    }
  }

  for (const t of partition.ordered) {
    const x = t.tx * TILE_SIZE, z = t.tz * TILE_SIZE;
    t.areaM2 = multiArea(polygonClipping.intersection(district,
      asPolygon([[x, z], [x + TILE_SIZE, z], [x + TILE_SIZE, z + TILE_SIZE], [x, z + TILE_SIZE]])));
    t.records = targetRows.filter(r => r.tx === t.tx && r.tz === t.tz).length;
  }
  const duplicateIdsByFile = new Map();
  for (const tile of partition.tiles) {
    const file = tileFile(tile.tx, tile.tz), counts = new Map();
    for (const row of targetRows.filter(r => r.file === file)) counts.set(row.b.id, (counts.get(row.b.id) ?? 0) + 1);
    duplicateIdsByFile.set(file, new Set([...counts].filter(([, count]) => count > 1).map(([id]) => id)));
  }
  const boundsByFile = new Map(partition.tiles.map(t => [tileFile(t.tx, t.tz), windowForTile([t.tx, t.tz])]));
  // Listy okna ověří sdílený buildingSheetSources: přijme jen přesnou množinu listů,
  // kterou okno s lemem protíná (náhrada klad-5000 z původního proudu).
  const sheetsByFile = new Map();
  const allSheetCodes = new Set();
  for (const [file, bounds] of boundsByFile) {
    const [tx, tz] = file.match(/^t_(-?\d+)_(-?\d+)\.bin$/).slice(1).map(Number);
    const sheets = SHEETS_BY_FILE[file];
    if (!sheets) throw new Error(`Pro ${file} nejsou určené listy IPR.`);
    buildingSheetSources({ tile: [tx, tz], bounds, sheets });
    for (const sheet of sheets) allSheetCodes.add(sheet);
    sheetsByFile.set(file, [...sheets]);
  }
  const sourceList = [];
  for (const code of [...allSheetCodes].sort()) {
    const row = inventorySheets.get(code);
    if (!row || !row.url || !row.bytes || !row.sha256) throw new Error(`Chybí archiv listu ${code} v inventory-snapshot.json.`);
    sourceList.push({ sheet: code, ...row, file: row.name + '.zip', revision: '2020-07-17', date: '2023-11-20' });
  }
  if (!sourceList.length) throw new Error('Rozsah p2-02 nevyžaduje žádný dostupný list IPR.');

  const terrainBytes = readFileSync(join(args.root, 'public/data/terrain.bin'));
  const terrain = decodeTerrain(terrainBytes);
  const lod = decodeLod(readFileSync(join(worldDir, 'lod.bin')));
  const lodIds = lodBuildingIds(lod);
  const lodByKey = new Map(lod.tiles.map(t => [`${t.tx},${t.tz}`, t]));
  const ownBounds = [...boundsByFile.values()];
  const selectionBounds = [
    Math.min(...ownBounds.map(b => b[0])), Math.min(...ownBounds.map(b => b[1])),
    Math.max(...ownBounds.map(b => b[2])), Math.max(...ownBounds.map(b => b[3])),
  ];
  const kBounds = krovakBounds(selectionBounds);
  const groups = [];
  for (const source of sourceList) {
    const path = join(rawIpr, source.file);
    const digest = await fileDigest(path);
    if (digest.bytes !== source.bytes || digest.sha256 !== source.sha256) throw new Error(`Nesouhlasí SHA-256 listu ${source.sheet}.`);
    const members = (await import('node:child_process')).execFileSync('unzip', ['-Z1', path], { encoding: 'utf8' }).split(/\r?\n/);
    checkSheetMembers(source.sheet, members);
    groups.push({ sheet: source.sheet, records: readShapeArchive(path, 'BD3_' + source.name.replace(/^BD3_/, '').replace(/_shp$/, '').replace(/[-_]/g, ''), kBounds) });
  }
  // Keep the archive's exact DBF sheet key; the prepared objects carry this for proof inputs.
  const objects = prepareSheetObjects(groups, terrain.waterLevelAsl);
  const existing = JSON.parse(readFileSync(join(args.root, 'src/data/iprBuildingTiles.json'), 'utf8'));
  const existingMappings = mappingsOutsideSection(existing, {
    tile: tileFile(...MY_TILES[0]), firstSlot: FIRST_SLOT, lastSlot: FIRST_SLOT + IPR3_MAX_OBJECTS - 1,
  });
  const existingOsm = new Set(existingMappings.flatMap(r => r.secondOsmId ? [r.id, r.secondOsmId] : [r.id]));
  const existingIpr = new Set(existingMappings.flatMap(r => [r.iprId, r.secondIprId].filter(Number.isSafeInteger)));
  const matches = [];
  const acceptedCandidates = [];
  const inputFiles = [];
  for (const tile of partition.tiles) {
    const file = tileFile(tile.tx, tile.tz), targets = targetRows.filter(r => r.file === file);
    if (!targets.length) continue;
    const bounds = boundsByFile.get(file), sheets = sheetsByFile.get(file);
    const { rows, outlineCount } = matchTileWindow(osmUniverse, targets, bounds, objects, file);
    inputFiles.push({ file, bounds, sheets, osm: targets.length, competitors: outlineCount });
    const accepted = new Map(acceptedObjects(rows, objects).map(o => [o.slot, o]));
    const targetBySlot = new Map(targets.map(r => [r.index + 1, r]));
    const localLod = lodByKey.get(`${tile.tx},${tile.tz}`);
    for (const row of rows) {
      const target = targetBySlot.get(row.slot);
      const osmId = target.b.id;
      const candidate = row.candidates?.[0];
      const inventory = { osmId, iprId: candidate?.id ?? '', tile: file, result: '', reason: '',
        slot: FIRST_SLOT, target, match: row, object: undefined, roof: undefined,
        eligible: false, drawCallsEst: 0, viewTrianglesEstimate: 0, gzipBytesEstimate: 0,
        benefit: 0, price: 0, lod: '', lodPlacement: null, border: null };
      if (row.status !== 'accepted') {
        inventory.result = row.status === 'ambiguous' ? 'nejasné párování' : 'náhradní geometrie';
        inventory.reason = row.reason;
        matches.push(inventory);
        continue;
      }
      const duplicateIds = duplicateIdsByFile.get(file);
      if (duplicateIds.has(osmId)) {
        inventory.result = 'náhradní geometrie';
        inventory.reason = `Ve stejné dlaždici jsou ${targets.filter(r => r.b.id === osmId).length} samostatné obrysy se stejným OSM ID; současná vazba slot→OSM ID je nerozliší.`;
        matches.push(inventory); continue;
      }
      if (existingOsm.has(osmId)) {
        inventory.result = 'náhradní geometrie'; inventory.reason = 'OSM ID už má vydanou vazbu v aktuálním katalogu.';
        matches.push(inventory); continue;
      }
      if (existingIpr.has(candidate.id)) {
        inventory.result = 'náhradní geometrie'; inventory.reason = `IPR ${candidate.id} už patří vydané budově.`;
        matches.push(inventory); continue;
      }
      const object = accepted.get(row.slot);
      if (!object) {
        inventory.result = 'náhradní geometrie'; inventory.reason = 'Neplatná nebo neúplná zdrojová geometrie IPR.';
        matches.push(inventory); continue;
      }
      object.slot = inventory.slot;
      const rec = target.b;
      const base = Math.min(...Array.from({ length: rec.p.length / 2 }, (_, i) => sampleHeight(terrain, rec.p[i * 2], rec.p[i * 2 + 1])));
      const roof = fitIprRoof(rec, object.faces, base);
      if (!roof) {
        inventory.result = 'náhradní geometrie';
        inventory.reason = `fitIprRoof nepřijal podklad (krytí/sklon/okap; mez ${IPR_LOW_EAVE.toFixed(2)} m, holá fasáda pod ${IPR_MIN_EAVE.toFixed(2)} m).`;
        matches.push(inventory); continue;
      }
      const maxGround = Math.max(...Array.from({ length: rec.p.length / 2 }, (_, i) => sampleHeight(terrain, rec.p[i * 2], rec.p[i * 2 + 1])));
      const top = maxGround + rec.h;
      const placed = { rec, base, top, iprRoof: roof };
      const addition = !lodIds.has(osmId) && localLod
        ? iprLodAdditions(localLod, osmByFile.get(file).buildings, new Map([[osmId, placed]]), lodIds)
        : [];
      if (!lodIds.has(osmId) && !addition.some(a => a.b.id === osmId)) {
        inventory.result = 'náhradní geometrie';
        inventory.reason = 'LOD1 není v lod.bin a iprLodAdditions odmítl místní obrys.';
        matches.push(inventory); continue;
      }
      inventory.object = object; inventory.roof = roof; inventory.lodPlacement = placed;
      inventory.lod = lodIds.has(osmId) ? 'LOD1 v lod.bin' : 'LOD1 doplnit';
      inventory.plainFacade = iprPlainFacade(roof.eave, base);
      inventory.base = base; inventory.eave = roof.eave; inventory.areaM2 = getObjectArea(object);
      inventory.viewTrianglesEstimate = estimateVisibleTriangles(object, roof);
      inventory.benefit = roofBenefit({ areaM2: inventory.areaM2, iou: candidate.iou, heightM: top - base });
      const { proof, reason: borderReason } = makeBorderProof(object, file);
      if (borderReason) {
        inventory.result = 'náhradní geometrie'; inventory.reason = borderReason;
        matches.push(inventory); continue;
      }
      inventory.border = proof;
      let encoded;
      try { encoded = packSelection([object], proof ? [proof] : []); }
      catch (error) {
        inventory.result = 'náhradní geometrie';
        inventory.reason = `IPRB odmítl přesah po ořezu: ${error instanceof Error ? error.message : 'neplatný obal'}.`;
        matches.push(inventory); continue;
      }
      const costs = packedCosts(encoded);
      inventory.gzipBytesEstimate = costs.reduce((n, f) => n + f.gzipBytes, 0);
      inventory.drawCallsEst = 0;
      inventory.price = inventory.gzipBytesEstimate + inventory.viewTrianglesEstimate * 4;
      inventory.scorePerPrice = roofScorePerPrice({ benefit: inventory.benefit,
        gzipBytes: inventory.gzipBytesEstimate, viewTriangles: inventory.viewTrianglesEstimate });
      inventory.result = 'jednoznačná shoda – kandidát';
      inventory.reason = `IoU ${candidate.iou.toFixed(3)}, odstup ${candidate.offset.toFixed(2)} m, náskok ≥0,15; fitIprRoof OK; ${inventory.lod}; ${inventory.plainFacade ? 'holá fasáda' : 'fasáda D191'}; kolize a pochozí pravidla OSM beze změny.`;
      inventory.eligible = true;
      acceptedCandidates.push(inventory);
      matches.push(inventory);
    }
  }

  // Cena: skutečné IPRZ/gzip bajty + konzervativní trojúhelníková cena obou
  // LOD. Přijmout lze jen položku, která projde i přesnými limity celého výběru.
  const proxyByTile = new Map();
  const localDigest = path => HASH(readFileSync(path));
  const sourceInputs = sourceList.map(s => ({
    sheet: s.sheet, stem: 'BD3_' + s.name.replace(/^BD3_/, '').replace(/_shp$/, '').replace(/[-_]/g, ''),
    id: s.url.match(/\/items\/([^/]+)\/data$/)?.[1], file: s.file,
    revision: s.revision, date: s.date, bytes: s.bytes, sha256: s.sha256, url: s.url,
    license: 'CC BY 4.0', attribution: 'datový podklad © IPR Praha',
  }));
  const terrainSha = HASH(terrainBytes);
  const baseSha = localDigest(join(worldDir, 'base.bin'));
  const sectionSize = (objectsToPack, borderProofRows) => {
    const files = packSelection(objectsToPack, borderProofRows);
    const bins = packedCosts(files);
    if (bins.some(f => f.slots.length > IPR3_MAX_OBJECTS)) return { ok: false, reason: 'limit 128 objektů na dlaždici', files, bins };
    if (bins.some(f => f.gzipBytes > TILE_GZIP_LIMIT)) return { ok: false, reason: 'limit 16 KiB gzip na BIN', files, bins };
    const digest = bytes => HASH(bytes);
    const objectsJson = objectsToPack.sort((a, b) => a.slot - b.slot).map(o => ({ slot: o.slot, id: o.id, dates: o.dates }));
    const tilesJson = files.map(f => ({ file: f.file, slots: f.slots, vertices: f.vertices, triangles: f.triangles,
      bytes: f.bytes.length, sha256: digest(f.bytes) }));
    const inputFilesSet = new Set(objectsToPack.map(o => {
      const candidate = acceptedCandidates.find(c => c.object === o);
      return tileFile(candidate.target.tx, candidate.target.tz);
    }));
    // Candidate data may not yet have a shared section-aware converter hash. Keep its field
    // a valid fixed-width SHA so gzip cost is reproducible; S01 recomputes it on integration.
    const manifest = { version: 1, attribution: 'datový podklad © IPR Praha', license: 'CC BY 4.0',
      horizontalEpsg: 5514, verticalEpsg: 5705, waterLevelAsl: terrain.waterLevelAsl,
      terrainSha256: terrainSha, unitsPerMeter: 10, inputs: sourceInputs,
      converter: HASH(Buffer.from(`${SECTION}:converter-input-placeholder`)), objects: objectsJson, tiles: tilesJson };
    const links = { version: 1, license: 'ODbL 1.0', attribution: '© přispěvatelé OpenStreetMap',
      sources: Object.fromEntries([['world/base.bin', baseSha], ...[...inputFilesSet].map(f => [`world/${f}`, localDigest(join(worldDir, f))])]),
      buildings: objectsToPack.sort((a, b) => a.slot - b.slot).map(o => ({
        slot: o.slot, id: acceptedCandidates.find(c => c.object === o).osmId,
      })), bridges: [] };
    const json = value => Buffer.from(JSON.stringify(value) + '\n');
    const gzip = bins.reduce((sum, f) => sum + f.gzipBytes, 0) +
      gzipSync(json(manifest), { level: 9 }).length + gzipSync(json(links), { level: 9 }).length;
    return { ok: gzip <= SECTION_GZIP_LIMIT, reason: gzip <= SECTION_GZIP_LIMIT ? '' : `limit 48 KiB oddílu p2-02 (${gzip} B gzip)`,
      files, bins, gzipBytes: gzip, manifest, links, borderProofs: borderProofRows };
  };
  const { selected, skipped: rejectedByBudget } = chooseRoofCandidates(acceptedCandidates, {
    limits: { objects: IPR3_MAX_OBJECTS, binGzipBytes: TILE_GZIP_LIMIT, proxyTriangles: MAX_LOCAL_PROXY_TRIANGLES },
    canAdd: (previous, row) => {
      row.slot = FIRST_SLOT + previous.length;
      row.object.slot = row.slot;
      if (row.border) row.border.slot = row.slot;
      const test = [...previous, row];
      const touched = [row.tile, row.border?.neighbour].filter(Boolean);
      if (touched.some(file => (proxyByTile.get(file) ?? 0) + row.viewTrianglesEstimate > MAX_LOCAL_PROXY_TRIANGLES)) {
        return `konzervativní součet LOD0 + LOD1 > ${MAX_LOCAL_PROXY_TRIANGLES} tris; kamera se ověřuje v Chromiu.`;
      }
      const proofs = test.flatMap(r => r.border ? [r.border] : []);
      let result;
      try { result = sectionSize(test.map(r => r.object), proofs); }
      catch (error) { return error instanceof Error ? error.message : 'Kódování IPR3 odmítlo výběr.'; }
      if (!result.ok) return result.reason;
      for (const file of touched) proxyByTile.set(file, (proxyByTile.get(file) ?? 0) + row.viewTrianglesEstimate);
      return true;
    },
  });
  for (const row of acceptedCandidates) {
    if (selected.includes(row)) {
      row.result = 'vybráno'; row.reason += ` Priorita ${selected.indexOf(row) + 1}, ${row.gzipBytesEstimate} B gzip jednotlivě, cena pohledu proxy ${row.viewTrianglesEstimate} tris.`;
    } else {
      row.result = 'náhradní geometrie'; row.reason = rejectedByBudget.get(row) ?? 'Nedostalo se do výběru podle ceny při zachování limitů.';
    }
  }
  // Kompaktní sloty p2-02 v 128-slotovém bloku (5128–5255), aby nedošlo k překryvu s p2-03.
  selected.forEach((r, i) => {
    r.slot = FIRST_SLOT + i;
    r.object.slot = FIRST_SLOT + i;
    if (r.border) r.border.slot = FIRST_SLOT + i;
  });
  const selectedObjects = selected.map(r => r.object);
  const selectedProofs = selected.flatMap(r => r.border ? [r.border] : []);
  const finalSize = sectionSize(selectedObjects, selectedProofs);
  if (!finalSize.ok) throw new Error(`Výběr p2-02 nepřekročitelně přesáhl limit: ${finalSize.reason}.`);
  const selectedLodGrowth = measureLod1Growth(tileFile(...MY_TILES[0]), selected, terrain, { lodByKey, osmByFile, lodIds });
  const previewRows = selected;
  const previewSize = sectionSize(previewRows.map(r => r.object), previewRows.flatMap(r => r.border ? [r.border] : []));
  if (!previewSize.ok) throw new Error(`Náhled p2-02 nepřekročitelně přesáhl limit: ${previewSize.reason}.`);

  const tsvRows = matches.sort((a, b) => a.tile.localeCompare(b.tile) || a.osmId - b.osmId)
    .map(r => ({ osmId: r.osmId, iprId: r.iprId, tile: r.tile.replace('.bin', ''), result: r.result, reason: r.reason }));
  mkdirSync(args.out, { recursive: true });
  writeFileSync(join(args.out, 'inventura.tsv'), toTsv(tsvRows));
  const summary = {
    base: '81cb82d09374bec999003eee73e9b5386e3d7838', section: SECTION,
    selectionRule: 'opravené zadání: jediná dlaždice světa x=2, z=3 (oddíl p2-02)',
    partition: { totalTiles: partition.ordered.length, groupRangeOneBased: [partition.start + 1, partition.end],
      tiles: partition.tiles.map(t => ({ tile: tileFile(t.tx, t.tz).replace('.bin', ''), areaM2: Math.round(t.areaM2), osm: t.records })) },
    district: { code: AREA, name: feature.properties.nazev_mc, areaM2: feature.properties.SHAPE__Area },
    sourceSheets: sourceInputs.map(s => ({ sheet: s.sheet, file: s.file, bytes: s.bytes, sha256: s.sha256 })),
    worldRecordsInScope: targetRows.length,
    outcomes: Object.fromEntries([...new Set(matches.map(r => r.result))].sort().map(k => [k, matches.filter(r => r.result === k).length])),
    candidates: acceptedCandidates.map(r => ({ osmId: r.osmId, iprId: r.iprId, tile: r.tile, result: r.result,
      iou: r.match.candidates[0].iou, offsetM: r.match.candidates[0].offset,
      lod: r.lod, eaveM: r.eave, plainFacade: r.plainFacade, areaM2: r.areaM2,
      benefit: r.benefit, scorePerPrice: r.scorePerPrice, gzipBytesEstimate: r.gzipBytesEstimate,
      viewTrianglesEstimate: r.viewTrianglesEstimate, border: r.border })),
    selected: { records: selected.length, osm: new Set(selected.map(r => r.osmId)).size,
      iprParts: selectedObjects.length, uniqueIprBuildings: new Set(selectedObjects.map(o => o.id)).size,
      tileFiles: finalSize.bins, sectionGzipBytes: finalSize.gzipBytes,
      lod1Growth: selectedLodGrowth,
      viewTrianglesProxyByTile: Object.fromEntries([...proxyByTile].sort(([a], [b]) => a.localeCompare(b))),
      viewTrianglesProxyTotal: selected.reduce((n, r) => n + r.viewTrianglesEstimate, 0), drawCallsProxy: 0 },
    inputFiles, inventoryFile: 'inventura.tsv',
  };
  writeFileSync(join(args.out, 'p2-02-report.json'), JSON.stringify(summary, null, 2) + '\n');

  if (args.writePreview) {
    const previewDir = join(args.out, 'preview');
    mkdirSync(previewDir, { recursive: true });
    for (const f of previewSize.files) writeFileSync(join(previewDir, f.file), packIprFile(f.bytes));
    writeFileSync(join(previewDir, 'manifest.p2-02.json'), JSON.stringify(previewSize.manifest) + '\n');
    writeFileSync(join(previewDir, 'osm-links.p2-02.json'), JSON.stringify(previewSize.links) + '\n');
    writeFileSync(join(previewDir, 'buildingSelection.p2-02.json'), JSON.stringify(Object.fromEntries(
      [...new Set(previewRows.map(r => r.tile))].map(file => [file, previewRows.filter(r => r.tile === file)
        .map(r => ({ slot: r.slot, id: r.osmId, iprId: r.iprId }))])), null, 2) + '\n');
    // Preview including t_1_2 is an isolated A/B fixture only; that tile also
    // has the released Prague 1 layer and S01 must compose both sections.
    const allDir = join(args.out, 'preview-all');
    mkdirSync(allDir, { recursive: true });
    for (const f of finalSize.files) writeFileSync(join(allDir, f.file), packIprFile(f.bytes));
    writeFileSync(join(allDir, 'manifest.p2-02.json'), JSON.stringify(finalSize.manifest) + '\n');
    writeFileSync(join(allDir, 'osm-links.p2-02.json'), JSON.stringify(finalSize.links) + '\n');
    writeFileSync(join(allDir, 'buildingSelection.p2-02.json'), JSON.stringify(Object.fromEntries(
      [...new Set(selected.map(r => r.tile))].map(file => [file, selected.filter(r => r.tile === file)
        .map(r => ({ slot: r.slot, id: r.osmId, iprId: r.iprId }))])), null, 2) + '\n');
  }

  if (args.writeBatches) {
    const dir = join(args.root, 'tools/ipr-3d/batches');
    const borderDir = join(args.root, 'tools/ipr-3d/borders');
    mkdirSync(dir, { recursive: true }); mkdirSync(borderDir, { recursive: true });
    for (const tile of partition.tiles) {
      const file = tileFile(tile.tx, tile.tz), rows = selected.filter(r => r.tile === file);
      if (!rows.length) continue;
      const batch = { tile: [tile.tx, tile.tz], bounds: boundsByFile.get(file), sheets: sheetsByFile.get(file),
        buildings: rows.map(r => ({ slot: r.slot, id: r.osmId, iprId: r.iprId }))
          .sort((a, b) => a.slot - b.slot) };
      writeFileSync(join(dir, file.replace('.bin', '.json')), JSON.stringify(batch, null, 2) + '\n');
      const borderRows = rows.flatMap(r => r.border ? [r.border] : []);
      if (borderRows.length) writeFileSync(join(borderDir, file.replace('.bin', '.json')), JSON.stringify(borderRows, null, 2) + '\n');
    }
  }
  console.log(JSON.stringify({ section: SECTION, records: targetRows.length, sheets: sourceInputs.map(s => s.sheet),
    selected: finalSize.manifest.objects.length, sectionGzipBytes: finalSize.gzipBytes,
    estimatedViewTriangles: selected.reduce((n, r) => n + r.viewTrianglesEstimate, 0),
    inventory: join(args.out, 'inventura.tsv'), report: join(args.out, 'p2-02-report.json') }, null, 2));
}

await main();
