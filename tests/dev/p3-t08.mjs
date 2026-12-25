// A/B T08 přes sdílenou kontrolu dávek IPR 3D.
// Jediná dlaždice: --tile=6,-1; režimy --mode=main|davka|chybi|chybny-hash.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const option = (key, fallback) => process.argv.find(arg => arg.startsWith(`--${key}=`))?.slice(key.length + 3) ?? fallback;

const cases = new Map([
  ['6,-1', {
    views: [
      ['den', [3300, null, -220], [3330, 20, -220]],
      ['strechy', [3300, 90, -220], [3300, 20, -220]],
      ['dalky', [3250, 180, -250], [3300, 20, -230]],
      ['letadlo', [3250, 320, -250], [3250, 0, -250]],
      ['hranice', [2995, null, -398], [3020, 18, -398]],
    ],
    // Pěší cesta way 34870929 překračuje x = 3 000 m na hranici 5/−1–6/−1.
    routes: [[[2997.4, -398.8], [3008.8, -398.5]]],
    entrances: [
      { osm: 306272610, type: 'shop' },
      { osm: 308816596, type: 'cafe' },
      { osm: 304322173, type: 'restaurant' },
      { osm: 1487327463, type: 'hotel' },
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
      g.camera.position.set(3260, 130, -240);
      g.camera.lookAt(3300, 20, -220);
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

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '6,-1';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);

await checkIprBuildingBatch({ label: 'p3-t08', tile: tileArg.split(',').map(Number), previous: [], ...test });

const mode = option('mode', 'davka');
const out = option('out', 'test-results/p3-t08');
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
