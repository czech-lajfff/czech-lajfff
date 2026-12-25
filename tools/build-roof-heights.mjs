// Katalog kót střech pro domy, které mají v OSM z RÚIAN mylně jedno podlaží (#1419). Pravidlo: tools/lib/roofHeights.mjs.
// Vstup: surová OSM, terén hry a rastr z tools/fetch-roof-heights.mjs. Kóty a ID OSM zapíše do dvou souborů
// (jiné licence, tools/lib/ruianRoofs.mjs). Stejné vstupy dají bajtově stejné soubory.
// Relace (dům s dvorem) se bere jen s jedním vnějším obrysem a když je v dlaždicích.
// Dům, ze kterého pipeline odečetla building:part, se měří jen na zbytku obrysu z vydaných dlaždic (--world).
// Použití: node tools/build-roof-heights.mjs [--osm=data-raw/osm.json] [--raster=data-raw/ipr-vysky] [--world=public/data/world]
//   [--terrain=public/data/terrain.bin] [--out=tools/data/ruian-roof-heights.json] [--report=soubor.json]
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { decodeTerrain, decodeTile, unpackWorldSync } from '../src/data/worldCodec.mjs';
import { wgsToKrovak } from './fetch-dem.mjs';
import { polygonsOf } from './lib/outline.mjs';
import { toLatLon } from './lib/proj.mjs';
import { sampleGrid } from './lib/regionBuild.mjs';
import { isSingleStorey, remainder, requiredEdgeRise, surveyRoof } from './lib/roofHeights.mjs';
import { loadRoofRaster } from './lib/roofRaster.mjs';
import { writeRuianRoofs } from './lib/ruianRoofs.mjs';

const arg = (name, def) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? def;
const { elements } = JSON.parse(await readFile(arg('osm', 'data-raw/osm.json'), 'utf8'));
const terrain = decodeTerrain(await readFile(arg('terrain', 'public/data/terrain.bin')));
const raster = await loadRoofRaster(arg('raster', 'data-raw/ipr-vysky'));

const world = arg('world', 'public/data/world'), drawn = new Map();
for (const f of (await readdir(world)).filter((n) => /^t_-?\d+_-?\d+\.bin$/.test(n)).sort())
  for (const b of decodeTile(unpackWorldSync(await readFile(`${world}/${f}`))).buildings) (drawn.get(b.id) ?? drawn.set(b.id, []).get(b.id)).push(b);

const { ids: tops, quantile, flat, skip, level, edge } = JSON.parse(await readFile(new URL('./data/keep-roof-tops.json', import.meta.url), 'utf8')), keepTop = new Set(tops), flatRoofs = new Set(flat);
const rows = [], report = [], counts = {};
let cut = 0;
for (const el of elements.filter(isSingleStorey).sort((a, b) => a.id - b.id)) {
  const polys = polygonsOf(el), poly = polys[0]?.outer;
  if (!poly || (el.type === 'relation' && (polys.length > 1 || !drawn.has(el.id)))) continue;
  const rest = drawn.has(el.id) ? remainder(poly, drawn.get(el.id)) : undefined;
  if (rest) cut++;
  let foot = -Infinity;
  const rings = (rest ?? [poly]).map((p) => {
    const ring = [];
    for (let i = 0; i < p.length; i += 2) {
      foot = Math.max(foot, sampleGrid(terrain, p[i], p[i + 1]));
      ring.push(...wgsToKrovak(...toLatLon(p[i], p[i + 1])));
    }
    return ring;
  });
  foot += terrain.waterLevelAsl;
  const found = skip.includes(el.id) ? { skip: 'rucne' } : surveyRoof(raster, rings, foot, undefined, quantile[el.id] ?? keepTop.has(el.id), flatRoofs.has(el.id));
  if (level.includes(el.id) && found.rise) found.rise = 0;
  if (edge.includes(el.id) && found.rise) found.rise = requiredEdgeRise(el.id, raster, rings, found.roofAsl);
  const why = found.skip ?? 'opraveno';
  counts[why] = (counts[why] ?? 0) + 1;
  if (found.roofAsl) rows.push([el.id, el.tags['ref:ruian:building'], found.roofAsl, found.rise]);
  report.push({ id: el.id, x: Math.round(poly[0]), z: Math.round(poly[1]), why, h: found.roofAsl && Math.round((found.roofAsl - foot) * 10) / 10, rise: found.rise, share: found.share, even: found.even, cut: !!rest || undefined });
}

writeRuianRoofs(arg('out', 'tools/data/ruian-roof-heights.json'), rows);
if (arg('report')) await writeFile(arg('report'), JSON.stringify(report));
console.log(`Jedno podlaží z RÚIAN: ${report.length} domů (${cut} měřeno na zbytku obrysu), ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ')}`);
