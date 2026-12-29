// A/B M11 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=4,10 | -1,11 | 0,11 | 6,9.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { runInPage } from '../lib/sim-wait.mjs';

const cases = new Map([
  ['4,10', {
    views: [
      ['den', [2250, null, 5250], [2280, 20, 5250]],
      ['strechy', [2250, 85, 5250], [2280, 18, 5250]],
      ['dalky', [1800, 180, 5400], [2260, 20, 5400]],
      ['letadlo', [2250, 320, 5400], [2250, 0, 5400]],
      ['hranice', [1997.7, null, 5045.6], [2002.3, 18, 5061]],
    ],
    // Na krčské stráni (way 543507157) přesahuje hranici x = 2 000 mezi 3/10 a 4/10.
    routes: [[[1997.7, 5045.6], [2002.3, 5061]]],
  }],
  ['-1,11', {
    views: [
      ['den', [-250, null, 5750], [-220, 20, 5750]],
      ['strechy', [-250, 85, 5750], [-220, 18, 5750]],
      ['dalky', [-700, 180, 5900], [-240, 20, 5900]],
      ['letadlo', [-250, 320, 5900], [-250, 0, 5900]],
      ['hranice', [-8, null, 5745.9], [8, 18, 5744.7]],
    ],
    // Vlnitá (way 35327217) přechází přes x = 0 mezi −1/11 a 0/11.
    routes: [[[-8, 5745.9], [8, 5744.7]]],
    entrances: [
      { osm: 3155474099, type: 'cafe' },
      { osm: 3155474100, type: 'shop' },
      { osm: 3155474101, type: 'shop' },
      { osm: 5335831354, type: 'shop' },
    ],
  }],
  ['0,11', {
    views: [
      ['den', [250, null, 5750], [280, 20, 5750]],
      ['strechy', [250, 85, 5750], [280, 18, 5750]],
      ['dalky', [-200, 180, 5900], [260, 20, 5900]],
      ['letadlo', [250, 320, 5900], [250, 0, 5900]],
      ['hranice', [8, null, 5744.7], [-8, 18, 5745.9]],
    ],
    routes: [[[8, 5744.7], [-8, 5745.9]]],
  }],
  ['6,9', {
    views: [
      ['den', [3250, null, 4750], [3280, 20, 4750]],
      ['strechy', [3250, 85, 4750], [3280, 18, 4750]],
      ['dalky', [2800, 180, 4900], [3260, 20, 4900]],
      ['letadlo', [3250, 320, 4900], [3250, 0, 4900]],
      ['hranice', [2990, null, 4741.2], [3010, 18, 4756.3]],
    ],
    // Kačerovská (way 8101985) přechází přes x = 3 000 mezi 5/9 a 6/9.
    routes: [[[2990, 4741.2], [3010, 4756.3]]],
    entrances: [{ osm: 12496707302, type: 'cafe' }],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '4,10';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p4-m11';
const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
const baseline = baselinePath ? JSON.parse(readFileSync(baselinePath, 'utf8')) : undefined;
const tile = tileArg.split(',').map(Number);
const inspect = async (page, { key, active }) => {
  if (!active) return undefined;
  // Z odpovědi BIN worker ještě musí vytvořit a do WorldStream vložit geometrii IPR.
  await runInPage(page, ({ id, key, expected }) => {
    window.__pageJob.start(id);
    (async () => {
      try {
        const deadline = Date.now() + 60_000;
        const sha = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
          value => value.toString(16).padStart(2, '0')).join('');
        for (;;) {
          const g = window.game, world = g?.world, tile = g?.buildings.tiles.get(key);
          if (world && tile && !world.iprQueue.size && !world.pendingApply && world.stats.iprUpgrades) {
            if (!expected) { window.__pageJob.ok(id, true); return; }
            const near = await Promise.all(tile.meshes.map(async mesh => {
              const array = mesh.geometry.index.array, detail = tile.details.find(row => row.geo === mesh.geometry)?.near;
              let indices = array;
              if (detail) { indices = array.slice(); indices.set(detail.source, detail.start); }
              return [await sha(mesh.geometry.attributes.position.array), await sha(indices)];
            }));
            if (JSON.stringify(near) !== JSON.stringify(expected)) { window.__pageJob.ok(id, true); return; }
          }
          if (Date.now() > deadline) throw new Error('IPR dlaždice se nedokončila');
          await new Promise((r) => setTimeout(r, 100));
        }
      } catch (error) { window.__pageJob.fail(id, error); }
    })();
  }, { key, expected: baseline?.shape?.near }, 70_000);
  return page.evaluate(key => ({ iprUpgrades: window.game.world.stats.iprUpgrades,
    iprQueue: window.game.world.iprQueue.size, tileLoaded: window.game.world.tiles.has(key) }), key);
};
await checkIprBuildingBatch({ label: `p4-m11-${tileArg.replace(',', '_')}`, tile, previous: [], inspect, ...test });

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
