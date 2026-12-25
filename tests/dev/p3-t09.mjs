// A/B T09 přes sdílenou kontrolu dávek IPR 3D.
// Režimy: --mode=main|davka|chybi|chybny-hash; --no-multidraw ověří náhradní kreslení.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const arg = key => process.argv.find(value => value.startsWith(`--${key}=`))?.slice(key.length + 3);
const out = resolve(arg('out') ?? 'test-results/p3-t09');
const noMulti = process.argv.includes('--no-multidraw');
const tile = [6, 2];
const views = [
  ['den', [3220, null, 1220], [3260, 20, 1220]],
  ['strechy', [3220, 85, 1220], [3260, 18, 1220]],
  ['dalky', [3025, 180, 1305], [3260, 18, 1305]],
  ['letadlo', [3250, 320, 1250], [3250, 0, 1250]],
  ['hranice', [3035, null, 1318], [2990, 18, 1318]],
];
const worldTile = decodeTile(readFileSync(new URL('../../public/data/world/t_6_2.bin', import.meta.url)));
const entrances = worldTile.pois.map(({ id, k: type }) => ({ osm: id, type }));
// Chodník way 931419960 překračuje západní hranu dlaždice x = 3 000 m.
const routes = [[[2995, 1319], [3005, 1318]]];

async function inspect(page, { key: tileKey, active }) {
  const states = await page.evaluate(async ({ tileKey, views }) => {
    const g = window.game, renderer = g.renderer, buildings = g.buildings;
    const tile = buildings.tiles.get(tileKey), lodBlock = window.iprLodBlock(tileKey);
    const lodMesh = lodBlock.mesh, meshes = tile.meshes;
    const wasVisible = meshes.map(mesh => mesh.visible), lodVisible = lodMesh.visible;
    const lodInstanceVisible = lodBlock.visible;
    const priorUpdate = g.rig.update, priorAuto = renderer.shadowMap.autoUpdate;
    const animated = [g.people.mesh, g.peds.view.umbrellas, g.roads.traffic.view.group, g.transitSys.group,
      g.vehicles.group, g.city.geese.mesh, g.city.pigeons.mesh, g.city.skyBirds.mesh].filter(Boolean);
    const animatedVisible = animated.map(object => object.visible);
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
        lodBlock.visible = false;
        const baseline = render();
        meshes.forEach(mesh => { mesh.visible = true; });
        const near = render();
        meshes.forEach(mesh => { mesh.visible = false; });
        lodBlock.visible = true;
        const far = render();
        result[name] = {
          lod0Triangles: near.triangles - baseline.triangles,
          lod1Triangles: far.triangles - baseline.triangles,
          lod0Calls: near.calls - baseline.calls,
          lod1Calls: far.calls - baseline.calls,
        };
      }
    } finally {
      meshes.forEach((mesh, i) => { mesh.visible = wasVisible[i]; });
      lodBlock.visible = lodInstanceVisible;
      lodMesh.visible = lodVisible;
      animated.forEach((object, i) => { object.visible = animatedVisible[i]; });
      g.rig.update = priorUpdate;
      renderer.shadowMap.autoUpdate = priorAuto;
    }
    return result;
  }, { tileKey, views });

  const result = { states };
  if (active) {
    const baseline = JSON.parse(readFileSync(resolve(out, 'main.json'), 'utf8')).observation.states;
    const delta = {};
    for (const [view, now] of Object.entries(states)) {
      const before = baseline[view];
      assert.ok(before, `Chybí výchozí stav kamery ${view}.`);
      const lod0 = now.lod0Triangles - before.lod0Triangles;
      const lod1 = now.lod1Triangles - before.lod1Triangles;
      const max = Math.max(lod0, lod1);
      assert.ok(max <= 2000, `${view}: max(ΔLOD0 ${lod0}, ΔLOD1 ${lod1}) = ${max} > 2 000 tris.`);
      if (!noMulti) {
        assert.equal(now.lod0Calls, before.lod0Calls, `${view}: změna draw callů LOD0.`);
        assert.equal(now.lod1Calls, before.lod1Calls, `${view}: změna draw callů LOD1.`);
      }
      delta[view] = { lod0, lod1, max };
    }
    result.delta = delta;
    console.log('ΔLOD0/ΔLOD1', JSON.stringify(delta));
  }
  return result;
}

await checkIprBuildingBatch({
  label: 'p3-t09', tile, previous: [], views, routes, entrances, inspect,
});
