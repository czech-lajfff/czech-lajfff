// A/B V05 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=3,-2 | 8,-4 | 9,-7.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['3,-2', {
    views: [
      ['den', [1750, null, -750], [1780, 20, -750]],
      ['strechy', [1750, 85, -750], [1780, 18, -750]],
      ['dalky', [1250, 180, -800], [1760, 20, -750]],
      ['letadlo', [1750, 320, -750], [1750, 0, -750]],
      ['hranice', [1985, null, -740], [2020, 18, -740]],
    ],
    // Footway OSM way 142608407 pokračuje přes x = 2 000 m do dlaždice 4/−2.
    routes: [[[1995, -739], [2010, -745]]],
    entrances: [
      { osm: 296838208, type: 'cafe' }, { osm: 3364070143, type: 'cafe' },
      { osm: 368244318, type: 'restaurant' }, { osm: 458501848, type: 'restaurant' },
      { osm: 458502624, type: 'restaurant' }, { osm: 1117933121, type: 'restaurant' },
      { osm: 2080322479, type: 'restaurant' }, { osm: 3545259957, type: 'restaurant' },
      { osm: 3545269889, type: 'restaurant' }, { osm: 3815608981, type: 'cafe' },
      { osm: 3936679460, type: 'restaurant' },
    ],
  }],
  ['8,-4', {
    views: [
      ['den', [4250, null, -1750], [4280, 20, -1750]],
      ['dalky', [3750, 180, -1800], [4260, 20, -1750]],
      ['letadlo', [4250, 320, -1750], [4250, 0, -1750]],
      ['hranice', [4403, null, -1996], [4394, 18, -2012]],
      ['strechy', [4250, 85, -1750], [4280, 18, -1750]],
    ],
    // Pěšina OSM way 397490603 překračuje z = −2 000 m do dlaždice 8/−5.
    routes: [[[4403.7, -1996.2], [4394.6, -2012.6]]],
    entrances: [
      { osm: 536226512, type: 'restaurant' }, { osm: 4906256922, type: 'restaurant' },
      { osm: 6180916041, type: 'cafe' }, { osm: 6438333541, type: 'restaurant' },
      { osm: 7023219086, type: 'restaurant' }, { osm: 13606721358, type: 'pub' },
    ],
    inspect: async (page, { key }) => page.evaluate(async key => {
      const THREE = await import('/node_modules/three/build/three.module.js');
      const g = window.game;
      g.scene.updateMatrixWorld(true);
      const vp = new THREE.Matrix4().multiplyMatrices(g.camera.projectionMatrix, g.camera.matrixWorldInverse);
      const frustum = new THREE.Frustum().setFromProjectionMatrix(vp);
      return g.buildings.tiles.get(key).meshes.map((mesh, i) => {
        const sphere = mesh.geometry.boundingSphere.clone().applyMatrix4(mesh.matrixWorld);
        return { i, name: mesh.name, visible: mesh.visible,
          inFrustum: frustum.intersectsSphere(sphere), center: sphere.center.toArray(), radius: sphere.radius,
          vertices: mesh.geometry.attributes.position.count, triangles: mesh.geometry.index.count / 3 };
      });
    }, key),
  }],
  ['9,-7', {
    views: [
      ['den', [4750, null, -3250], [4780, 20, -3250]],
      ['strechy', [4750, 85, -3250], [4780, 18, -3250]],
      ['dalky', [4250, 180, -3300], [4760, 20, -3250]],
      ['letadlo', [4750, 320, -3250], [4750, 0, -3250]],
      ['hranice', [4985, null, -3135], [5020, 18, -3135]],
    ],
    // Pěší trasa překročí x = 5 000 m do dlaždice 10/−7.
    routes: [[[5004.8, -3145.2], [4990.3, -3139.3]]],
    entrances: [
      { osm: 9084070232, type: 'shop' }, { osm: 9168233662, type: 'shop' },
      { osm: 9973063710, type: 'shop' }, { osm: 10025977011, type: 'shop' },
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '3,-2';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p8-v05';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p8-v05-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

const baselinePath = process.argv.find(arg => arg.startsWith('--baseline='))?.slice(11);
if (baselinePath && ['davka', 'chybi', 'chybny-hash'].includes(mode)) {
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const name = noMulti ? `${mode}-fallback` : mode;
  const batch = JSON.parse(readFileSync(`${out}/${name}.json`, 'utf8'));
  assert.deepEqual(batch.previous, baseline.previous, 'Předchozí geometrie zůstala beze změny.');
  assert.deepEqual(batch.door, baseline.door, 'Dveře i jejich kóta zůstaly stejné.');
  if (mode === 'davka') {
    assert.notDeepEqual(batch.shape.near, baseline.shape.near, 'LOD0 dávky se musí lišit od náhrady OSM.');
    assert.notEqual(batch.shape.far, baseline.shape.far, 'LOD1 dávky se musí lišit od náhrady OSM.');
  } else {
    assert.deepEqual(batch.shape, baseline.shape, 'Chybějící BIN nebo chybný hash vrátí geometrii main.');
  }
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  console.log('A/B Δ celé dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum pohledů (informativně):', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  assert.ok(Object.values(delta).every(row => row.calls === 0), 'Dávka nesmí zvýšit počet draw callů.');
  if (mode !== 'davka') process.exit(0);
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod0Body: batch.geometry.lod0Body - baseline.geometry.lod0Body,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie dlaždice (LOD0 se římsami / tělo LOD0 / LOD1):', JSON.stringify(geometryDelta));
  if (batch.crossfade && baseline.crossfade) {
    const crossfadeDelta = {
      lod0: batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      lod1: batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
      both: batch.crossfade.tileTris - baseline.crossfade.tileTris,
    };
    console.log('Pás prolnutí (informativně):', JSON.stringify(crossfadeDelta));
  }
}
