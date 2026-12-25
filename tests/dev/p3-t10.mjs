// A/B T10 přes stejnou sdílenou kontrolu dávek jako N12.
// Jediná dlaždice: --tile=7,-1.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
const baseline = baselinePath ? JSON.parse(readFileSync(baselinePath, 'utf8')) : null;

const cases = new Map([
  ['7,-1', {
    views: [
      ['den', [3750, null, -260], [3780, 20, -260]],
      ['strechy', [3750, 85, -260], [3780, 18, -260]],
      ['dalky', [3750, 180, -260], [3780, 20, -260]],
      ['letadlo', [3750, 320, -260], [3750, 0, -260]],
      ['hranice', [3994, null, -126], [4012, 18, -100]],
    ],
    // Pěšina navazuje přes x = 4 000 u OSM way 29078606/29078490.
    routes: [[[3990, -132], [4010, -100]]],
    entrances: [{ osm: 343804477, type: 'restaurant' }],
    inspect: process.argv.includes('--no-multidraw') ? undefined : async (page, { key, active }) => {
      const measured = await page.evaluate(key => {
      const g = window.game, renderer = g.renderer, tile = g.buildings.tiles.get(key);
      // Vynucený střední LOD1 v oddělené sondě; výška kamery 320 m zůstává
      // mezi běžnými pohledy a zvlášť měří LOD0. Nedotýkáme se sdíleného helperu.
      g.camera.position.set(3750, 1050, -260);
      g.camera.lookAt(3750, 20, -260);
      g.buildings.updateLod(g.camera.position, 3500, 900, 1400, 0);
      const probe = window.iprLodBlock(key), near = tile.meshes;
      const nearVisible = near.map(mesh => mesh.visible), farVisible = probe.visible;
      const autoReset = renderer.info.autoReset, shadowUpdate = renderer.shadowMap.autoUpdate;
      const animated = [g.people.mesh, g.peds.view.umbrellas, g.roads.traffic.view.group, g.transitSys.group,
        g.vehicles.group, g.city.geese.mesh, g.city.pigeons.mesh, g.city.skyBirds.mesh].filter(Boolean);
      const animatedVisible = animated.map(mesh => mesh.visible);
      const render = () => {
        renderer.info.reset();
        renderer.render(g.scene, g.camera);
        return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
      };
      renderer.info.autoReset = false;
      renderer.shadowMap.autoUpdate = false;
      animated.forEach(mesh => { mesh.visible = false; });
      try {
        near.forEach(mesh => { mesh.visible = false; });
        probe.visible = false;
        const rest = render();
        near.forEach(mesh => { mesh.visible = true; });
        const lod0 = render();
        near.forEach(mesh => { mesh.visible = false; });
        probe.visible = true;
        const lod1 = render();
        return {
          activeNear: nearVisible.some(Boolean), activeLod1: farVisible,
          lod0Calls: lod0.calls - rest.calls, lod0Triangles: lod0.triangles - rest.triangles,
          lod1Calls: lod1.calls - rest.calls, lod1Triangles: lod1.triangles - rest.triangles,
        };
      } finally {
        near.forEach((mesh, i) => { mesh.visible = nearVisible[i]; });
        probe.visible = farVisible;
        animated.forEach((mesh, i) => { mesh.visible = animatedVisible[i]; });
        renderer.info.autoReset = autoReset;
        renderer.shadowMap.autoUpdate = shadowUpdate;
      }
      }, key);
      if (active && baseline?.observation) {
        for (const state of ['lod0', 'lod1']) {
          const triangles = measured[`${state}Triangles`] - baseline.observation[`${state}Triangles`];
          const calls = measured[`${state}Calls`] - baseline.observation[`${state}Calls`];
          assert.ok(triangles >= 0 && triangles <= 2_000,
            `${state}: přírůstek ${triangles} tris, mez +2 000`);
          assert.equal(calls, 0, `${state}: draw cally +0`);
        }
      }
      return measured;
    },
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '7,-1';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);

await checkIprBuildingBatch({ label: 'p3-t10', tile: tileArg.split(',').map(Number), previous: [], ...test });
