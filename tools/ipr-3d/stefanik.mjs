// Zaměření na main, bez zápisu do dat. Příprava vstupů a význam řezů: docs/IPR-STEFANIK.md.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import polygonClipping from 'polygon-clipping';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges.ts';
import { deckFrame } from '../../src/world/bridgeEdges.ts';
import { sampleHeight } from '../../src/world/heightfield.ts';
import { RiverMask } from '../../src/world/river.ts';
import { toLocal } from '../lib/proj.mjs';
import { inRing, multiArea, projectedFootprint, triangulateFace } from './geometry.mjs';
import { matchBridges, prepareObjects } from './pilot.mjs';
import { iprToLocal, krovakBounds, krovakToWgs } from './projection.mjs';
import { readShapeArchive } from './shapefile.mjs';
import { ATTRIBUTION, LICENSE, SOURCES, fileDigest } from './sources.mjs';
import { readRiver } from '../lib/river-files.mjs';

const section = 'Štefánikův most', iprId = 1000523;
const data = new URL('../../public/data/', import.meta.url);

export function mainBridge() {
  const read = file => readFileSync(new URL(file, data));
  const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
  const water = new RiverMask(base.water, readRiver(), base.bbox);
  const terrain = {
    data: grid, waterLevelAsl: grid.waterLevelAsl, heightAt: (x, z) => sampleHeight(grid, x, z), bankAt: (x, z) => sampleHeight(grid, x, z),
    isWater: (x, z) => water.isWater(x, z), waterLevelAt: (x, z) => water.levelAt(x, z),
  };
  return { base, terrain, bridges: new Bridges(base, terrain) };
}

// Středy dvojic uzlů vozovek u nástupů, zaokrouhlení OSM na dm. Kladné u k východu.
const ax = 427.7, az = -611.3;
const { station, offset, ux, uz } = deckFrame(ax, az, 390, -859.8);
export const at = (s, u) => [ax + ux * s - uz * u, az + uz * s + ux * u];
const frame = ([x, z]) => [station(x, z), -offset(x, z)];
const extent = a => [Math.min(...a), Math.max(...a)];

// Čísla záznamů SHP od 1 jsou platná výhradně pro připnutý archiv. V DBF je vše „Most“.
export function role(record) {
  if ([15526, 15525, 15504, 15532, 15482, 15539, 15459, 15546].includes(record)) return 'deck';
  if ((record >= 15509 && record <= 15524) || (record >= 15487 && record <= 15503) ||
      (record >= 15464 && record <= 15481)) return 'soffit';
  if ([15538, 15545].includes(record)) return 'foot';
  if ([15530, 15531, 15537, 15544, 15561].includes(record)) return 'closure';
  return 'side';
}

// Svislá přímka proti trojúhelníkům v herních souřadnicích, y v Bpv.
// Dvě sousední plochy na společné hraně mají dát jen jednu kótu.
export function hits(triangles, x, z) {
  const values = [];
  for (const [a, b, c] of triangles) {
    const bx = b[0] - a[0], bz = b[2] - a[2], cx = c[0] - a[0], cz = c[2] - a[2];
    const d = bx * cz - bz * cx;
    if (Math.abs(d) < 1e-8) continue;
    const i = ((x - a[0]) * cz - (z - a[2]) * cx) / d;
    const j = (bx * (z - a[2]) - bz * (x - a[0])) / d;
    if (i < -1e-8 || j < -1e-8 || i + j > 1 + 1e-8) continue;
    const y = a[1] + i * (b[1] - a[1]) + j * (c[1] - a[1]);
    if (!values.some(v => Math.abs(v - y) < 1e-5)) values.push(y);
  }
  return values.sort((a, b) => a - b);
}

async function check(file, sha256) {
  const digest = await fileDigest(file);
  if (digest.sha256 !== sha256) throw new Error(`Nesouhlasí SHA-256: ${file}`);
  return digest;
}

async function loadModel(dir, base) {
  const source = SOURCES.bridges, zip = resolve(dir, source.file);
  if (source.sha256 !== 'c0ba787f95c445af95447f0841cb6b13f81c98f759d4fb58e44aa59c95d99f97') {
    throw new Error('Změna archivu vyžaduje novou klasifikaci záznamů Štefánikova mostu.');
  }
  await check(zip, source.sha256);
  const boundary = resolve(dir, 'praha1.geojson');
  const district = await check(boundary, '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
  const { geometry } = JSON.parse(readFileSync(boundary)).features.find(f => f.properties.kod_mc === 500054);
  const polygons = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates)
    .map(p => p.map(r => r.map(([lon, lat]) => toLocal(lat, lon))));
  const records = readShapeArchive(zip, 'mosty', krovakBounds([300, -950, 500, -550]));
  const roads = base.bridges.filter(w => w.name === section && w.bridge && !w.tunnel);
  const objects = prepareObjects(records, 0);
  const [match] = matchBridges(roads, objects, [{ section, ids: roads.map(w => w.id), iprId }]);
  const model = objects.find(o => o.id === iprId);
  if (match.status !== 'accepted' || model.invalid.length) throw new Error('Změna shody nebo triangulace IPR.');
  const parts = [];
  const groups = { deck: [], soffit: [], closure: [], side: [], foot: [] };
  for (const f of records.filter(r => r.id === iprId)) {
    const rings = f.rings.map(r => r.map(p => iprToLocal(p, 0)));
    const kind = role(f.record), vertices = rings.flat();
    groups[kind].push(...triangulateFace(rings));
    if (kind !== 'side') parts.push({ record: f.record, kind,
      s: extent(vertices.map(([x, , z]) => station(x, z))), u: extent(vertices.map(([x, , z]) => -offset(x, z))),
      bpv: extent(vertices.map(([, y]) => y)) });
  }
  const footprint = projectedFootprint(groups.deck);
  const clipped = polygonClipping.intersection(footprint, polygons);
  const area = p => ({ m2: multiArea(p), s: extent(p.flat(2).map(([x, z]) => station(x, z))) });
  // Přesné průsečíky obvodu ořezané desky s podélnými profily, ne zaokrouhlení na metry.
  const cuts = (shape, u) => shape.flat(1).flatMap(r => crossings(r.map(p => frame(p).reverse()), u))
    .map(([, s]) => s).sort((a, b) => a - b);
  const info = {
    source, license: LICENSE, attribution: ATTRIBUTION, dates: model.dates, match, district,
    triangles: Object.fromEntries(Object.entries(groups).map(([k, t]) => [k, t.length])),
    total: area(footprint), praha1: area(clipped), parts,
    limits: [-10, -6, 0, 6, 10].map(u => ({ u, total: cuts(footprint, u), praha1: cuts(clipped, u) })),
  };
  return { info, groups, footprint, inside: p => polygons.some(([outer, ...holes]) =>
    inRing(p, outer) && !holes.some(r => inRing(p, r))) };
}

// Úsečky osy OSM nebo DI přes rovinu příčného řezu.
export function crossings(line, s) {
  const result = [];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    if ((a[0] > s) === (b[0] > s)) continue;
    result.push(a.map((x, j) => x + (b[j] - x) * (s - a[0]) / (b[0] - a[0])));
  }
  return result;
}

function osmLines(base) {
  return [...base.bridges, ...base.bridgeRails].filter(w => w.bridge && !w.tunnel)
    .map(({ id, t, p }) => ({ id, t, line: Array.from({ length: p.length / 2 },
      (_, i) => frame([p[2 * i], p[2 * i + 1]])) }))
    .filter(w => w.line.some(([s, u]) => s >= -1 && s <= 265 && Math.abs(u) < 14));
}

// Volitelná kontrola vybraných veřejných linií, ne obecný čteč JVF. Jen otisknuté soubory.
async function controlLines(dir) {
  const lines = [];
  const zip = resolve(dir, 'VS_CZ010_MOMC_500054_20261130_DI.jvf.zip');
  await check(zip, 'd175c825932993ecde46edc779b932cd7449ab3450eb63b1342681c290a9b4e5');
  const xml = execFileSync('unzip', ['-p', zip], { encoding: 'utf8', maxBuffer: 24 * 1024 ** 2 });
  for (const id of [1000414275181, 1000414275319, 1000414274983, 1000414274760, 1000428539325, 1000284630593]) {
    const start = xml.indexOf(`<atr:ID>${id}</atr:ID>`);
    if (start < 0) continue;
    const geom = xml.slice(start, xml.indexOf('</gml:LineString>', start));
    const dim = id === 1000284630593 ? 2 : 3;
    if (!geom.includes(`srsName="EPSG:5514" srsDimension="${dim}"`)) throw new Error(`Neplatná geometrie DI ${id}`);
    const p = geom.match(/<gml:posList>([^<]+)<\/gml:posList>/)[1].trim().split(/\s+/).map(Number);
    const line = [];
    for (let i = 0; i < p.length; i += dim) {
      const [s, u] = frame(toLocal(...krovakToWgs(p[i], p[i + 1])));
      line.push(dim === 2 ? [u, s] : [s, u, p[i + 2]]);
    }
    lines.push({ id, line, dim });
  }
  if (lines.length !== 6) throw new Error('Chybí kontrolní linie DI.');
  return lines;
}

// Skutečný spodní líc dávky včetně souběžných desek a pilířů; deckAt vrací jen horní povrch.
function mainFaces(bridges, datum) {
  const mesh = bridges.batch.mesh, { index, attributes: { position: p } } = mesh.geometry;
  const triangles = [];
  for (const { fullId } of bridges.cells) {
    const { indexStart, indexCount } = mesh.getGeometryRangeAt(fullId);
    for (let i = indexStart; i < indexStart + indexCount; i += 3) {
      const t = [0, 1, 2].map(j => index.getX(i + j)).map(k => [p.getX(k), p.getY(k) + datum, p.getZ(k)]);
      if (t.every(([x]) => x < 300) || t.every(([x]) => x > 500) ||
          t.every(([, , z]) => z < -950) || t.every(([, , z]) => z > -550)) continue;
      triangles.push(t);
    }
  }
  return triangles;
}

export function distance({ s, u }, [[a, b], [c, d]]) {
  const x = c - a, y = d - b;
  const t = Math.max(0, Math.min(1, ((s - a) * x + (u - b) * y) / (x * x + y * y || 1)));
  return Math.hypot(s - a - t * x, u - b - t * y);
}

const steps = (from, to, step) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

export async function survey(dir, di) {
  const { base, bridges, terrain } = mainBridge();
  const { info, groups, footprint, inside } = await loadModel(dir, base);
  const datum = terrain.waterLevelAsl, mesh = mainFaces(bridges, datum);
  const ways = osmLines(base), controls = di ? await controlLines(di) : [];
  function sample(s, u) {
    const p = at(s, u), [x, z] = p;
    const h = bridges.deckAt(x, z), main = h === null ? null : h + datum;
    const ground = terrain.heightAt(x, z) + datum;
    const water = terrain.isWater(x, z) ? terrain.waterLevelAt(x, z) + datum : null;
    const deck = hits(groups.deck, x, z).at(-1) ?? null;
    const soffit = hits(groups.soffit, x, z)[0] ?? null;
    const bottom = hits(mesh, x, z)[0] ?? null;
    return { s, u, x, z, p1: inside(p), ground, water, main, bottom, deck, soffit,
      delta: deck !== null && main !== null ? deck - main : null,
      clearance: soffit !== null && water !== null ? soffit - water : null };
  }
  const sections = [-8, 0, 1, 24, 47, 48, 55, 66, 76, 109, 140, 143, 148, 175, 207, 210, 243, 251, 252, 260, 268, 290]
    .map(s => ({
      s, edges: footprint.flat(1).flatMap(r => crossings(r.map(frame), s)).map(([, u]) => u).sort((a, b) => a - b),
      across: steps(-14, 14, .5).map(u => sample(s, u)),
      osm: ways.flatMap(({ id, t, line }) => crossings(line, s).map(([, u]) => ({ id, t, ...sample(s, u) }))),
      di: controls.filter(c => c.dim === 3).flatMap(({ id, line }) =>
        crossings(line, s).map(([, u, bpv]) => ({ id, bpv, ...sample(s, u) }))),
    }));
  const profile = steps(-10, 295, 1).map(s => sample(s, 0));
  const fairway = controls.filter(c => c.dim === 2).flatMap(({ line }) =>
    steps(-20, 20, .25).flatMap(u => crossings(line, u).map(([, s]) => sample(s, u))));
  const walls = bridges.walls.map(w => [frame([w.ax, w.az]), frame([w.bx, w.bz])])
    .filter(([[s, u]]) => s > 0 && s < 265 && Math.abs(u) < 20);
  // Nejbližší kolizní hrana main podél dvourozměrné osy DI. Člun má poloměr 1,8 m.
  for (const p of fairway) p.wallDistance = Math.min(...walls.map(w => distance(p, w)));
  const files = {};
  for (const file of ['world/base.bin', 'terrain.bin', 'river.json', 'river-levels.json']) files[file] = await fileDigest(new URL(file, data));
  return { info, files, datum, profile, sections, walls, fairway };
}

if (!import.meta.env.VITEST) {
  const [, , dir, di] = process.argv;
  if (!dir) throw new Error('Použití: npx vite-node tools/ipr-3d/stefanik.mjs ADRESÁŘ_IPR [ADRESÁŘ_DI]');
  const report = await survey(dir, di);
  console.log(JSON.stringify(report, (_, v) => typeof v === 'number' ? +v.toFixed(5) : v));
}
