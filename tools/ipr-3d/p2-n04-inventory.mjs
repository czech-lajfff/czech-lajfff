// Hromadná inventura střech Praha 2, dlaždice -1/4. Zdroj IPR © IPR Praha, CC BY 4.0.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../lib/proj.mjs';
import { inRing } from './geometry.mjs';
import { readBuildingSheets } from './building-sheets.mjs';
import { acceptedObjects, matchBuildings } from './pilot.mjs';
import { encodeBuildingTiles } from './tiles.mjs';
import { packIprFile } from './file-pack.mjs';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { trimToLimit } from './p2-variant-b.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const arg = key => process.argv.find(value => value.startsWith(`--${key}=`))?.slice(key.length + 3);
const boundaryPath = resolve(arg('boundary') ?? 'praha2.geojson');
const raw = resolve(arg('raw') ?? resolve(root, 'data-raw/ipr-3d'));
const reportPath = arg('report') ? resolve(arg('report')) : undefined;
const maxObjects = Number(arg('limit') ?? 27);
if (!Number.isSafeInteger(maxObjects) || maxObjects < 1 || maxObjects > 128) throw new Error('--limit musí být celé číslo 1–128.');
const tsvPath = arg('tsv') ? resolve(arg('tsv')) : undefined;
const batchPath = arg('batch') ? resolve(arg('batch')) : undefined;
const tile = [-1, 4], bounds = [-650, 1850, 150, 2650], sheets = ['57-2'];
// Ověřeno po zápisu do obou LOD: vertikální vnitřní styk neprojde checkRisers.
// Oba objekty se ponechají na OSM, bez změny sdílené logiky fitIprRoof.
const riserRejections = new Map([
  [142322410, 'tests/unit/ipr-gables.test.ts: v obou LOD sonda za stykem leží na vyšší straně; náhradní geometrie.'],
  [142322405, 'tests/unit/ipr-gables.test.ts: v obou LOD za stykem není souvislá krytina; náhradní geometrie.'],
]);
const file = tileFile(...tile), worldDir = resolve(root, 'public/data/world');
const geo = JSON.parse(readFileSync(boundaryPath, 'utf8'));
const feature = geo.features?.find(row => row.properties?.kod_mc === 500089);
if (!feature || !['Polygon', 'MultiPolygon'].includes(feature.geometry?.type)) throw new Error('Chybí polygon MČ Praha 2 / kod_mc=500089.');
const coordinates = feature.geometry.coordinates;
const district = (feature.geometry.type === 'Polygon' ? [coordinates] : coordinates)
  .map(polygon => polygon.map(ring => ring.map(([lon, lat]) => toLocal(lat, lon))));
const contains = point => district.some(([outer, ...holes]) => inRing(point, outer) && !holes.some(hole => inRing(point, hole)));
const center = p => {
  if (p.length < 6 || p.length % 2) throw new Error('OSM půdorys má chybný obrys.');
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
  return [(x0 + x1) / 2, (z0 + z1) / 2];
};
const extent = p => {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
  return [x0, z0, x1, z1];
};
const intersects = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
const area = p => {
  let twice = 0;
  for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; twice += p[i] * p[j + 1] - p[j] * p[i + 1]; }
  return Math.abs(twice / 2);
};
const footprintArea = b => Math.max(0, area(b.p) - (b.holes ?? []).reduce((sum, hole) => sum + area(hole), 0));
const sourceTile = decodeTile(readFileSync(resolve(worldDir, file)));
if (sourceTile.tx !== tile[0] || sourceTile.tz !== tile[1]) throw new Error(`Nesouhlasí souřadnice ${file}.`);
const target = sourceTile.buildings.map((building, index) => ({ ...building, center: center(building.p), targetIndex: index }));
const districtRecords = target.filter(building => contains(building.center));
const terrain = decodeTerrain(readFileSync(resolve(root, 'public/data/terrain.bin')));
const batchSpec = { tile, bounds, sheets };
const { sources, objects } = await readBuildingSheets(raw, batchSpec, terrain.waterLevelAsl);

// Stejné 100m okno a celé sousední soutěže jako matchBuildingWindow. Dočasné unikátní klíče
// zachovávají dva rozdílné záznamy se stejným OSM ID; sdílený převodník je dál odmítne.
const { list } = JSON.parse(readFileSync(resolve(worldDir, 'index.json'), 'utf8'));
const input = [];
for (const [tx, tz] of list) {
  const otherFile = tileFile(tx, tz), source = decodeTile(readFileSync(resolve(worldDir, otherFile)));
  if (source.tx !== tx || source.tz !== tz) throw new Error(`Nesouhlasí souřadnice ${otherFile}.`);
  for (const [targetIndex, building] of source.buildings.entries()) {
    if (otherFile !== file && !intersects(extent(building.p), bounds)) continue;
    input.push({ ...building, osmId: building.id, sourceIndex: input.length, file: otherFile,
      ...(otherFile === file ? { targetIndex } : {}), id: input.length + 1 });
  }
}
const matchRows = matchBuildings(input, objects, input);
acceptedObjects(matchRows, objects); // přidá první překážku nosné geometrie; zahrnuje dvojí nároky
const targetRows = input.flatMap((building, i) => building.file === file
  ? [{ building: sourceTile.buildings[building.targetIndex], targetIndex: building.targetIndex, match: matchRows[i] }] : []);
const duplicateOsm = new Map();
for (const building of target) duplicateOsm.set(building.id, (duplicateOsm.get(building.id) ?? 0) + 1);

const { createServer } = await import('vite');
const vite = await createServer({ root, configFile: false, envFile: false,
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
let report;
try {
  const [roofModule, heightModule, facadeModule, landmarkModule, lodModule, geometryModule] = await Promise.all([
    vite.ssrLoadModule('/src/world/iprRoof.ts'), vite.ssrLoadModule('/src/world/heightfield.ts'),
    vite.ssrLoadModule('/src/world/facade.ts'), vite.ssrLoadModule('/src/world/landmarkRules.ts'),
    vite.ssrLoadModule('/src/world/iprLodAdditions.ts'), vite.ssrLoadModule('/src/world/buildingGeometry.ts'),
  ]);
  const { fitIprRoof } = roofModule, { sampleHeight } = heightModule;
  const { IPR_LOW_EAVE, IPR_MIN_EAVE, iprPlainFacade } = facadeModule;
  const { isHiddenBuilding, isChurchBuilding } = landmarkModule;
  const { iprLodAdditions, IPR_LOD_EXCLUDED } = lodModule;
  const objectsById = new Map(objects.map(object => [object.id, object]));
  const rows = districtRecords.map(districtBuilding => {
    const building = sourceTile.buildings[districtBuilding.targetIndex];
    const matchRecord = targetRows.find(entry => entry.targetIndex === districtBuilding.targetIndex);
    if (!matchRecord) throw new Error(`Chybí párování OSM ${building.id} / záznam ${building.targetIndex}.`);
    const { match } = matchRecord, row = {
      osmId: building.id, recordIndex: building.targetIndex, name: building.name ?? '',
      center: building.center, matchStatus: match.status, status: 'fallback', iprId: null,
      reason: match.reason, candidates: match.candidates.map(candidate => ({ id: candidate.id, iou: candidate.iou,
        offset: candidate.offset, roofEdgeOffset: candidate.roofEdgeOffset, wallOffset: candidate.wallOffset })),
      footprintAreaM2: footprintArea(building), buildingHeightM: building.h,
    };
    if (match.status !== 'accepted') return row;
    const candidate = match.candidates[0], object = objectsById.get(candidate.id);
    if (!object) { row.reason = 'Chybí geometrie IPR.'; return row; }
    row.iprId = object.id;
    if ((duplicateOsm.get(building.id) ?? 0) !== 1) {
      row.reason = `OSM ID ${building.id} má v téže dlaždici ${duplicateOsm.get(building.id)} samostatné obrysy; společný převodník odmítá duplicitní ID.`;
      row.status = 'fallback'; return row;
    }
    const elevations = Array.from({ length: building.p.length / 2 }, (_, i) => sampleHeight(terrain, building.p[2 * i], building.p[2 * i + 1]));
    const base = Math.min(...elevations);
    const roof = fitIprRoof(building, object.faces, base);
    if (!roof) {
      const relaxed = fitIprRoof(building, object.faces, base - 100);
      row.roofFit = 'rejected'; row.base = base;
      if (relaxed && relaxed.eave < base + IPR_LOW_EAVE) {
        row.reason = `Okap ${ (relaxed.eave - base).toFixed(2) } m nad patou je pod IPR_LOW_EAVE ${IPR_LOW_EAVE} m.`;
      } else if (isHiddenBuilding(building) || isChurchBuilding(building) || building.minH) {
        row.reason = 'Pravidlo fitIprRoof: vlastní/skrytá budova, kostel nebo minH.';
      } else {
        row.reason = 'fitIprRoof odmítl geometrii (krytí/styk nebo nosné plochy).';
      }
      return row;
    }
    row.roofFit = 'accepted'; row.base = base; row.eaveAboveBaseM = roof.eave - base;
    row.iprTopAboveBaseM = Math.max(...roof.near.flatMap(triangle => triangle.map(point => point[1]))) - base;
    row.facade = iprPlainFacade(roof.eave, base) ? 'holá' : 'běžná';
    row.iprLowEaveM = IPR_LOW_EAVE; row.iprMinEaveM = IPR_MIN_EAVE;
    row.seamWidthM = roof.seamWidth; row.nearRoofTriangles = roof.near.length; row.farRoofTriangles = roof.far.length;
    row.benefit = row.footprintAreaM2 * Math.max(1, row.buildingHeightM);
    row._roof = roof; row._object = object; row._building = building;
    return row;
  });

  const lodData = decodeLod(readFileSync(resolve(worldDir, 'lod.bin')));
  const lodTile = lodData.tiles.find(value => value.tx === tile[0] && value.tz === tile[1]);
  if (!lodTile) throw new Error(`V lod.bin chybí dlaždice ${file}.`);
  const lodIds = new Set(lodData.tiles.flatMap(value => value.buildings.map(building => building.id)));
  const placed = new Map(rows.filter(row => row.roofFit === 'accepted').map(row => [row.osmId, {
    rec: row._building, base: row.base, top: Math.max(...Array.from({ length: row._building.p.length / 2 }, (_, i) =>
      sampleHeight(terrain, row._building.p[2 * i], row._building.p[2 * i + 1]))) + row._building.h,
    iprRoof: row._roof,
  }]));
  const additions = new Set(iprLodAdditions(lodTile, sourceTile.buildings, placed, lodIds).map(entry => entry.b.id));
  for (const row of rows.filter(value => value.roofFit === 'accepted')) {
    if (lodIds.has(row.osmId)) { row.lod1 = 'existing'; row.status = 'eligible'; }
    else if (additions.has(row.osmId)) { row.lod1 = 'added'; row.status = 'eligible'; }
    else {
      row.lod1 = 'blocked'; row.status = 'fallback';
      if (IPR_LOD_EXCLUDED.has(row.osmId)) row.reason = `D185 LOD1: ${IPR_LOD_EXCLUDED.get(row.osmId)}.`;
      else row.reason = 'D185 LOD1: nelze doplnit nebo bezpečně převzít záznam v lod.bin.';
    }
  }

  // Cena objektu je gzip -9 nad skutečným IPRZ obalem jediné samostatné střechy.
  // Pořadí přírůstku maximalizuje plochu × výšku na uložený bajt; přesné součty
  // celé dlaždice a oddílu následně ověřuje produkční převodník.
  for (const row of rows) if (riserRejections.has(row.osmId)) {
    row.status = 'fallback'; row.reason = riserRejections.get(row.osmId);
  }
  const eligible = rows.filter(row => row.roofFit === 'accepted' && row.lod1 !== 'blocked');
  const ownerWorldSha256 = createHash('sha256').update(readFileSync(resolve(worldDir, file))).digest('hex');
  const borderPath = resolve(root, 'tools/ipr-3d/borders', file.replace('.bin', '.json'));
  const borderProofs = existsSync(borderPath) ? JSON.parse(readFileSync(borderPath, 'utf8')) : [];
  for (const row of eligible) {
    row.inputSha256 = createHash('sha256').update(JSON.stringify(row._object.faces)).digest('hex');
    row.ownerWorldSha256 = ownerWorldSha256;
    const proof = borderProofs.find(value => value.owner === file && value.osm === row.osmId && value.ipr === row.iprId &&
      value.world === ownerWorldSha256 && value.input === row.inputSha256 && value.sheet === row._object.sheet &&
      Number.isSafeInteger(value.slot) && value.slot > 0);
    const slot = proof?.slot ?? 60000;
    const borders = proof ? new Map([[slot, { owner: proof.owner, neighbour: proof.neighbour, ipr: proof.ipr, input: proof.input }]]) : new Map();
    const one = { ...row._object, slot };
    const files = encodeBuildingTiles([one], { borders, compactAbove: 16 * 1024 });
    row.encodedTiles = files.map(entry => entry.file);
    const encoded = files.find(entry => entry.file === file);
    row.iprzBytes = encoded ? packIprFile(encoded.bytes).byteLength : 0;
    row.gzipPriceBytes = encoded ? gzipSync(packIprFile(encoded.bytes), { level: 9 }).byteLength : 0;
    row.encodedTriangles = encoded?.triangles ?? 0;
    row._encoded = encoded; row._encodedSlot = slot;
    if (!encoded || files.some(entry => entry.file !== file)) {
      row.status = 'fallback'; row.lod1 = 'blocked';
      row.reason = `Výsledek převodu zasahuje do ${files.filter(entry => entry.file !== file).map(entry => entry.file).join(', ') || 'jiné dlaždice'}; chybí schválený hraniční důkaz.`;
    } else if (proof) {
      row.status = 'eligible'; row.borderProof = true; row.borderProofSlot = proof.slot;
    }
    row.benefitPerGzipByte = row.gzipPriceBytes ? row.benefit / row.gzipPriceBytes : 0;
  }
  const issuable = eligible.filter(row => row.status !== 'fallback')
    .sort((a, b) => b.benefitPerGzipByte - a.benefitPerGzipByte || b.benefit - a.benefit || a.osmId - b.osmId);
  const overflow = issuable.splice(maxObjects);
  for (const [index, row] of overflow.entries()) {
    row.status = 'fallback';
    row.reason = `Limit kamery +2 000 tris: priorita ${maxObjects + index + 1} je mimo výběr.`;
  }
  const published = JSON.parse(readFileSync(resolve(root, 'src/data/iprBuildingTiles.json'), 'utf8'));
  const reserved = new Set(Object.entries(published).flatMap(([name, rows]) => name === file ? [] : rows.map(entry => entry.slot)));
  if (issuable.some((row, index) => reserved.has(60000 + index))) throw new Error('Sloty 60000+ jsou již použité.');
  issuable.forEach((row, index) => {
    row.slot = 60000 + index; row.rank = index + 1; row.status = 'candidate';
    if (row.borderProof && row.borderProofSlot !== row.slot) throw new Error(`Hraniční důkaz OSM ${row.osmId} očekává slot ${row.borderProofSlot}, pořadí určuje ${row.slot}.`);
    row.reason = `Jednoznačná shoda; cena ${row.gzipPriceBytes} B gzip −9; priorita ${index + 1}${row.borderProof ? '; ověřený přesah do t_-1_3.bin' : ''}.`;
  });
  // Varianta B (docs/IPR-3D-PRAHA2.md): přírůstek LOD0 a LOD1 po vydaných budovách z kvantované střechy
  // (jako po načtení ve workeru). Ořez odebere střechy s nejnižší prioritou (rozhodnutí vlastníka 17. 12. 2026).
  const { buildTileGeometry, buildLodGeometry } = geometryModule;
  const triangles = geometry => (geometry?.index?.length ?? 0) / 3;
  for (const row of issuable) {
    const rec = row._building, base = row.base, top = placed.get(row.osmId).top;
    const faces = decodeIprTile(Uint8Array.from(row._encoded.bytes).buffer, ...tile).get(row._encodedSlot);
    const iprRoof = (faces && fitIprRoof(rec, faces, base)) ?? row._roof;
    const roofed = { rec, base, top, iprRoof };
    row.nearTriangles = triangles(buildTileGeometry([roofed], isHiddenBuilding)) - triangles(buildTileGeometry([{ rec, base, top }], isHiddenBuilding));
    const lodRow = lodTile.buildings.find(building => building.id === rec.id) ?? rec;
    const lodInput = [{ b: lodRow, base, tx: tile[0], tz: tile[1] }];
    row.farTriangles = triangles(buildLodGeometry(lodInput, undefined, true, new Map([[rec.id, roofed]]))) -
      triangles(buildLodGeometry(lodInput, undefined, true));
  }
  const trim = trimToLimit(issuable);
  const variantB = { limit: 2000, before: trim.before, after: trim.after, fits: trim.fits,
    remove: trim.removed.map(row => ({ slot: row.slot, id: row.osmId, iprId: row.iprId, rank: row.rank,
      nearTriangles: row.nearTriangles, farTriangles: row.farTriangles })) };
  const trimmed = new Set(trim.removed);
  for (const row of trim.removed) {
    row.status = 'fallback';
    row.reason = `Varianta B: ořez dlaždice na max(ΔLOD0, ΔLOD1) ≤ 2 000 (ΔLOD1 s rezervou LOD1_MARGIN); priorita ${row.rank}, slot ${row.slot} se nevydává.`;
  }
  const kept = issuable.filter(row => !trimmed.has(row));
  // Vydané sloty se nepřečíslují: ořez smí odebrat jen konec pořadí.
  if (kept.some((row, index) => row.slot !== 60000 + index)) throw new Error('Ořez varianty B by přečísloval vydané sloty 60000+.');
  const selection = kept.map(row => ({ slot: row.slot, id: row.osmId, iprId: row.iprId }));
  const counts = values => Object.fromEntries([...new Set(values.map(value => value))].sort().map(value => [value, values.filter(item => item === value).length]));
  const boundaryHash = createHash('sha256').update(readFileSync(boundaryPath)).digest('hex');
  const sourceRows = sources.map(({ sheet, file: sourceFile, bytes, sha256, url }) => ({ sheet, file: sourceFile, bytes, sha256, url }));
  report = {
    district: { code: 500089, name: feature.properties.nazev_mc, boundarySha256: boundaryHash },
    tile: file, part: 'p2-04', bounds, sheets: sourceRows,
    osmRecordsInTile: target.length, osmRecordsInDistrict: districtRecords.length,
    candidateIprObjects: objects.length, competingOsmOutlines: input.length,
    competingStatusCounts: counts(matchRows.map(row => row.status)),
    statusCounts: counts(rows.map(row => row.status)),
    roofFitCounts: counts(rows.map(row => row.roofFit ?? 'not-reached')),
    lod1Counts: counts(rows.map(row => row.lod1 ?? 'not-reached')),
    variantB,
    selection: { count: selection.length, maxObjects, slots: selection, ordering: 'plocha půdorysu × výška budovy / gzip −9 bajty IPRZ; omezena kamerovým rozpočtem +2 000 tris a ořezem varianty B' },
    records: rows.map(({ _roof, _object, _building, _encoded, _encodedSlot, ...row }) => row),
  };
  if (batchPath) writeFileSync(batchPath, JSON.stringify({ tile, bounds, sheets, buildings: selection }, null, 2) + '\n');
  if (reportPath) writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  if (tsvPath) {
    const header = ['OSM_ID', 'IPR_ID', 'tile', 'výsledek', 'důvod'];
    const lines = rows.map(row => [row.osmId, row.iprId ?? '', file, row.status === 'candidate' ? 'vydat' : 'náhradní geometrie',
      row.status === 'candidate'
        ? `IoU ${row.candidates[0].iou.toFixed(3)}; odstup ${row.candidates[0].offset.toFixed(2)} m; ${row.facade} fasáda; LOD1 ${row.lod1}; cena ${row.gzipPriceBytes} B gzip; pořadí ${row.rank}`
        : row.reason]);
    writeFileSync(tsvPath, [header, ...lines].map(line => line.map(value => String(value).replace(/[\t\r\n]/g, ' ')).join('\t')).join('\n') + '\n');
  }
} finally { await vite.close(); }
console.log(JSON.stringify({ district: report.district, tile: report.tile, sources: report.sheets,
  osmRecordsInTile: report.osmRecordsInTile, osmRecordsInDistrict: report.osmRecordsInDistrict,
  competingOsmOutlines: report.competingOsmOutlines, candidateIprObjects: report.candidateIprObjects,
  competingStatusCounts: report.competingStatusCounts, statusCounts: report.statusCounts,
  roofFitCounts: report.roofFitCounts, lod1Counts: report.lod1Counts, variantB: report.variantB, selection: report.selection }, null, 2));
