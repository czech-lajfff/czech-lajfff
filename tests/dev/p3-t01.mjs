// A/B T01 přes sdílenou kontrolu dávek IPR 3D.
// Režimy: --mode=main|davka|chybi|chybny-hash; --no-multidraw jednou ověří náhradní kreslení.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const out = resolve(process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p3-t01');
const noMulti = process.argv.includes('--no-multidraw');
const views = [
  ['den', [2265, null, 255], [2300, 18, 250]],
  ['strechy', [2265, 85, 255], [2300, 18, 250]],
  ['dalky', [2100, 180, 300], [2310, 12, 275]],
  ['letadlo', [2300, 320, 250], [2300, 0, 250]],
  ['hranice', [1995, null, 285], [2020, 18, 260]],
];

const tile = decodeTile(readFileSync(new URL('../../public/data/world/t_4_0.bin', import.meta.url)));
const entrances = tile.pois.map(({ id, k }) => ({ osm: id, type: k }));
const routes = [[[1995.5, 283], [2005, 273]]];

async function inspect(page, { key: tileKey, active }) {
  const states = await page.evaluate(async ({ tileKey, views }) => {
    const g = window.game, renderer = g.renderer, b = g.buildings;
    const tile = b.tiles.get(tileKey), lod = window.iprLodBlock(tileKey);
    const meshes = tile.meshes;
    const previousMeshes = meshes.map(mesh => mesh.visible);
    const previousLod = lod.visible;
    const previousUpdate = g.rig.update;
    const wasAuto = renderer.shadowMap.autoUpdate;
    const animated = [g.people.mesh, g.peds.view.umbrellas, g.roads.traffic.view.group, g.transitSys.group,
      g.vehicles.group, g.city.geese.mesh, g.city.pigeons.mesh, g.city.skyBirds.mesh].filter(Boolean);
    const previousAnimated = animated.map(object => object.visible);
    const render = () => {
      renderer.info.reset();
      renderer.render(g.scene, g.camera);
      return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    };
    renderer.shadowMap.autoUpdate = false;
    animated.forEach(object => { object.visible = false; });
    const result = {};
    try {
      for (const [name, eye, look] of views) {
        const [x, y, z] = eye;
        g.player.spawn(x, z, 0);
        g.rig.target.copy(g.player.pos);
        g.rig.snap();
        const eyeY = y ?? g.terrain.heightAt(x, z) + 1.65;
        g.rig.update = () => { g.camera.position.set(x, eyeY, z); g.camera.lookAt(...look); };
        g.rig.update();
        g.camera.updateMatrixWorld(true);

        meshes.forEach(mesh => { mesh.visible = false; });
        lod.visible = false;
        const base = render();
        meshes.forEach(mesh => { mesh.visible = true; });
        const near = render();
        meshes.forEach(mesh => { mesh.visible = false; });
        lod.visible = true;
        const far = render();
        result[name] = {
          lod0Triangles: near.triangles - base.triangles,
          lod1Triangles: far.triangles - base.triangles,
          lod0Calls: near.calls - base.calls,
          lod1Calls: far.calls - base.calls,
        };
      }
    } finally {
      meshes.forEach((mesh, i) => { mesh.visible = previousMeshes[i]; });
      lod.visible = previousLod;
      animated.forEach((object, i) => { object.visible = previousAnimated[i]; });
      g.rig.update = previousUpdate;
      renderer.shadowMap.autoUpdate = wasAuto;
    }
    return result;
  }, { tileKey, views });

  const result = { states };
  if (active && !noMulti) {
    const baseline = JSON.parse(readFileSync(resolve(out, 'main.json'), 'utf8')).observation.states;
    const delta = {};
    for (const [view, now] of Object.entries(states)) {
      const before = baseline[view];
      assert.ok(before, `Chybí výchozí stav kamery ${view}.`);
      const lod0 = now.lod0Triangles - before.lod0Triangles;
      const lod1 = now.lod1Triangles - before.lod1Triangles;
      const max = Math.max(lod0, lod1);
      assert.ok(max <= 2000, `${view}: max(ΔLOD0 ${lod0}, ΔLOD1 ${lod1}) = ${max} > 2 000 tris.`);
      assert.equal(now.lod0Calls, before.lod0Calls, `${view}: změna draw callů LOD0.`);
      assert.equal(now.lod1Calls, before.lod1Calls, `${view}: změna draw callů LOD1.`);
      delta[view] = { lod0, lod1, max };
    }
    result.delta = delta;
    console.log('ΔLOD0/ΔLOD1', JSON.stringify(delta));
  }
  return result;
}

await checkIprBuildingBatch({
  label: 'p3-t01', tile: [4, 0], previous: [], views, routes, entrances, inspect,
});
