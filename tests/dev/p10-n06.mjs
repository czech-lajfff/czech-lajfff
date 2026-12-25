// A/B N06 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=9,3 | 9,4 | 10,0 | 10,1.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['9,3', {
    views: [
      ['den', [4750, null, 1750], [4780, 20, 1750]],
      ['strechy', [4750, 85, 1750], [4780, 18, 1750]],
      ['dalky', [4300, 180, 1850], [4760, 20, 1850]],
      ['letadlo', [4750, 320, 1750], [4750, 0, 1750]],
      ['hranice', [4663, null, 1988], [4672, 18, 2011]],
    ],
    // U Hráze překračuje z = 2 000 m mezi 9/3 a 9/4.
    routes: [[[4663, 1988], [4672.2, 2011]]],
    entrances: [{ osm: 296661608, type: 'restaurant' }],
  }],
  ['9,4', {
    routes: [],
    views: [
      ['den', [4750, null, 2250], [4780, 20, 2250]],
      ['strechy', [4750, 85, 2250], [4780, 18, 2250]],
      ['dalky', [4300, 180, 2350], [4760, 20, 2350]],
      ['letadlo', [4750, 320, 2250], [4750, 0, 2250]],
      ['hranice', [4663, null, 1988], [4672, 18, 2011]],
    ],
  }],
  ['10,0', {
    views: [
      ['den', [5250, null, 250], [5280, 20, 250]],
      ['strechy', [5250, 85, 250], [5280, 18, 250]],
      ['dalky', [4800, 180, 350], [5260, 20, 350]],
      ['letadlo', [5250, 320, 250], [5250, 0, 250]],
      ['hranice', [5008, null, 510], [5059, 18, 481]],
    ],
    // U Krbu překračuje z = 500 m mezi 10/0 a 10/1.
    routes: [[[5008, 509.6], [5058.8, 481.3]]],
  }],
  ['10,1', {
    routes: [],
    views: [
      ['den', [5250, null, 750], [5280, 20, 750]],
      ['strechy', [5250, 85, 750], [5280, 18, 750]],
      ['dalky', [4800, 180, 850], [5260, 20, 850]],
      ['letadlo', [5250, 320, 750], [5250, 0, 750]],
      ['hranice', [5008, null, 510], [5059, 18, 481]],
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '9,3';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p10-n06';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p10-n06-${tileArg.replace(',', '_')}`, tile, previous: [], ...test,
  inspect: async (page, { key, active }) => {
    if (active) await page.waitForFunction(key => {
      const g = window.game;
      return g.world.iprQueue.size === 0 && g.world.pendingApply === 0 && g.world.lodDone &&
        g.buildings.tiles.has(key);
    }, key, { timeout: 90_000 });
    const state = await page.evaluate(key => {
      const g = window.game, t = g.buildings.tiles.get(key), lodProbe = window.iprLodBlock(key), lod = lodProbe?.mesh;
      return {
        pendingIpr: [...g.world.iprQueue.keys()], roofLevel: g.world.roofLevel,
        settings: { quality: g.settings.quality, roofDetail: g.settings.roofDetail },
        iprUpgrades: g.world.stats.iprUpgrades,
        lod0Triangles: t?.meshes.reduce((n, m) => n + m.geometry.index.count / 3, 0),
        lod1: lodProbe?.range && { vertices: lodProbe.range.vertexCount, indices: lodProbe.range.indexCount,
          reserveVertices: lodProbe.range.reservedVertexCount, reserveIndices: lodProbe.range.reservedIndexCount,
          visible: lod?.visible },
      };
    }, key);
    if (active) console.log('IPR stav po načtení:', JSON.stringify(state));
    return state;
  },
});

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const batch = JSON.parse(readFileSync(`${out}/davka.json`, 'utf8'));
  const deltas = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  const maximum = Math.max(0, ...Object.values(deltas).map(row => Math.max(row.lod0, row.lod1)));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  console.log('A/B Δ dlaždice po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(deltas));
  console.log('A/B maximum:', maximum);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
  if (batch.crossfade && baseline.crossfade) {
    console.log('Pás prolnutí (mimo samostatnou mez):', JSON.stringify({
      lod0: batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      lod1: batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
      sum: batch.crossfade.tileTris - baseline.crossfade.tileTris,
    }));
  }
}
