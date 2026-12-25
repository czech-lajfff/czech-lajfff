// Zkušební párování nad širším vzorkem. Zapisuje pouze report na stdout, bez herních dat.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { IPR3_MAX_OBJECTS } from '../../src/data/ipr3dCodec.mjs';
import { decodeBase, decodeTerrain, decodeTile, TILE_SIZE, tileFile } from '../../src/data/worldCodec.mjs';
import { BRIDGES, acceptedObjects, matchBridges, matchBuildings, prepareObjects } from './pilot.mjs';
import { krovakBounds } from './projection.mjs';
import { readShapeArchive } from './shapefile.mjs';
import { encodeTiles } from './tiles.mjs';

const raw = process.argv[2];
if (!raw) throw new Error('Zadejte adresář s archivy ZIP IPR.');
const data = new URL('../../public/data/', import.meta.url);
const read = file => readFileSync(new URL(file, data));
const { waterLevelAsl } = decodeTerrain(read('terrain.bin'));
const base = decodeBase(read('world/base.bin'));
const samples = [
  { sheet: '57-1', archive: 'BD3_Prah_7-1_shp', tiles: [[-4, -1], [-2, 0]] },
  { sheet: '56-1', archive: 'BD3_Prah_6-1_shp', tiles: [[2, -1], [3, 0]] },
  { sheet: '27-9', archive: 'BD3_Krav_7-9_shp', tiles: [[-4, -9], [-3, -8]] },
  { sheet: '58-3', archive: 'BD3_Prah_8-3_shp', tiles: [[-7, 8], [-6, 9]] },
];

const rect = (p) => {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 2) {
    box[0] = Math.min(box[0], p[i]);
    box[1] = Math.min(box[1], p[i + 1]);
    box[2] = Math.max(box[2], p[i]);
    box[3] = Math.max(box[3], p[i + 1]);
  }
  return box;
};
const files = readdirSync(new URL('world/', data)).filter(f => /^t_-?\d+_-?\d+\.bin$/.test(f));
const records = [...new Map(files.flatMap(f => decodeTile(read(`world/${f}`)).buildings.map(b => [b.id, b]))).values()];
const buildings = records.map(b => ({ b, box: rect(b.p) }));
const intersects = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
const inside = ([a, b, c, d], [x, z, u, v]) => (a + c) / 2 >= x && (a + c) / 2 < u &&
  (b + d) / 2 >= z && (b + d) / 2 < v;
const binSize = f => ({ file: f.file, gzipBytes: gzipSync(f.bytes, { level: 9 }).length, triangles: f.triangles });
function previewSizes(objects) {
  const sizes = [];
  // Širší vzorek je odhad. Každou část lze kódovat samostatně i při velké hustotě.
  for (let i = 0; i < objects.length; i += IPR3_MAX_OBJECTS) {
    const tiles = encodeTiles(objects.slice(i, i + IPR3_MAX_OBJECTS));
    sizes.push(...tiles.map(file => ({ part: i / IPR3_MAX_OBJECTS + 1, ...binSize(file) })));
  }
  return sizes;
}
const reasons = matches => Object.fromEntries([...new Set(matches.map(r => r.reason))].sort()
  .map(reason => [reason, matches.filter(r => r.reason === reason).length]));
const details = rows => rows.map(({ name, status, reason, osmIds, candidates }) => ({
  name, status, reason, osmIds, best: candidates[0], second: candidates[1],
}));

const report = { osmBuildings: records.length, bridgeWays: base.bridges.filter(b => b.bridge && !b.tunnel).length,
  samples: [], bridges: [] };
let slot = 0;
for (const { sheet, archive, tiles: sample } of samples) {
  const stem = archive.replace(/[-_]/g, '').replace(/^BD3/, 'BD3_').replace(/shp$/, '');
  for (const [tx, tz] of sample) {
    const x = tx * TILE_SIZE, z = tz * TILE_SIZE;
    const window = [x, z, x + TILE_SIZE, z + TILE_SIZE];
    const extended = [x - 100, z - 100, x + TILE_SIZE + 100, z + TILE_SIZE + 100];
    const local = buildings.filter(({ box }) => intersects(box, extended));
    const selected = new Set(local.filter(({ box }) => inside(box, window)).map(({ b }) => b.id));
    const objects = prepareObjects(readShapeArchive(join(raw, archive + '.zip'), stem, krovakBounds(extended)), waterLevelAsl);
    const rows = matchBuildings(local.map(({ b }) => b), objects, local.map(({ b }) => ({ id: b.id, slot: ++slot })));
    const main = rows.filter(r => selected.has(r.osmIds[0]));
    const accepted = acceptedObjects(main, objects);
    const used = new Set(accepted.map(o => o.id));
    const present = objects.filter(o => o.faces.some(f => f.kind === 1)).filter(o =>
      inside(rect(o.footprint.flat(2).flat()), window));
    report.samples.push({ sheet, tile: tileFile(tx, tz), osm: selected.size, ipr: present.length,
      unpairedIpr: present.filter(o => !used.has(o.id)).length, accepted: accepted.length,
      reasons: reasons(main), encoded: previewSizes(accepted), matches: details(main) });
  }
}

const names = ['Karlův most', 'Mánesův most', 'Čechův most', 'most Legií', 'Jiráskův most', 'Palackého most',
  'Štefánikův most', 'Libeňský most', 'Štvanická lávka', 'most Barikádníků', 'Trojský most', 'Nuselský most'];
const branches = base.bridges.filter(b => b.bridge && !b.tunnel);
const sections = names.map(name => ({
  slot: ++slot, section: name, ids: branches.filter(b => b.name === name).map(b => b.id),
}));
const { minX, minZ, maxX, maxZ } = base.bbox;
const bridges = prepareObjects(readShapeArchive(join(raw, 'mosty_shp.zip'), 'mosty',
  krovakBounds([minX, minZ, maxX, maxZ])), waterLevelAsl);
const matches = matchBridges(branches, bridges, [...BRIDGES, ...sections]);
const accepted = new Map(acceptedObjects(matches, bridges).map(o => [o.slot, o]));
report.bridges = details(matches).map((row, i) => ({
  ...row, encoded: accepted.has(matches[i].slot) ? encodeTiles([accepted.get(matches[i].slot)]).map(binSize) : [],
}));
console.log(JSON.stringify(report, null, 2));
