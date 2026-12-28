// node tools/build-slope-roofs.mjs data-raw/osm.json data-raw/ipr-vysky
// U malých domů bez pater a bez výšky se odhad 15–22 m přičetl ještě k celému svahu.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { decodeTerrain, decodeTile, unpackWorldSync } from '../src/data/worldCodec.mjs';
import { wgsToKrovak } from './fetch-dem.mjs';
import { toLatLon } from './lib/proj.mjs';
import { sampleGrid } from './lib/regionBuild.mjs';
import { outlineArea, roofSamples, surveyRoof } from './lib/roofHeights.mjs';
import { loadRoofRaster, ROOF_ORIGIN, ROOF_TILE } from './lib/roofRaster.mjs';

const json = path => JSON.parse(readFileSync(path, 'utf8'));
const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
const models = new Set(readdirSync('public/data/ipr-3d').filter(f => /^osm-links.*\.json$/.test(f))
  .flatMap(f => json('public/data/ipr-3d/' + f).buildings.map(b => b.id)));
const candidates = new Map(), seen = new Set();
for (const f of readdirSync('public/data/world').filter(f => /^t_.*\.bin$/.test(f))) {
  for (const b of decodeTile(unpackWorldSync(readFileSync('public/data/world/' + f))).buildings) {
    if (seen.has(b.id)) { candidates.delete(b.id); continue; }
    seen.add(b.id);
    if (models.has(b.id) || b.minH || b.holes || b.roof || b.h < 15 || b.h > 22 || !['yes', 'civic'].includes(b.t)) continue;
    const area = outlineArea(b.p);
    if (area < 25 || area > 250) continue;
    const feet = [], ring = [];
    for (let i = 0; i < b.p.length; i += 2) {
      const x = b.p[i], z = b.p[i + 1];
      feet.push(sampleGrid(terrain, x, z) + terrain.waterLevelAsl);
      ring.push(...wgsToKrovak(...toLatLon(x, z)));
    }
    const low = Math.min(...feet), high = Math.max(...feet);
    // Dvě podlaží rozdílu. U drobných veřejných budov stačí 2 m, typ přebil odhad podle plochy.
    const small = b.t === 'civic' && area < 80;
    if (high - low >= (small ? 2 : 6.6)) candidates.set(b.id, { ring, low, high, small, h: b.h });
  }
}
const rows = [];
for (const { id, type, tags: t } of json(process.argv[2]).elements) {
  const b = candidates.get(id);
  if (!b || type !== 'way' || !t?.building || t.height || t['building:levels'] || t['building:part'] || t.min_height || t['building:min_level']) continue;
  const { ring, low, high, small, h } = b;
  const tile = i => Math.floor((ring[i] - ROOF_ORIGIN[i % 2]) / ROOF_TILE);
  const names = new Set();
  for (let i = 0; i < ring.length; i += 2) names.add(`abs_${tile(i)}_${tile(i + 1)}.tif`);
  const raster = await loadRoofRaster(process.argv[3], names);
  if (raster.tiles.length !== names.size) throw new Error('Neúplný rastr IPR');
  const { roofAsl } = surveyRoof(raster, ring, low, 0, true);
  if (roofAsl && high + h - roofAsl >= 6.6) rows.push([id, roofAsl]);
  else if (small && !roofSamples(raster, ring).roof.length) rows.push([id, null]);
}
// Domek v zahradách pod Lobkowiczkým palácem (#1412). Má model IPR (objekt 70724, hřeben 233,0 m n. m.), takže ho
// výběr výše vynechá, ale OSM nemá výšku a v nízké kvalitě by na dálku trčel o 13 m nad hřeben jako věž.
rows.push([26426936, 233]);
rows.sort((a, b) => a[0] - b[0]);
for (const [i, suffix] of ['Links', ''].entries())
  writeFileSync(`src/data/slopeRoofs${suffix}.json`, JSON.stringify(rows.map(r => r[i])) + '\n');
