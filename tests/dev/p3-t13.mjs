// A/B T13 přes sdílenou kontrolu dávek IPR 3D.
// Jediná dlaždice: --tile=8,-2; režimy --mode=main|davka|chybi|chybny-hash.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const option = (key, fallback) => process.argv.find(arg => arg.startsWith(`--${key}=`))?.slice(key.length + 3) ?? fallback;

const cases = new Map([
  ['8,-2', {
    views: [
      ['den', [4440, null, -570], [4470, 20, -570]],
      ['strechy', [4440, 100, -570], [4470, 20, -570]],
      ['dalky', [4200, 180, -800], [4450, 20, -600]],
      ['letadlo', [4300, 320, -750], [4300, 0, -750]],
      ['hranice', [3994, null, -726], [4010, 18, -716]],
    ],
    // Way 131702440 přechází přes x = 4 000 m na hranici 7/−2–8/−2.
    routes: [[[3995, -728], [4006, -719]]],
    entrances: [
      { osm: 304323580, type: 'restaurant' },
      { osm: 305846115, type: 'shop' },
      { osm: 308817034, type: 'shop' },
      { osm: 332332602, type: 'restaurant' },
      { osm: 334750974, type: 'restaurant' },
    ],
    inspect: async (page, { key }) => page.evaluate(key => {
      const g = window.game, renderer = g.renderer, buildings = g.buildings;
      const { meshes } = buildings.tiles.get(key), block = window.iprLodBlock(key);
      const saved = {
        camera: g.camera.position.clone(), quaternion: g.camera.quaternion.clone(),
        near: meshes.map(mesh => mesh.visible), far: block.visible,
        animations: [g.people.mesh, g.peds.view.umbrellas, g.roads.traffic.view.group, g.transitSys.group,
          g.vehicles.group, g.city.geese.mesh, g.city.pigeons.mesh, g.city.skyBirds.mesh].filter(Boolean),
        shadowAuto: renderer.shadowMap.autoUpdate,
      };
      const animationVisibility = saved.animations.map(mesh => mesh.visible);
      const animations = saved.animations;
      const render = () => { renderer.render(g.scene, g.camera); return renderer.info.render.triangles; };
      const layerTriangles = (near, far) => {
        meshes.forEach(mesh => { mesh.visible = near; });
        block.visible = far;
        const total = render();
        meshes.forEach(mesh => { mesh.visible = false; });
        block.visible = false;
        return total - render();
      };
      renderer.shadowMap.autoUpdate = false;
      animations.forEach(mesh => { mesh.visible = false; });
      g.camera.position.set(4410, 130, -600);
      g.camera.lookAt(4450, 20, -570);
      try {
        return { lod0Triangles: layerTriangles(true, false), lod1Triangles: layerTriangles(false, true) };
      } finally {
        meshes.forEach((mesh, i) => { mesh.visible = saved.near[i]; });
        block.visible = saved.far;
        animations.forEach((mesh, i) => { mesh.visible = animationVisibility[i]; });
        renderer.shadowMap.autoUpdate = saved.shadowAuto;
        g.camera.position.copy(saved.camera);
        g.camera.quaternion.copy(saved.quaternion);
      }
    }, key),
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '8,-2';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);

await checkIprBuildingBatch({ label: 'p3-t13', tile: tileArg.split(',').map(Number), previous: [], ...test });

const mode = option('mode', 'davka');
const out = option('out', 'test-results/p3-t13');
const resultName = process.argv.includes('--no-multidraw') ? `${mode}-fallback` : mode;
const baselinePath = option('srovnat', undefined);
if (mode === 'davka' && baselinePath) {
  const baseline = JSON.parse(readFileSync(`${out}/main.json`, 'utf8'));
  const result = JSON.parse(readFileSync(`${out}/${resultName}.json`, 'utf8'));
  const lod0 = result.observation.lod0Triangles - baseline.observation.lod0Triangles;
  const lod1 = result.observation.lod1Triangles - baseline.observation.lod1Triangles;
  const maximum = Math.max(lod0, lod1);
  assert.ok(maximum <= 2000, `max(ΔLOD0 ${lod0}, ΔLOD1 ${lod1}) = ${maximum} překračuje +2 000 tris.`);
  console.log(`ΔLOD0 ${lod0}, ΔLOD1 ${lod1}, max A/B ${maximum} tris.`);
}
