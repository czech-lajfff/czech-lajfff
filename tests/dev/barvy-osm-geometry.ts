// npx vite-node tests/dev/barvy-osm-geometry.ts (tentýž skript zkopírovat do worktree main).
// Offline A/B: stejné vstupy s plochým terénem, SHA-256 geometrie a barvy zvlášť.
// Nejde o rozpočet živé scény: ten hlídá budget.mjs.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { decodeLod, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileQuadrants, type GeoArrays } from '../../src/world/buildingGeometry';
import { isHiddenBuilding } from '../../src/world/landmarkRules';

const dir = new URL('../../public/data/world/', import.meta.url);
const read = (file: string) => readFileSync(new URL(file, dir));
const { list, tileSize } = JSON.parse(read('index.json').toString('utf8')) as { list: number[][]; tileSize: number };
const meshes = [0, 0], triangles = [0, 0];
const geometry = [createHash('sha256'), createHash('sha256')];
const colours = [createHash('sha256'), createHash('sha256')];
function add(g: GeoArrays | null, level: number): void {
  if (!g) return;
  meshes[level]++;
  triangles[level] += g.index.length / 3;
  for (const stream of [g.position, g.normal, g.index, g.extra]) {
    geometry[level].update(stream.length + '|').update(stream);
  }
  geometry[level].update(JSON.stringify([g.roofs, g.sphere, g.detail]));
  colours[level].update(g.color);
}
for (const [tx, tz] of list) {
  const { buildings } = decodeTile(read(tileFile(tx, tz)));
  const placed = buildings.map((rec) => ({ rec, base: 0, top: rec.h }));
  const quads = buildTileQuadrants(placed, isHiddenBuilding, (tx + 0.5) * tileSize, (tz + 0.5) * tileSize);
  for (const g of quads) add(g, 0);
}
for (const { tx, tz, buildings } of decodeLod(read('lod.bin')).tiles) {
  const block = buildings.map((b) => ({ b, base: 0, tx, tz }));
  add(buildLodGeometry(block, () => 0, true), 1);
}
console.table(geometry.map((h, lod) => ({
  lod, meshes: meshes[lod], triangles: triangles[lod], geometry: h.digest('hex'), colours: colours[lod].digest('hex'),
})));
