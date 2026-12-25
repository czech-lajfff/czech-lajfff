// Offline zkouška #550: --mode=main na základu, --mode=davka až v kopii s lokálním registrem.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Ray, Vector3 } from 'three';
import { decodeTile, decodeTerrain, tileFile } from '../../src/data/worldCodec.mjs';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { batch, candidates } from '../../tools/ipr-3d/candidates/p1-narodni.mjs';

const views = [
  ['ulice', [-418, null, 843], [-434, 21, 832]],
  ['sever', [-451, 34, 813], [-448, 26, 834]],
  ['jih', [-443, 34, 853], [-448, 26, 834]],
  ['ostrovni', [-508, 55, 787], [-448, 20, 834]],
];
// Sdílený test při 404 navštíví jen první kameru. NearFacadeIndex mění indexy
// podle trasy kamery, proto i referenci pro 404 pořizujeme zvlášť, bez přeletu.
const reference404 = process.argv.includes('--reference-404');
if (reference404) assert.ok(process.argv.includes('--mode=main'));

// Nad hotovým výstupem převodníku (vite-node --ipr=…) nebo v prohlížeči (node).
const dir = process.argv.find(arg => arg.startsWith('--ipr='))?.slice(6);
if (dir) await checkRoof(dir);
else await checkIprBuildingBatch({
  label: 'p1-narodni',
  tile: batch.tile,
  previous: [],
  views: reference404 ? views.slice(0, 1) : views,
  ridges: [[-452.2, 29.5, 833.4]],
  routes: [
    [[-507, 790.7], [-500, 792], [-493, 793.3]],
    [[-429.2, 815.7], [-428.3, 822.2], [-423.3, 847.1]],
  ],
  entrances: [
    { osm: 3530690945, type: 'restaurant' },
    { osm: 358488347, type: 'pub' },
    { osm: 1259512653, type: 'restaurant' },
  ],
});

async function checkRoof(dir) {
  const { pointInRing } = await import('../../src/core/util.ts');
  const { sampleHeight } = await import('../../src/world/heightfield.ts');
  const { fitIprRoof } = await import('../../src/world/iprRoof.ts');
  const { buildTileGeometry, buildLodGeometry } = await import('../../src/world/buildingGeometry.ts');

  const [tx, tz] = batch.tile, file = tileFile(tx, tz);
  assert.equal(candidates.length, 1);
  const [{ id, iprId }] = candidates;
  const json = name => JSON.parse(readFileSync(join(dir, name), 'utf8'));
  const { slot } = json('manifest.json').objects.find(o => o.id === iprId);
  assert.deepEqual(json('osm-links.json').buildings.filter(b => b.slot === slot), [{ slot, id }]);
  const faces = decodeIprTile(Uint8Array.from(readFileSync(join(dir, file))).buffer, tx, tz);
  const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const rec = decodeTile(readFileSync(join('public/data/world', file))).buildings.find(b => b.id === id);
  const heights = Array.from({ length: rec.p.length / 2 }, (_, i) => sampleHeight(terrain, rec.p[2 * i], rec.p[2 * i + 1]));
  const base = Math.min(...heights), top = Math.max(...heights) + rec.h;
  const roof = fitIprRoof(rec, faces.get(slot), base);
  assert.ok(roof && roof.seamWidth < .08 && Math.abs(roof.eave - 24.1794) < .001);
  const info = { rec, base, top, iprRoof: roof };
  const near = buildTileGeometry([info], () => false);
  const far = buildLodGeometry([{ b: rec, base, tx, tz }], undefined, false, new Map([[id, info]]));

  // Pořadí indexů může obrátit líc i při správné normále, zvlášť u klínu nulové výšky na jednom konci.
  for (const { index, position, normal } of [near, far]) {
    let joins = 0, risers = 0;
    for (let i = 0; i < index.length; i += 3) {
      const n = new Vector3().fromArray(normal, 3 * index[i]);
      const tri = Array.from(index.subarray(i, i + 3), j => new Vector3().fromArray(position, 3 * j));
      const [a, b, c] = tri, low = Math.min(a.y, b.y, c.y);
      if (low < roof.eave - .0001) continue;
      assert.ok(n.y >= 0);
      if (n.y || b.clone().sub(a).cross(c.clone().sub(a)).length() < 1e-6) continue;
      const center = a.clone().add(b).add(c).divideScalar(3);
      const side = sign => center.clone().addScaledVector(n, sign * .0001);
      const hit = sign => new Ray(side(sign), n.clone().multiplyScalar(-sign)).intersectTriangle(a, b, c, true, new Vector3());
      assert.ok(hit(1) && !hit(-1), 'Obrácený líc svislé plochy.');
      if (low < roof.eave + .0001) {
        const outside = side(1), inside = side(-1);
        assert.ok(!pointInRing(outside.x, outside.z, rec.p) && pointInRing(inside.x, inside.z, rec.p));
        joins++;
      } else {
        // Normála ven od vnitřního bodu zvýšeného světlíku.
        assert.ok((center.x + 448.5) * n.x + (center.z - 831.5) * n.z > 0);
        risers++;
      }
    }
    assert.deepEqual([joins, risers], [29, 22]);
  }
  console.log('✓ Pštrossova: vazba, osazení a orientace svislých ploch v obou LOD.');
}
