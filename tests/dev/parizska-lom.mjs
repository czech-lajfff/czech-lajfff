// A = main, B = zkušební kopie s jedinou vazbou navíc (docs/IPR-PARIZSKA-LOM.md).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { T } from '../lib/browser.mjs';
import { iprRidges } from '../lib/ipr-ridges.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const option = key => process.argv.find(arg => arg.startsWith('--' + key + '='))?.slice(key.length + 3);
const dir = option('out'), mode = option('mode'), forced = process.argv.includes('--no-multidraw');
assert.ok(dir && mode && (mode === 'main' || option('srovnat')), 'Chybí --out, --mode nebo --srovnat.');
const label = mode + (forced ? '-fallback' : '');
const street = ['ulice', [-144, null, -224], [-114, 20, -207]];
const views = [street, ['blok', [-127, 74, -143], [-109, 24, -196]]];
const cameras = [street,
  ['lom', [-109.35, 38, -193.92], [-109.35, 22, -194.22]],
  ['okna', [-103, 27, -187], [-108, 25, -194]],
  ['roh', [-122, 27, -185], [-114, 23, -192]],
];

// Paprsky na opačných stranách lomu. Nestačí jediná výška: původní A11
// dává také jeden zásah, ale v obou bodech z opačného domu než plný obrys.
function measure(key) {
  const g = window.game, buildings = g.buildings, batch = buildings.lod[0];
  const entry = buildings.lodTiles.find(t => t.key === key);
  const range = batch.getGeometryRangeAt(batch.getGeometryIdAt(entry.ids[0]));
  const tile = buildings.tiles.get(key);
  function cast(parts) {
    return [[-109.35,-194.22], [-108.8,-193.9]].map(([x,z]) => {
      const hits = [];
      for (const [mesh, first, count] of parts) {
        const pos = window.iprLodView(mesh.attributes.position);
        for (let i = first; i < first + count; i += 3) {
          const a = mesh.index.getX(i), b = mesh.index.getX(i+1), c = mesh.index.getX(i+2);
          const area = (j,k) => (pos.getX(j)-x)*(pos.getZ(k)-z) - (pos.getX(k)-x)*(pos.getZ(j)-z);
          const u = area(b,c), v = area(c,a), w = area(a,b);
          if (Math.max(u,v,w) <= 0 && u+v+w < 0)
            hits.push(g.terrain.waterLevelAsl + (u*pos.getY(a)+v*pos.getY(b)+w*pos.getY(c))/(u+v+w));
        }
      }
      return hits;
    });
  }
  const near = cast(tile.meshes.map(({ geometry }) => [geometry, 0,
    tile.details.find(d => d.geo === geometry)?.start ?? geometry.index.count]));
  const far = cast([[batch.geometry, range.indexStart, range.indexCount]]);
  return { near, far };
}

function capture({ key, view, level }) {
  const { buildings: b, renderer, scene, camera, terrain } = window.game;
  const [, [x,y,z], target] = view;
  const eye = camera.clone();
  eye.position.set(x, y ?? terrain.heightAt(x,z) + 1.65, z);
  eye.lookAt(...target);
  eye.near = .1;
  eye.far = 5000;
  eye.updateProjectionMatrix();
  const select = eye.position.clone();
  if (level === 'mix') select.set(-500 - b.doorEnd + 14, 30, -250);
  if (level === 'lod1') select.y = b.doorEnd + 100;
  try {
    b.updateLod(select, 1800, b.doorEnd);
    const id = b.lodTiles.find(t => t.key === key).ids[0];
    const visible = [b.tiles.get(key).meshes.some(m => m.visible), b.lod[0].getVisibleAt(id)];
    const blend = b.activeDoors.find(d => d.key === key)?.steps;
    renderer.render(scene, eye);
    return { visible, blend, matrix: [...eye.matrixWorld.elements, ...eye.projectionMatrix.elements],
      jpg: renderer.domElement.toDataURL('image/jpeg', .94).split(',')[1] };
  } finally {
    b.updateLod(camera.position, 1800, b.doorEnd);
  }
}

async function parter(key) {
  const { hash01 } = await import('/src/core/util.ts');
  const g = window.game, c = g.collision;
  const doors = [3413996990,3414032174].map(osm => {
    const { x,z,type } = g.places.doors.find(d => d.tile === key && d.seed === 1 + Math.floor(hash01(osm)*1e6));
    return { osm, x,z,type, spot: c.freeSpot(x,z,.35,2.15) };
  });
  const { x,z } = doors[1];
  let samples = 0, free = 0;
  for (let ring = 1; ring <= 44; ring++) for (let i = 0; i < 128; i++) {
    const angle = Math.PI*i/64, d = ring === 44 ? 2.199 : ring/20;
    if (c.freeSpot(x+d*Math.cos(angle), z+d*Math.sin(angle), .35, 0)) free++;
    samples++;
  }
  const shops = g.world.tiles.get(key).shops.filter(s => s.ax > -122 && s.ax < -100 && s.az > -220 && s.az < -180);
  return { doors, shops, free, samples, ray: c.rayDistance(-129,-205,-112,-205,7) };
}

async function inspect(page, { key, active }) {
  const collision = await page.evaluate(parter, key);
  console.log('Parter:', JSON.stringify(collision));
  assert.ok(collision.doors[0].spot && collision.shops.length === 4 && Math.abs(collision.ray - 8.365) < .01);
  assert.equal(collision.doors[1].spot, null);
  assert.equal(collision.free, 0, 'Znovu ověřit boční přístup.');
  const cuts = await page.evaluate(measure, key);
  console.log('Řezy:', cuts);
  for (const hits of Object.values(cuts)) assert.deepEqual(hits.map(a => a.length), [1,1]);
  if (active) {
    assert.ok(Math.abs(cuts.far[0][0] - 207.412) < .001);
    assert.ok(Math.abs(cuts.far[1][0] - 215.496) < .001);
    assert.equal(cuts.near[1][0], cuts.far[1][0]);
  }
  const matrices = {};
  if (active || mode === 'main') {
    for (const hour of [13,22]) {
      await page.evaluate(h => { window.game.time.seconds = h * 3600; }, hour);
      await page.waitForFunction(h => {
        const night = window.game.buildings.night.value;
        return h === 13 ? night < .05 : night > .7;
      }, hour, { timeout: 60_000*T });
      for (const view of cameras) for (const level of ['lod0','mix','lod1']) {
        const shot = await page.evaluate(capture, { key, view, level });
        assert.deepEqual(shot.visible, [level !== 'lod1', level !== 'lod0']);
        if (level === 'mix') assert.equal(shot.blend, 8);
        const name = [view[0], hour, level].join('-');
        assert.ok(shot.matrix.every(Number.isFinite));
        matrices[name] = shot.matrix.map(x => x || 0);
        writeFileSync(join(dir, label + '-' + name + '.jpg'), Buffer.from(shot.jpg, 'base64'));
      }
    }
  }
  // Snímky končí ve 22 h, kdy už má obchod zavřeno. Pěší trasa
  // a vstup přes E ve společné kontrole musí opět běžet ve dne.
  await page.evaluate(() => { window.game.time.seconds = 13 * 3600; });
  if (mode !== 'main') {
    const main = JSON.parse(readFileSync(option('srovnat'))).observation;
    if (active) assert.deepEqual(matrices, main.matrices);
    else assert.deepEqual(cuts, main.cuts);
  }
  return { collision, cuts, matrices };
}

await checkIprBuildingBatch({
  label: 'parizska-lom', tile: [-1,-1], views, inspect,
  previous: [{ tile: [-1,0], ridge: iprRidges['-1,0'][0] }],
  ridges: [[-117,31.9,-207.1]],
  route: [[-138.7,-216.7], [-133.5,-204.4], [-127,-189]],
  walkViewport: { width: 640, height: 360 },
  entrances: [{ osm: 3413996990, type: 'shop' }],
});
