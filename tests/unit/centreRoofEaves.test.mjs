import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import polygon from 'polygon-clipping';
import { decodeLod, decodeTile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry, buildWalkableRoofSupport } from '../../src/world/buildingGeometry';
import { MORZIN } from '../../src/world/morzinPalace';
import { LICHTENSTEIN_PALACE } from '../../src/world/surveyedFacade';
import { multiArea } from '../../tools/ipr-3d/geometry.mjs';

const mm = value => Math.round(value * 1000) / 1000;
const ring = points => Array.from({ length: points.length / 2 },
  (_, i) => [mm(points[i * 2]), mm(points[i * 2 + 1])]);
const projection = triangles => polygon.union(...triangles
  .map(tri => [tri.map(([x, , z]) => [mm(x), mm(z)])])
  .filter(tri => multiArea([tri]) > 1e-5));

function roofTriangles(rendered, height, marked = false) {
  const roof = [];
  for (let i = 0; i < rendered.index.length; i += 3) {
    const at = Array.from(rendered.index.subarray(i, i + 3), k => k * 3);
    if (at.every(k => rendered.normal[k + 1] > .005 &&
      (marked ? rendered.extra[k / 3 * 4 + 3] <= -1 : rendered.position[k + 1] > height - 6)))
      roof.push(at.map(k => Array.from(rendered.position.subarray(k, k + 3))));
  }
  return roof;
}

// Horní plocha korunní římsy Lichtenštejnského paláce: pás hluboký 0,26 m před stěnou
// od (-1369.1, -42.2) k (-1372.4, -77.3) ve výšce 8,11 m.
const lichtensteinCornice = tri => tri.every(([x, y, z]) => Math.abs(y - 8.11) < .01 &&
  Math.abs((x + 1369.1) * -35.1 - (z + 42.2) * -3.3) / Math.hypot(3.3, 35.1) < .27);

const houses = [
  ['-3_-1', 74161, 74162],
  ['-3_-1', 86177, 5651347],
  ['0_0', 4460726, 173673157],
  ['-1_0', 27859067, 1925078],
  ['-3_-1', 86175, 480356996],
];

it.each(houses)('náhradní střecha %s / %i zachová okraj u souseda %i', (tile, id, neighbour) => {
  const { buildings } = decodeTile(readFileSync(`public/data/world/t_${tile}.bin`));
  const rec = buildings.find(b => b.id === id);
  const other = buildings.find(b => b.id === neighbour);
  const shape = [rec.p, ...(rec.holes ?? [])].map(ring);
  const adjacent = [other.p, ...(other.holes ?? [])].map(ring);
  const info = { rec, base: 0, top: rec.h };
  const rendered = buildTileGeometry([info], () => false);
  const roof = roofTriangles(rendered, rec.h, id === MORZIN);
  expect(roof.some(points => Math.max(...points.map(p => p[1])) - Math.min(...points.map(p => p[1])) > .3)).toBe(true);
  const walkable = buildWalkableRoofSupport(info), support = [];
  for (let k = 0; k < walkable.length; k += 9) {
    support.push([k, k + 3, k + 6].map(i => Array.from(walkable.subarray(i, i + 3))));
  }
  for (const tris of [roof, support]) {
    const cover = projection(tris);
    // Korunní římsa Lichtenštejnského paláce vyčnívá nad nízký díl s balkonem, který stojí
    // před ním. Není to střecha, jen z kontroly přesahu se vyřadí právě ona.
    const overhang = id === LICHTENSTEIN_PALACE && tris === roof
      ? projection(tris.filter(tri => !lichtensteinCornice(tri))) : cover;
    const beyondWall = polygon.difference(overhang, shape);
    expect(multiArea(polygon.intersection(beyondWall, adjacent))).toBeLessThan(.10);
    expect(multiArea(polygon.difference(shape, cover))).toBeLessThan(.10);
  }
});

const lod = decodeLod(readFileSync('public/data/world/lod.bin'));
it.each(houses)('LOD1 %s / %i zachová okraj zjednodušeného půdorysu', (tile, id) => {
  const [tx, tz] = tile.split('_').map(Number);
  const { buildings } = lod.tiles.find(t => t.tx === tx && t.tz === tz);
  const b = buildings.find(rec => rec.id === id);
  const rendered = buildLodGeometry([{ b, base: 0, tx, tz }], undefined, true, undefined, undefined, true);
  const cover = projection(roofTriangles(rendered, b.h, id === MORZIN));
  // Ruční LOD Morzinského paláce zachovává křídla a dvůr z detailních dat.
  // Zjednodušený obdélník v lod.bin překrývá dvůr i sousední stavby.
  const detail = id === MORZIN
    ? decodeTile(readFileSync(`public/data/world/t_${tile}.bin`)).buildings.find(rec => rec.id === id)
    : null;
  const footprint = detail ? [detail.p, ...detail.holes].map(ring) : [ring(b.p)];
  expect(multiArea(polygon.difference(cover, footprint))).toBeLessThan(.10);
  expect(multiArea(polygon.difference(footprint, cover))).toBeLessThan(.10);
  if (detail) expect(multiArea(polygon.intersection(cover, [footprint[1]]))).toBeLessThan(.10);
});
