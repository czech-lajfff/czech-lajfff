// Stejné pohledy jako #595, navíc z obou stran společného štítu.
import assert from 'node:assert/strict';
import { iprRidges } from '../lib/ipr-ridges.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

async function inspect(page, { key, active }) {
  const { collision, walls } = await page.evaluate(async ({ key, active }) => {
    const g = window.game, c = g.collision;
    const { hash01 } = await import('/src/core/util.ts');
    const samples = [[-54, 378], [-30, 350.5], [-20, 375.5], [0, 355.4]];
    const collision = {
      street: samples.map(([x, z]) => [c.groundAt(x, z), c.freeSpot(x, z, .35, 1)]),
      // Průchod obrysem obou domů v úrovni chodce musí zastavit stěna.
      facadeFromRytirska: c.rayDistance(-36, 383, -45, 369, 11),
      facadeFromKotcich: c.rayDistance(-43, 354, -39, 373, 11),
      doors: [4202172995, 4209679910].map(id => ({
        id,
        positions: g.places.doors.filter(d => d.tile === key && d.seed === 1 + Math.floor(hash01(id) * 1e6))
          .map(({ x, z, type }) => ({ x, z, type, ground: c.groundAt(x, z).y, approach: c.freeSpot(x, z, .35, 2.15) })),
      })),
    };
    if (!active) return { collision };
    const { Vector3, Ray } = await import('/node_modules/.vite/deps/three.js');
    const b = g.buildings;
    const { mesh: lod, range } = window.iprLodBlock(key);
    const a = new Vector3(), v = new Vector3(), w = new Vector3(), hit = new Vector3();
    const start = [-44.7000008, 372.5];
    const length = Math.hypot(7.8000008, 7.2);
    const dx = 7.8000008 / length, dz = 7.2 / length;
    function count(parts, s, asl, fromLower) {
      const x = start[0] + dx * s, z = start[1] + dz * s;
      const direction = new Vector3(dz, 0, -dx).multiplyScalar(fromLower);
      const center = new Vector3(x, asl - g.terrain.waterLevelAsl, z);
      const ray = new Ray(center.clone().addScaledVector(direction, -.5), direction);
      let front = 0, back = 0;
      for (const [geometry, first, n] of parts) {
        const position = window.iprLodView(geometry.attributes.position), index = geometry.index.array;
        const limit = position === geometry.attributes.position ? 1e-6 : 9e-4; // blok LOD: krok 1/32 m
        for (let i = first; i < first + n; i += 3) {
          a.fromBufferAttribute(position, index[i]);
          v.fromBufferAttribute(position, index[i + 1]);
          w.fromBufferAttribute(position, index[i + 2]);
          if (ray.intersectTriangle(a, v, w, true, hit) && hit.distanceToSquared(center) < limit) front++;
          if (ray.intersectTriangle(a, w, v, true, hit) && hit.distanceToSquared(center) < limit) back++;
        }
      }
      return { front, back };
    }
    const near = b.tiles.get(key).meshes.map(m => [m.geometry, 0, m.geometry.index.count]);
    const far = [[lod.geometry, range.indexStart, range.indexCount]];
    const walls = [];
    for (const [lod, parts] of [near, far].entries()) {
      const samples = Array.from({ length: 13 }, (_, i) => [4.87665, 208.04 + i * .5, 1]);
      samples.push([.004, 208.363, -1]); // úzký úsek, kde je vyšší čp. 528
      samples.push([10.49, 207.49, 1]);
      for (const [s, y, direction] of samples) {
        walls.push({ lod, s, y, towardHigher: count(parts, s, y, direction), towardLower: count(parts, s, y, -direction) });
      }
    }
    return { collision, walls };
  }, { key, active });
  assert.ok(collision.street.every(([ground]) => !ground.water), `Kóty ulic: ${JSON.stringify(collision.street)}`);
  assert.ok(collision.facadeFromRytirska < 16 && collision.facadeFromKotcich < 19, `Kolize průchodu fasádou: ${JSON.stringify(collision)}`);
  for (const { lod, s, y, towardHigher, towardLower } of walls ?? []) {
    assert.ok(towardHigher.front > 0 && towardHigher.back === 0 &&
      towardLower.front === 0 && towardLower.back > 0, `LOD${lod}, s=${s}, Bpv=${y}: ${JSON.stringify({ towardHigher, towardLower })}`);
  }
  if (walls) console.log(`✓ ${walls.length} průsečíků štítu v obou LOD, z každé strany ověřeno pořadí líce a rubu.`);
  return { collision, sections: walls?.length };
}

await checkIprBuildingBatch({
  label: 'ipr-praha1-d4',
  tile: [-1, 0],
  previous: [{ tile: [-2, 0], ridge: iprRidges['-2,0'][0] }],
  views: [
    ['rytirska', [-52, null, 400], [-39, 22, 376]],
    ['hrana', [4, 24, 369], [-40, 25, 374]],
    ['strechy', [-12, 62, 385], [-31, 21, 363]],
    ['stit-528', [-51, 36, 377], [-41, 27, 375.8]],
    ['stit-529', [-32, 36, 375], [-41, 27, 375.8]],
  ],
  ridges: iprRidges['-1,0'],
  walkViewport: { width: 800, height: 450 },
  routes: [
    [[-54, 378], [-30, 350.5]], // V Kotcích podél obou domů.
    [[-20, 375.5], [0, 355.4], [6, 349.4]], // Rytířská přes hranu x = 0.
  ],
  entrances: [{ osm: 13659159850, type: 'fast_food' }],
  inspect,
});
