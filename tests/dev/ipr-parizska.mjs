// A = vydaná data; B = oddělený převod, ne registr v pracovním stromu.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { T } from '../lib/browser.mjs';
import { waitForBudgetTiles } from '../lib/budgetTiles.mjs';
import { iprRidges } from '../lib/ipr-ridges.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const opt = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const dir = opt('out'), mode = opt('mode'), forced = process.argv.includes('--no-multidraw');
assert.ok(dir && mode && (mode === 'main' || opt('srovnat')), 'Zadej --out, --mode a mimo A také --srovnat.');
const label = mode + (forced ? '-fallback' : '');
const views = [
  ['parizska', [-144, null, -224], [-114, 20, -207]],
  ['kostecna', [-62, null, -170], [-77, 18, -193]],
  ['strechy', [-127, 74, -143], [-91, 24, -202]],
];
const details = [
  ...views.slice(0, 2),
  ['bok119', [-103, 27, -187], [-108, 25, -194]],
  ['lom119', [-109.35, 38, -193.92], [-109.35, 22, -194.22]],
  ['hreben', [-74.8, 29, -195.8], [-75.45, 26, -196.4]],
];

// Řezy ve skutečném bufferu. U LOD0 vynech jen proměnnou příponu říms a detailů.
async function snapshot(key) {
  const g = window.game, b = g.buildings, tile = b.tiles.get(key);
  const batch = b.lod[0], id = b.lodTiles.find(t => t.key === key).ids[0];
  const range = batch.getGeometryRangeAt(batch.getGeometryIdAt(id));
  const sha = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    v => v.toString(16).padStart(2, '0')).join('');
  const cuts = [[-109.35, -194.22], [-108.8, -193.9], [-75.624338, -196.304673],
    [-75.453192, -196.408157], [-75.282045, -196.511641]];
  async function inspect(parts) {
    const hits = cuts.map(() => []), hashes = [];
    for (const [geometry, start, count, first, length] of parts) {
      const p = geometry.attributes.position.array.slice(start*3, (start+count)*3);
      const idx = Uint32Array.from(geometry.index.array.subarray(first, first+length), i => i-start);
      if (idx.some(i => i >= count)) throw Error('Index mimo rozsah geometrie.');
      for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i]*3, b = idx[i+1]*3, c = idx[i+2]*3;
        for (let j = 0; j < cuts.length; j++) {
          const [x,z] = cuts[j];
          const det = (u,v) => (p[u]-x)*(p[v+2]-z) - (p[v]-x)*(p[u+2]-z);
          const u = det(b,c), v = det(c,a), w = det(a,b), d = u+v+w;
          if (d < 0 && Math.min(u/d, v/d, w/d) >= 0)
            hits[j].push((u*p[a+1] + v*p[b+1] + w*p[c+1])/d + g.terrain.waterLevelAsl);
        }
      }
      hashes.push([await sha(p), await sha(idx)]);
    }
    return { hits, hashes };
  }
  const near = tile.meshes.map(({geometry: m}) => [m, 0, m.attributes.position.count, 0,
    tile.details.find(d => d.geo === m)?.start ?? m.index.count]);
  const far = [[batch.geometry, range.vertexStart, range.vertexCount, range.indexStart, range.indexCount]];
  return { near: await inspect(near), far: await inspect(far) };
}

// Kamera a projekce jsou pevné. Posouvá se jen výběr detailu budov, ne pozorovatel.
function frame({ key, eye: [x,y,z], look, level }) {
  const g = window.game, b = g.buildings, c = g.camera.clone(), r = g.renderer;
  c.position.set(x, y ?? g.terrain.heightAt(x,z) + 1.65, z);
  c.lookAt(...look);
  c.near = .1;
  c.far = 5000;
  c.updateProjectionMatrix();
  const focus = c.position.clone();
  if (level === 'lod1') focus.y = b.doorEnd + 100;
  if (level === 'mix') focus.set(-500 - b.doorEnd + 14, 30, -250);
  try {
    b.updateLod(focus, 1800, b.doorEnd);
    const near = b.tiles.get(key).meshes.some(m => m.visible);
    const far = b.lod[0].getVisibleAt(b.lodTiles.find(t => t.key === key).ids[0]);
    const blend = b.activeDoors.find(d => d.key === key)?.steps;
    if (near !== (level !== 'lod1') || far !== (level !== 'lod0') || (level === 'mix' && blend !== 8))
      throw Error('Neplatné přepnutí ' + level);
    r.render(g.scene, c);
    return { camera: [...c.matrixWorld.elements, ...c.projectionMatrix.elements],
      image: r.domElement.toDataURL('image/jpeg', .94).split(',')[1] };
  } finally {
    b.updateLod(g.camera.position, 1800, b.doorEnd);
  }
}

async function inspect(page, { key, active }) {
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 60_000 * T });
  const main = opt('srovnat') && JSON.parse(readFileSync(opt('srovnat'))).observation;
  const collision = await page.evaluate(async key => {
    const g = window.game, { hash01 } = await import('/src/core/util.ts');
    window.firstWorker = g.world.worker;
    const entrances = [3413996990, 3414032174, 12741184373, 12741183681, 5615751231, 12741191184];
    const doors = entrances.map(osm => {
      const d = g.places.doors.find(d => d.tile === key && d.seed === 1 + Math.floor(hash01(osm) * 1e6));
      if (!d) return { osm };
      const { x, z, type } = d;
      return { osm, x, z, type, y: g.collision.groundAt(x,z).y, spot: g.collision.freeSpot(x,z,.35,2.15) };
    });
    const shops = g.world.tiles.get(key).shops.filter(s => s.ax > -122 && s.ax < -55 && s.az > -220 && s.az < -180);
    const walls = [[-129,-205,-112,-205], [-82,-177,-82,-195], [-66,-188,-66,-202]]
      .map(ray => g.collision.rayDistance(...ray, 7));
    return { doors, shops, walls };
  }, key);
  assert.ok(collision.walls.every((v,i) => v > 0 && v < [17,18,14][i]));
  assert.equal(collision.shops.length, 6);
  assert.equal(collision.doors.filter(d => d.spot).length, 5);
  assert.equal(collision.doors[1].spot, null, 'Přezkoumat přístup u 3414032174.');
  console.log('Parter:', JSON.stringify(collision));
  const geometry = await page.evaluate(snapshot, key);
  console.log('Řezy:', geometry.near.hits, geometry.far.hits);
  const cameras = {};
  if (active || mode === 'main') {
    for (const hour of [13,22]) {
      await page.evaluate(h => { window.game.time.seconds = h * 3600; }, hour);
      await until(h => h === 22 ? window.game.buildings.night.value > .7 : window.game.buildings.night.value < .05, hour);
      for (const [view, eye, look] of details) for (const level of ['lod0', 'mix', 'lod1']) {
        const name = [view, hour, level].join('-');
        const { image, camera } = await page.evaluate(frame, { key, eye, look, level });
        assert.ok(camera.every(Number.isFinite));
        cameras[name] = camera.map(v => v === 0 ? 0 : v); // JSON neuchovává znaménko nuly
        writeFileSync(dir + '/' + label + '-' + name + '.jpg', Buffer.from(image, 'base64'));
      }
    }
    if (main) assert.deepEqual(cameras, main.cameras);
  } else assert.deepEqual(geometry, main.geometry);
  if (active) for (const layer of [geometry.near, geometry.far]) {
    const heights = layer.hits.slice(2).map(h => Math.max(...h));
    assert.ok(heights.every(Number.isFinite) && Math.min(heights[0], heights[2]) - heights[1] > 3.95,
      'Změnil se propad 121/122, znovu posoudit.');
  }

  async function spawn(x,z) {
    await page.evaluate(([x,z]) => {
      const g = window.game;
      delete g.rig.update;
      g.time.seconds = 13 * 3600;
      g.player.spawn(x,z,0);
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
    }, [x,z]);
  }
  assert.deepEqual(geometry.far.hits.slice(0, 2).map(h => h.length), active ? [0,2] : [1,1],
    'Změna mezery nebo překryvu u 119.');
  if (!forced && (mode === 'main' || active)) {
    for (const i of [0,2,4]) {
      const door = collision.doors[i];
      await spawn(door.spot.x, door.spot.z);
      await until(() => document.querySelector('#hud-prompt.show')?.textContent.includes('Vstoupit'));
      await page.keyboard.press('KeyE');
      await until(() => window.game.interiors.current && !window.game.fading);
      const entered = await page.evaluate(() => {
        const { current, exitPos } = window.game.interiors;
        return [current.type, exitPos.x, exitPos.z];
      });
      assert.deepEqual(entered, [door.type, door.x, door.z]);
      await page.evaluate(() => window.game.interiors.exit());
      await until(({ x,z }) => {
        const g = window.game, p = g.player.pos;
        return g.outdoors && g.canTravel && Math.hypot(p.x-x, p.z-z) < 4;
      }, door);
      console.log('✓ E a návrat', door.osm);
    }
  }
  await spawn(2600,700);
  await until(k => !window.game.world.tiles.has(k) && !window.game.buildings.tiles.has(k), key);
  await spawn(-127,-189);
  await waitForBudgetTiles(page);
  assert.ok(await page.evaluate(() => window.firstWorker === window.game.world.worker));
  assert.deepEqual(await page.evaluate(snapshot, key), geometry);
  console.log('✓ Odnačtení a návrat, stejný worker i obě geometrie.');
  return { geometry, collision, cameras };
}

await checkIprBuildingBatch({
  label: 'ipr-parizska', tile: [-1,-1], views, inspect,
  previous: [{ tile: [-1,0], ridge: iprRidges['-1,0'][0] }],
  ridges: [[-117,31.9,-207.1], [-90.1,26.6,-187.6], [-60.9,26.6,-205.14]],
  routes: [
    [[-138.7,-216.7], [-133.5,-204.4], [-127,-189]],
    [[-107.1,-162.4], [-87,-174], [-70.4,-183.6], [-56,-192]],
  ],
  walkViewport: { width: 640, height: 360 },
  entrances: [{ osm: 5615751231, type: 'shop' }],
});
