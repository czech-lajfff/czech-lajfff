// Jen proti samostatným pracovním kopiím, viz docs/IPR-JELENI-STYKY.md.
import assert from 'node:assert/strict';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const option = key => process.argv.find(s => s.startsWith('--' + key + '='))?.split('=')[1];
const row = option('rada') ?? 'A';
const strict = process.argv.includes('--strict');
assert.ok(['A', 'B', 'C'].includes(row));
assert.equal(row === 'A', option('mode') === 'main');
if (row !== 'A') assert.ok(option('srovnat'), 'Chybí srovnání s A.');
if (strict) assert.ok(row === 'C' && option('mode') === 'davka');
const ridges = [[-2151.8, 95.1, -575.8]];
if (row === 'C') ridges.push([-2160.5, 96.3, -566.2], [-2142.8, 95.5, -571.7]);

// Neviditelnost LOD či zahazování rubu nesmí skrýt rozdíl mezi chybějící
// geometrií a obráceným lícem. Čteme indexy přímo z obou nahraných dávek.
let results;
async function inspect(page, { key }) {
  results = await page.evaluate(async key => {
    const { Vector3, Ray } = await import('/node_modules/three/build/three.module.js');
    const b = window.game.buildings, lod = b.lod[0];
    const id = b.lodTiles.find(t => t.key === key).ids[0];
    const range = lod.getGeometryRangeAt(lod.getGeometryIdAt(id));
    const near = b.tiles.get(key).meshes.map(m => [m.geometry, 0, m.geometry.index.count]);
    const far = [[lod.geometry, range.indexStart, range.indexCount]];
    const probes = [
      [-2159.07333, 92.96667, -566.29106, .06370, .99797],
      [-2160.18668, 92.96667, -563.88145, .99099, -.13392],
    ];
    return [near, far].map(batch => probes.map(([x, y, z, nx, nz]) => {
      const centre = new Vector3(x, y, z);
      return [1, -1].map(side => {
        const d = new Vector3(nx, 0, nz).normalize().multiplyScalar(-side);
        const ray = new Ray(centre.clone().addScaledVector(d, -.01), d);
        let front = 0, both = 0;
        const hit = new Vector3();
        for (const [g, start, count] of batch) {
          const position = window.iprLodView(g.attributes.position);
          const point = i => new Vector3().fromBufferAttribute(position, g.index.getX(i));
          for (let i = start; i < start + count; i += 3) {
            const a = point(i), b = point(i + 1), c = point(i + 2);
            if (!ray.intersectTriangle(a, b, c, false, hit) || hit.distanceTo(centre) > (batch === far ? .03 : .001)) continue; // blok LOD: krok 1/32 m
            both++;
            if (ray.intersectTriangle(a, b, c, true, hit)) front++;
          }
        }
        return { front, both };
      });
    }));
  }, key);
  console.log('Sondy čp. 193, LOD0/1:', JSON.stringify(results));
  return results;
}

await checkIprBuildingBatch({
  label: 'jeleni-styky-' + row, tile: [-5, -2], previous: [], ridges, inspect,
  views: [
    ['ulice', [-2150, null, -595], [-2148, 92, -575]],
    ['dvur', [-2144, 103, -543], [-2148, 93, -575]],
    ['zapad', [-2172, 102, -591], [-2150, 94, -575]],
    ['vychod', [-2126, 99, -556], [-2148, 93, -574]],
    ['stupen', [-2158, 93.3, -561], [-2159, 93, -566.3]],
  ],
  route: [[-2165, -589], [-2150, -591], [-2135, -594]],
  walkViewport: { width: 640, height: 360 },
});

// Teprve po potvrzení všech hřebenů a zápisu otisků: náhrada A nesmí
// vystupovat jako důkaz otvoru v návrhu C.
if (strict) for (const [lod, probes] of results.entries()) {
  for (const [i, [outside, inside]] of probes.entries()) {
    assert.ok(outside.front && inside.both && !inside.front,
      `Otvor nebo chybný líc v čp. 193, LOD${lod}, sonda ${i + 1}.`);
  }
}
