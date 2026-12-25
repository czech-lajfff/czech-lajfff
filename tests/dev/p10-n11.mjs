// A/B N11 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=11,6 | 10,8 | 11,7 | 11,8.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const at = (name, eye, look) => [name, eye, look];
const makeCase = (tx, tz, border, route) => {
  const cx = tx * 500 + 250, cz = tz * 500 + 250;
  const [bx, bz, towardX, towardZ] = border;
  return {
    views: [
      at('den', [cx, null, cz], [cx + 30, 20, cz]),
      at('strechy', [cx, 85, cz], [cx + 30, 18, cz]),
      at('dalky', [cx - 450, 180, cz + 100], [cx + 10, 20, cz + 100]),
      at('letadlo', [cx, 320, cz], [cx, 0, cz]),
      at('hranice', [bx, null, bz], [towardX, 18, towardZ]),
    ],
    routes: route ? [route] : [],
    ...(tx === 11 && tz === 6 ? { entrances: [
      { osm: 7985167025, type: 'restaurant' }, { osm: 4214303189, type: 'pub' },
    ] } : {}),
  };
};
const cases = new Map([
  ['11,6', makeCase(11, 6, [5609, 3490, 5609, 3520], [[5609, 3490], [5609, 3510]])],
  ['10,8', makeCase(10, 8, [5490, 4120, 5520, 4120], null)],
  ['11,7', makeCase(11, 7, [5830, 3510, 5830, 3480], null)],
  ['11,8', makeCase(11, 8, [5510, 4120, 5480, 4120], null)],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '11,6';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p10-n11';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p10-n11-${tileArg.replace(',', '_')}`, tile, previous: [], ...test,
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
  const batch = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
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
