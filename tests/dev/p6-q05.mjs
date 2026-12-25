// A/B Q05 přes sdílenou kontrolu dávek IPR 3D; --tile=-7,-1 | -7,0 | -7,-2 | -7,1.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const waitForIpr = async (page, active) => {
  if (active) await page.waitForFunction(() => window.game.world.iprQueue.size === 0 &&
    window.game.world.pendingApply === 0 && window.game.world.lodDone && !window.game.terrain.uploading,
  undefined, { timeout: 90_000 });
};

const cases = new Map([
  ['-7,-1', {
    routes: [],
    inspect: async (page, { active }) => {
      await waitForIpr(page, active);
      if (!active) return null;
      return page.evaluate(async () => {
        const g = window.game, module = await import('/src/data/ipr3d.ts'), file = 't_-7_-1.bin';
        const response = await fetch(`${g.world.init.dataUrl}world/${file}`), bytes = await response.arrayBuffer();
        const result = await module.loadBuildingIpr(g.world.init.dataUrl, -7, -1, g.terrain.waterLevelAsl,
          g.world.init.terrainSha, async () => bytes);
        return { dataUrl: g.world.init.dataUrl, status: response.status, terrainSha: g.world.init.terrainSha,
          resultSize: result?.size ?? null, upgrades: g.world.stats.iprUpgrades, queue: g.world.iprQueue.size };
      });
    },
    views: [
      ['den', [-3250, null, -250], [-3220, 20, -250]],
      ['strechy', [-3250, 85, -250], [-3220, 18, -250]],
      ['dalky', [-3650, 180, -400], [-3260, 20, -400]],
      ['letadlo', [-3250, 320, -100], [-3250, 0, -100]],
      ['hranice', [-3250, null, -8], [-3250, 18, -35]],
    ],
  }],
  ['-7,0', {
    routes: [],
    inspect: page => waitForIpr(page, mode === 'davka'),
    views: [
      ['den', [-3250, null, 250], [-3220, 20, 250]],
      ['strechy', [-3250, 85, 250], [-3220, 18, 250]],
      ['dalky', [-3650, 180, 400], [-3260, 20, 400]],
      ['letadlo', [-3250, 320, 400], [-3250, 0, 400]],
      ['hranice', [-3250, null, 492], [-3250, 18, 465]],
    ],
  }],
  ['-7,-2', {
    views: [
      ['den', [-3250, null, -750], [-3220, 20, -750]],
      ['strechy', [-3250, 85, -750], [-3220, 18, -750]],
      ['dalky', [-3650, 180, -900], [-3260, 20, -900]],
      ['letadlo', [-3250, 320, -600], [-3250, 0, -600]],
      ['hranice', [-3250, null, -992], [-3250, 18, -965]],
    ],
    // Pěšina OSM 306666924 překračuje z = −500 mezi dlaždicemi −7/−2 a −7/−1.
    routes: [[[-3032, -506], [-3030, -498], [-3025, -496]]],
    entrances: [{ osm: 2464022508, type: 'restaurant' }],
    inspect: page => waitForIpr(page, mode === 'davka'),
  }],
  ['-7,1', {
    routes: [],
    views: [
      ['den', [-3250, null, 750], [-3220, 20, 750]],
      ['strechy', [-3250, 85, 750], [-3220, 18, 750]],
      ['dalky', [-3650, 180, 900], [-3260, 20, 900]],
      ['letadlo', [-3250, 320, 900], [-3250, 0, 900]],
      ['hranice', [-3250, null, 508], [-3250, 18, 535]],
    ],
    // Vestavěný pomocník používá 250 m, ale v této řídké dlaždici LOD0 končí na 400 m.
    // Prolnutí vynutíme přesně stejným veřejným hookem Buildings.updateLod jako sdílený test.
    inspect: async (page, { active }) => {
      if (!active && mode !== 'main') return null;
      await waitForIpr(page, active);
      const key = '-7,1';
      const crossfade = await page.evaluate(key => {
        const g = window.game, b = g.buildings, t = g.world.tiles.get(key);
        b.updateLod(g.camera.position.clone().set(t.rect.minX - b.doorEnd + 14, 32,
          (t.rect.minZ + t.rect.maxZ) / 2), 1800, b.doorEnd);
        const door = b.activeDoors.find(d => d.key === key);
        const r = g.renderer, auto = r.shadowMap.autoUpdate, meshes = b.tiles.get(key).meshes;
        const lod = window.iprLodBlock(key), visible = meshes.map(m => m.visible), far = lod.visible;
        const state = { lod0: visible.some(Boolean), fading: meshes.some(m => m.visible && m.material === b.fadingMaterial), lod1: far };
        const render = () => { r.render(g.scene, g.camera); return [r.info.render.calls, r.info.render.triangles]; };
        const animated = [g.people.mesh, g.peds.view.umbrellas, g.roads.traffic.view.group, g.transitSys.group,
          g.vehicles.group, g.city.geese.mesh, g.city.pigeons.mesh, g.city.skyBirds.mesh].filter(Boolean);
        const animationVisibility = animated.map(o => o.visible);
        r.shadowMap.autoUpdate = false;
        try {
          animated.forEach(o => { o.visible = false; });
          const [calls, tris] = render();
          meshes.forEach(m => { m.visible = false; });
          const [, farTris] = render();
          lod.visible = false;
          const [restCalls, restTris] = render();
          return { doorEnd: b.doorEnd, door, meshes: meshes.map(m => ({ visible: m.visible,
            fading: m.material === b.fadingMaterial })), state,
          counts: { calls, tris, tileCalls: calls - restCalls, tileTris: tris - restTris,
            lod0Tris: tris - farTris, lod1Tris: farTris - restTris } };
        } finally {
          meshes.forEach((m, i) => { m.visible = visible[i]; });
          animated.forEach((o, i) => { o.visible = animationVisibility[i]; });
          lod.visible = far;
          r.shadowMap.autoUpdate = auto;
        }
      }, key);
      assert.ok(crossfade.state.fading && crossfade.state.lod1,
        'V pásu prolnutí musí být současně viditelné LOD0 i LOD1.');
      return { crossfade: { forcedAtLodBand: true, ...crossfade } };
    },
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-7,-1';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p6-q05';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p6-q05-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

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
}
