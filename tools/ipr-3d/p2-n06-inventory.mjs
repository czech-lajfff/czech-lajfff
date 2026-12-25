// Inventura všech záznamů Prahy 2 v dlaždici -1/3 současným řetězcem IPR.
// Polygon MČ se stáhne z Geoportálu IPR a předá přes --boundary.
import { createServer } from 'vite';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { readBuildingSheets, matchBuildingWindow } from './building-sheets.mjs';
import { acceptedObjects, buildingFootprint } from './pilot.mjs';
import { multiArea } from './geometry.mjs';
import { coverage } from './roof-overlap.mjs';
import { encodeTiles } from './tiles.mjs';
import { packIprFile } from './file-pack.mjs';
import { toLocal } from '../lib/proj.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TARGET = [-1, 3];
const COMPETITION_BOUNDS = [-650, 1350, 150, 2150]; // 150 m D187 competition margin.
const TILE_NAME = 't_-1_3.bin';
const TEMP_SLOT = 60000;
// Produkční test stěn v obou LOD po napasování obrátí strany tohoto schodu
// (tests/unit/ipr-gables.test.ts); ponechat náhradní geometrii OSM.
const DOWNSTREAM_EXCLUSIONS = new Map([[142323325,
  'Následný test stěn IPR selže v LOD0 i LOD1: OSM 142323325 / IPR 109707 má na schodu 33,080 m na vyšší straně a 33,500 m na nižší.']]);

export function resolveRawDir(path) {
  const root = resolve(path);
  const nested = join(root, 'ipr-3d');
  return existsSync(nested) ? nested : root;
}

function option(name, fallback) {
  const value = process.argv.find(arg => arg.startsWith('--' + name + '='))?.slice(name.length + 3);
  return value ? resolve(value) : fallback;
}

function inRing([x, z], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function municipalityRings(feature) {
  const { type, coordinates } = feature.geometry;
  const polygons = type === 'Polygon' ? [coordinates] : type === 'MultiPolygon' ? coordinates : [];
  if (!polygons.length) throw new Error('Hranice Prahy 2 není Polygon/MultiPolygon.');
  return polygons.map(polygon => polygon.map(ring => ring.map(([lon, lat]) => toLocal(lat, lon))));
}

export function inMunicipality(point, polygons) {
  return polygons.some(([outer, ...holes]) => inRing(point, outer) && !holes.some(hole => inRing(point, hole)));
}

export function envelopeCenter(record) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < record.p.length; i += 2) {
    minX = Math.min(minX, record.p[i]);
    maxX = Math.max(maxX, record.p[i]);
    minZ = Math.min(minZ, record.p[i + 1]);
    maxZ = Math.max(maxZ, record.p[i + 1]);
  }
  return [(minX + maxX) / 2, (minZ + maxZ) / 2];
}

function bufferOf(buffer) {
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function matchReason(row) {
  const best = row.candidates?.[0], second = row.candidates?.[1];
  if (!best) return 'Žádný geometrický překryv.';
  if (row.reason === 'Jednu střechu si nárokuje více obrysů OSM.') {
    return 'Dvojí nárok na IPR ' + best.id + ' (IoU ' + best.iou.toFixed(3) + ').';
  }
  if (best.iou < 0.65) {
    return 'IoU ' + best.iou.toFixed(3) + ' < 0,65' +
      (best.offset == null ? '.' : '; odstup ' + best.offset.toFixed(2) + ' m.');
  }
  if (best.offset == null || best.offset > 3) {
    return 'Odstup ' + (best.offset == null ? 'nelze určit' : best.offset.toFixed(2) + ' m') +
      ' > 3 m (IoU ' + best.iou.toFixed(3) + ').';
  }
  if (second && best.iou - second.iou < 0.15) {
    return 'Náskok ' + (best.iou - second.iou).toFixed(3) + ' < 0,15 nad IPR ' + second.id + '.';
  }
  return row.reason ?? 'Párování zamítnuto.';
}

function tsvCell(value) {
  return String(value ?? '').replace(/[\t\r\n]+/g, ' ').trim();
}

export async function runAudit({ boundaryPath, rawDir, tsvPath, jsonPath }) {
  const geojson = JSON.parse(await readFile(boundaryPath, 'utf8'));
  const feature = geojson.features?.find(row => Number(row.properties?.kod_mc) === 500089);
  if (!feature || feature.properties?.nazev_mc !== 'Praha 2') throw new Error('Chybí polygon MČ Praha 2 (500089).');
  const polygons = municipalityRings(feature);
  const worldDir = join(ROOT, 'public/data/world');
  const tile = decodeTile(readFileSync(join(worldDir, TILE_NAME)));
  if (tile.tx !== TARGET[0] || tile.tz !== TARGET[1]) throw new Error('Světová dlaždice není -1/3.');
  const records = tile.buildings.filter(record => inMunicipality(envelopeCenter(record), polygons))
    .sort((a, b) => a.id - b.id);
  const terrain = decodeTerrain(readFileSync(join(ROOT, 'public/data/terrain.bin')));
  const batch = { tile: TARGET, bounds: COMPETITION_BOUNDS, sheets: ['57-2'] };
  const { sources, objects } = await readBuildingSheets(rawDir, batch, terrain.waterLevelAsl);
  const selection = records.map((record, index) => ({ slot: TEMP_SLOT + index, id: record.id }));
  const { rows, outlineCount } = matchBuildingWindow(worldDir, batch, objects, selection);
  const accepted = acceptedObjects(rows, objects);
  const acceptedBySlot = new Map(accepted.map(object => [object.slot, object]));
  const recordsById = new Map(records.map(record => [record.id, record]));

  const server = await createServer({
    root: ROOT, configFile: false, envFile: false,
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true },
  });
  let audited;
  try {
    const { fitIprRoof } = await server.ssrLoadModule('/src/world/iprRoof.ts');
    const { sampleHeight } = await server.ssrLoadModule('/src/world/heightfield.ts');
    const { IPR_LOW_EAVE, IPR_MIN_EAVE, iprPlainFacade } = await server.ssrLoadModule('/src/world/facade.ts');
    const { isChurchBuilding, isHiddenBuilding } = await server.ssrLoadModule('/src/world/landmarkRules.ts');
    audited = rows.map(row => {
      const id = row.osmIds[0], rec = recordsById.get(id);
      const best = row.candidates?.[0];
      const audit = {
        osmId: id, iprId: best?.id ?? '', tile: '-1/3', result: row.status,
        reason: matchReason(row), iou: best?.iou ?? null, offsetM: best?.offset ?? null,
        gap: row.candidates?.length > 1 ? best.iou - row.candidates[1].iou : null,
        candidates: row.candidates ?? [],
      };
      if (row.status !== 'accepted') return audit;
      const object = acceptedBySlot.get(row.slot);
      if (!object) return { ...audit, result: 'rejected', reason: 'Neplatná geometrie IPR.' };
      const ring = Array.from({ length: rec.p.length / 2 }, (_, i) => [rec.p[i * 2], rec.p[i * 2 + 1]]);
      const base = Math.min(...ring.map(([x, z]) => sampleHeight(terrain, x, z)));
      const encoded = encodeTiles([object]);
      const home = encoded.find(file => file.file === TILE_NAME);
      if (!home) return { ...audit, result: 'rejected', reason: 'Střecha nemá geometrii v dlaždici -1/3.' };
      const slot = object.slot;
      const decoded = decodeIprTile(bufferOf(home.bytes), TARGET[0], TARGET[1]);
      const faces = decoded.get(slot);
      if (!faces?.length) return { ...audit, result: 'rejected', reason: 'Po kvantování zanikla střecha v -1/3.' };
      let roof;
      try { roof = fitIprRoof(rec, faces, base); }
      catch (error) { return { ...audit, result: 'rejected', reason: 'fitIprRoof: ' + error.message }; }
      if (!roof) {
        const min = Math.min(...faces.filter(face => face.kind === 1).flatMap(face => face.points.map(p => p[1])));
        const relativeEave = min - base;
        const reason = isHiddenBuilding(rec) ? 'OSM obrys nahrazuje samostatný model; IPR střecha se nepoužije.'
          : isChurchBuilding(rec) ? 'Církevní objekt má vlastní pravidlo modelu; IPR střecha se nepoužije.'
          : rec.minH ? 'Budova má minH a není způsobilá pro fitIprRoof.'
          : rec.p.length < 6 ? 'Neplatný obrys OSM pro fitIprRoof.'
          : relativeEave < IPR_LOW_EAVE ? 'Okap pod IPR_LOW_EAVE (' + relativeEave.toFixed(2) + ' m).'
          : 'fitIprRoof po zápisu/kvantování vrací null; produkční náhradní geometrie zůstává.';
        return { ...audit, result: 'rejected', reason, baseM: base, eaveM: min };
      }
      const footprint = buildingFootprint(rec);
      const area = multiArea(footprint);
      const nearCoverage = coverage(roof.near, footprint);
      const farCoverage = coverage(roof.far, footprint);
      const nearPercent = area ? 100 * (area - nearCoverage.gap) / area : 0;
      const farPercent = area ? 100 * (area - farCoverage.gap) / area : 0;
      if (nearPercent < 75 || farPercent < 75) {
        return { ...audit, result: 'rejected', reason: 'Pokrytí krytinou pod 75 % (D166/D187), včetně LOD1.',
          baseM: base, eaveM: roof.eave, nearPercent, farPercent, nearTriangles: roof.near.length, farTriangles: roof.far.length };
      }
      const packed = packIprFile(home.bytes);
      const footprintArea = area;
      const benefit = footprintArea * Math.min(nearPercent, farPercent) / 100 * Math.max(1, roof.eave - base);
      const bytes = packed.length;
      const gzipBytes = gzipSync(packed, { level: 9 }).length;
      return {
        ...audit, result: 'candidate', reason: iprPlainFacade(roof.eave, base)
          ? 'Jednoznačná shoda; holá fasáda pod IPR_MIN_EAVE; LOD0/LOD1 ≥75 %.'
          : 'Jednoznačná shoda; LOD0/LOD1 ≥75 %.',
        baseM: base, eaveM: roof.eave, eaveAboveBaseM: roof.eave - base,
        plainFacade: iprPlainFacade(roof.eave, base), lowEaveMinimumM: IPR_LOW_EAVE,
        minFacadeEaveM: IPR_MIN_EAVE, nearPercent, farPercent,
        nearTriangles: roof.near.length, farTriangles: roof.far.length,
        faces: faces.length, encodedBytes: home.bytes.length, packedBytes: bytes, gzipBytes,
        footprintAreaM2: footprintArea, benefit,
        fragments: encoded.map(file => file.file),
      };
    });
  } finally {
    await server.close();
  }

  const issuedPath = join(ROOT, 'tools/ipr-3d/batches/t_-1_3.json');
  const issuedIds = existsSync(issuedPath)
    ? new Set(JSON.parse(readFileSync(issuedPath, 'utf8')).buildings.map(row => row.id)) : new Set();
  for (const row of audited) {
    if (row.result === 'candidate') {
      const exclusion = DOWNSTREAM_EXCLUSIONS.get(row.osmId);
      if (exclusion) {
        row.result = 'rejected';
        row.reason = exclusion + ' Náhradní geometrie zůstává.';
        continue;
      }
      row.result = issuedIds.has(row.osmId) ? 'vydáno' : 'shoda';
      if (!issuedIds.has(row.osmId)) row.reason += ' Čeká na rozpočet.';
    }
  }
  const header = ['OSM_ID', 'IPR_ID', 'dlaždice', 'výsledek', 'důvod', 'IoU', 'odstup_m', 'náskok',
    'krytí_LOD0_%', 'krytí_LOD1_%', 'okap_nad_patu_m', 'fasáda', 'tris_LOD0', 'tris_LOD1',
    'BIN_gzip_B', 'plocha_m2', 'přínos'];
  const lines = [header.join('\t'), ...audited.map(row => [row.osmId, row.iprId, row.tile, row.result, row.reason,
    row.iou, row.offsetM, row.gap, row.nearPercent, row.farPercent, row.eaveAboveBaseM,
    row.plainFacade === true ? 'holá' : row.plainFacade === false ? 'členěná' : '',
    row.nearTriangles, row.farTriangles, row.gzipBytes, row.footprintAreaM2, row.benefit].map(tsvCell).join('\t'))];
  await mkdir(dirname(tsvPath), { recursive: true });
  await writeFile(tsvPath, lines.join('\n') + '\n');
  const report = {
    municipality: { code: 500089, name: 'Praha 2', areaM2: feature.properties.SHAPE__Area },
    boundary: { file: boundaryPath, sha256: digest(await readFile(boundaryPath)) },
    source: sources.map(({ sheet, file, url, bytes, sha256 }) => ({ sheet, file, url, bytes, sha256 })),
    tile: TILE_NAME, tileRecords: tile.buildings.length, inMunicipality: records.length,
    competitionMarginM: 150, competitionOutlines: outlineCount, candidates: objects.length,
    results: audited,
  };
  await writeFile(jsonPath, JSON.stringify(report, null, 2) + '\n');
  const counts = Object.groupBy ? Object.groupBy(audited, row => row.result) : audited.reduce((out, row) => {
    (out[row.result] ??= []).push(row); return out;
  }, {});
  const summary = Object.fromEntries(Object.entries(counts).map(([key, rows]) => [key, rows.length]));
  return { report, summary, tsvPath, jsonPath, rows, acceptedObjects: accepted, records, iprObjects: objects, terrain };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const defaultOut = join(homedir(), 'vysledek/N06');
  const result = await runAudit({
    boundaryPath: option('boundary', join(defaultOut, 'praha2.geojson')),
    rawDir: resolveRawDir(option('raw', join(homedir(), 'data-raw'))),
    tsvPath: option('tsv', join(defaultOut, 'inventura.tsv')),
    jsonPath: option('json', join(defaultOut, 'inventura.json')),
  });
  console.log(JSON.stringify({ summary: result.summary, tileRecords: result.report.tileRecords,
    inMunicipality: result.report.inMunicipality, competitionOutlines: result.report.competitionOutlines,
    candidates: result.report.candidates, sources: result.report.source, tsv: result.tsvPath }, null, 2));
}
