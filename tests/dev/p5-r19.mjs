// A/B R19 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=-10,7 | -8,9 | -12,4 | -11,6.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-10,7', {
    center: [-4750, 3750], border: [-4500, 3650], borderLook: [-4488, 18, 3650],
    // Souběžná (OSM 9112061) překračuje x = −4 500 m do dlaždice −9/7.
    routes: [[[-4505, 3649.9], [-4495, 3650.9]]],
    entrances: [
      { osm: 5717855014, type: 'restaurant' },
      { osm: 11385960469, type: 'restaurant' },
    ],
  }],
  ['-8,9', {
    center: [-3750, 4750], border: [-3500, 4776], borderLook: [-3488, 18, 4776],
    // Cesta (OSM 33713642) překračuje x = −3 500 m do dlaždice −7/9.
    routes: [[[-3505, 4776], [-3495, 4777]]],
  }],
  ['-12,4', {
    center: [-5750, 2250], border: [-5500, 2184], borderLook: [-5488, 18, 2184],
    // Pěšina (OSM 148597289) překračuje x = −5 500 m do dlaždice −11/4.
    routes: [[[-5505, 2184.8], [-5495, 2184.4]]],
  }],
  ['-11,6', {
    center: [-5250, 3250], border: [-5222, 3500], borderLook: [-5222, 18, 3512],
    // Pěšina (OSM 788161374) překračuje z = 3 500 m do dlaždice −11/7.
    routes: [[[-5222.5, 3505], [-5220, 3495]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-10,7';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const [x, z] = tileArg.split(',').map(Number);
const [cx, cz] = test.center;
const [bx, bz] = test.border;
const borderLook = test.borderLook;
const views = [
  ['den', [cx, null, cz], [cx + 30, 20, cz]],
  ['strechy', [cx, 85, cz], [cx + 30, 18, cz]],
  ['dalky', [cx - 450, 180, cz + 200], [cx, 20, cz]],
  ['letadlo', [cx, 320, cz], [cx, 0, cz]],
  ['hranice', [bx, null, bz], borderLook],
];
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p5-r19';
const entrances = test.entrances;
// Sdílený crossfade helper pevně předpokládá nízký terén. U těchto západních dlaždic
// je 250 m nad terénem mimo 400m LOD0 kouli. Přeskočíme jen jeho pomocné snímání a zde
// změříme tentýž pás s výškou kamery přizpůsobenou kótě skutečného terénu.
if (!process.argv.includes('--bez-prolnuti')) process.argv.push('--bez-prolnuti');
const inspect = async (page, { key, active }) => {
  if (!['main', 'davka'].includes(mode)) return undefined;
  if (active) await page.waitForFunction(() => window.game.world.iprQueue.size === 0 &&
    window.game.world.stats.iprUpgrades > 0, { timeout: 90_000 });
  const counts = await page.evaluate(key => {
    const [tx, tz] = key.split(',').map(Number), g = window.game, b = g.buildings;
    const tile = g.world.tiles.get(key), end = b.doorEnd;
    // Stejný bod uprostřed pásu jako sdílený helper: bez závislosti na nadmořské výšce dlaždice.
    const cam = g.camera.position.clone().set(tile.rect.minX - end + 14, 32, (tile.rect.minZ + tile.rect.maxZ) / 2);
    b.updateLod(cam, 1800, end);
    b.updateDoors(cam);
    g.camera.position.copy(cam);
    g.camera.lookAt(tx * 500 + 250, 20, tz * 500 + 250);
    const r = g.renderer, auto = r.shadowMap.autoUpdate, meshes = b.tiles.get(key).meshes;
    const lod = window.iprLodBlock(key), visible = meshes.map(m => m.visible), far = lod.visible;
    const state = { lod0: visible.some(Boolean), fading: meshes.some(m => m.visible && m.material === b.fadingMaterial), lod1: far };
    const animated = [g.people.mesh, g.peds.view.umbrellas, g.roads.traffic.view.group, g.transitSys.group,
      g.vehicles.group, g.city.geese.mesh, g.city.pigeons.mesh, g.city.skyBirds.mesh].filter(Boolean);
    const animationVisibility = animated.map(o => o.visible);
    const render = () => { r.render(g.scene, g.camera); return [r.info.render.calls, r.info.render.triangles]; };
    r.shadowMap.autoUpdate = false;
    try {
      animated.forEach(o => { o.visible = false; });
      const [calls, tris] = render();
      meshes.forEach(m => { m.visible = false; });
      const [, farTris] = render();
      lod.visible = false;
      const [restCalls, restTris] = render();
      const entry = b.lodTiles.find(t => t.key === key), part = window.iprLodBlock(key);
      return { calls, tris, tileCalls: calls - restCalls, tileTris: tris - restTris,
        lod0Tris: tris - farTris, lod1Tris: farTris - restTris, state,
        diagnostics: { iprUpgrades: g.world.stats.iprUpgrades, pendingIpr: g.world.iprQueue.size,
          tileLoaded: !!g.world.tiles.get(key), meshIndexCounts: meshes.map(m => m.geometry.index.count),
          lodEntryIds: entry?.ids, lodIndexCount: part.range.indexCount,
          roofDetail: g.settings.values?.roofDetail ?? g.settings.roofDetail } };
    } finally {
      meshes.forEach((m, i) => { m.visible = visible[i]; });
      animated.forEach((o, i) => { o.visible = animationVisibility[i]; });
      lod.visible = far;
      r.shadowMap.autoUpdate = auto;
    }
  }, key);
  console.log(`Prolnutí ${key} (hlavní kamera, aktivní dávka ${active}):`, JSON.stringify(counts));
  assert.ok(counts.state.fading, `Dlaždice ${key}: chybí LOD0 v pásu prolnutí.`);
  if (active) assert.ok(counts.state.lod1, `Dlaždice ${key}: chybí LOD1 dávky v pásu prolnutí.`);
  return { ...counts, active };
};
await checkIprBuildingBatch({
  label: `p5-r19-${x}_${z}`, tile: [x, z], previous: [], views,
  routes: test.routes, entrances, inspect,
});

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  console.log('A/B Δ dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(delta));
  console.log('A/B maximum:', Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1))));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
  const fadeDelta = {
    lod0: batch.observation.lod0Tris - baseline.observation.lod0Tris,
    lod1: batch.observation.lod1Tris - baseline.observation.lod1Tris,
    calls: batch.observation.tileCalls - baseline.observation.tileCalls,
  };
  assert.equal(fadeDelta.calls, 0, 'V pásu prolnutí nesmí přibýt draw call.');
  console.log('Pás prolnutí (mimo limit varianty B):', JSON.stringify(fadeDelta));
}
