// Inventura nad uloženým výřezem oficiální hranice MČ (viz docs/IPR-3D-PRAHA1.md).
import { readdirSync, readFileSync } from 'node:fs';
import polygonClipping from 'polygon-clipping';
import { TILE_SIZE, decodeBase, decodeTile } from '../../src/data/worldCodec.mjs';
import { borderProofs } from './border-roofs.mjs';
import { toLocal } from '../lib/proj.mjs';
import { asPolygon, inRing, multiArea, roadFootprint } from './geometry.mjs';

if (process.argv.length < 3 || process.argv.length > 4) {
  throw new Error('Použití: node tools/ipr-3d/praha1.mjs hranice.geojson [kod_mc=500054]');
}
const districtCode = process.argv.length === 4 ? Number(process.argv[3]) : 500054;
if (!Number.isSafeInteger(districtCode) || districtCode <= 0) throw new Error('Neplatný kód MČ.');
const buildingTiles = JSON.parse(readFileSync(new URL('../../src/data/iprBuildingTiles.json', import.meta.url), 'utf8'));
const { features } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const feature = features.find(f => f.properties.kod_mc === districtCode);
if (!feature) throw new Error(`Ve výřezu chybí hranice MČ (${districtCode}).`);
const { type, coordinates } = feature.geometry;
if (type !== 'Polygon' && type !== 'MultiPolygon') throw new Error(`Hranice MČ ${districtCode} nemá polygonovou geometrii.`);
const district = (type === 'Polygon' ? [coordinates] : coordinates)
  .map(p => p.map(r => r.map(([lon, lat]) => toLocal(lat, lon))));
const directory = new URL('../../public/data/world/', import.meta.url);
const read = file => readFileSync(new URL(file, directory));
const intersects = shape => shape.length ? multiArea(polygonClipping.intersection(district, shape)) : 0;
const contains = p => district.some(([outer, ...holes]) => inRing(p, outer) && !holes.some(r => inRing(p, r)));

const tiles = [];
for (const file of readdirSync(directory)) {
  const m = /^t_(-?\d+)_(-?\d+)\.bin$/.exec(file);
  if (!m) continue;
  const [tx, tz] = m.slice(1).map(Number);
  const x = tx * TILE_SIZE, z = tz * TILE_SIZE, u = x + TILE_SIZE, v = z + TILE_SIZE;
  const area = intersects(asPolygon([[x, z], [u, z], [u, v], [x, v]]));
  if (area <= 1) continue; // odfiltruje bodové a liniové dotyky
  const buildings = decodeTile(read(file)).buildings.filter(({ p }) => {
    const xs = p.filter((_, i) => i % 2 === 0), zs = p.filter((_, i) => i % 2 === 1);
    return contains([(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2]);
  });
  const roofIds = new Set((buildingTiles[file] ?? []).map(({ id }) => id));
  // U společného slotu leží druhý obrys v sousední dlaždici.
  for (const p of borderProofs) {
    if (p.neighbour === file && p.secondOsmId && buildingTiles[p.owner]?.some(
      r => r.slot === p.slot && r.secondOsmId === p.secondOsmId)) roofIds.add(p.secondOsmId);
  }
  const stagedRoofs = new Set(buildings.filter(({ id }) => roofIds.has(id)).map(({ id }) => id));
  tiles.push({
    tx, tz, hectares: area / 1e4, buildingCenters: buildings.length, roofs: stagedRoofs.size,
    remaining: buildings.length - stagedRoofs.size,
  });
}
tiles.sort((a, b) => a.tz - b.tz || a.tx - b.tx);

const base = decodeBase(read('base.bin'));
const bridges = base.bridges.filter(b => b.name && !b.tunnel && intersects(roadFootprint([b])) > 1)
  .map(({ id, name, t }) => ({ id, name, type: t }));
console.log(JSON.stringify({ tiles, bridges }, null, 2));
