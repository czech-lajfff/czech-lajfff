// A/B P1B-01 přes společnou kontrolu dávek IPR 3D.
// --tile=-5,0 | 1,2; --mode=main zaznamená původní publikovaný prefix před sestavou.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, renameSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const option = key => process.argv.find(arg => arg.startsWith(`--${key}=`))?.slice(key.length + 3);
const tileArg = option('tile') ?? '-5,0';
const cases = new Map([
  ['-5,0', {
    tile: [-5, 0], cx: -2250, cz: 250,
    candidateIds: [34686460, 34686713, 159388515, 34686724, 34686722, 34686720, 34686212, 34686712, 34686207, 159388518],
    edge: { eye: [-2356.6, null, 2], look: [-2356.6, 14, -18] },
    routes: [[[-2356.6, 9.0], [-2356.6, -9.0]]],
  }],
  ['1,2', {
    tile: [1, 2], cx: 750, cz: 1250,
    candidateIds: [585682862],
    edge: { eye: [501, null, 1146.7], look: [521, 14, 1147.5] },
    routes: [[[503, 1147], [497, 1146.5]]],
    entrances: [{ osm: 296455639, type: 'shop' }],
  }],
]);
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const requestedMode = option('mode') ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = option('out') ?? `test-results/p1b-01/${tileArg.replace(',', '_')}`;
const summaryPath = option('srovnat');
const views = [
  ['den', [test.cx, null, test.cz], [test.cx + 30, 20, test.cz]],
  ['strechy', [test.cx, 85, test.cz], [test.cx + 30, 18, test.cz]],
  ['dalky', [test.cx - 400, 180, test.cz - 350], [test.cx, 20, test.cz]],
  ['letadlo-320m', [test.cx, 320, test.cz], [test.cx, 0, test.cz]],
  ['hranice', test.edge.eye, test.edge.look],
];

// Sdílená knihovna považuje aktivní tile za režim davka; při běhu před sestavou
// jsou v ní stále jen vydané střechy. Uložíme je jako samostatnou baseline main.
const helperMode = requestedMode === 'main' ? 'davka' : requestedMode;
const forwarded = process.argv.filter(arg => !arg.startsWith('--mode=') && !arg.startsWith('--out=') && !arg.startsWith('--srovnat='));
forwarded.push(`--mode=${helperMode}`, `--out=${out}`);
process.argv.splice(0, process.argv.length, ...forwarded);
await checkIprBuildingBatch({ label: `p1b-01-${tileArg.replace(',', '_')}`, tile: test.tile,
  previous: [], views, route: test.routes[0], routes: requestedMode === 'main' ? [] : test.routes,
  entrances: test.entrances,
  inspect: async (page, { key }) => page.evaluate(({ key, ids }) => {
    const g = window.game, tile = g.buildings.tiles.get(key);
    return {
      settings: { quality: g.settings.quality, roofDetail: g.settings.roofDetail },
      iprUpgrades: g.world.stats.iprUpgrades,
      iprQueue: g.world.iprQueue?.size ?? null,
      candidates: tile.infos.filter(info => ids.includes(info.rec.id)).map(info => ({ id: info.rec.id, hasIprRoof: !!info.iprRoof })),
      nearIndices: tile.meshes.reduce((sum, mesh) => sum + mesh.geometry.index.count, 0),
      farIndices: window.iprLodBlock(key).range.indexCount,
    };
  }, { key, ids: test.candidateIds }) });

const helperName = noMulti ? `${helperMode}-fallback` : helperMode;
const helperPath = `${out}/${helperName}.json`;
if (requestedMode === 'main') {
  mkdirSync(out, { recursive: true });
  renameSync(helperPath, `${out}/main.json`);
  console.log('Baseline main: vydaný prefix před sestavou nových slotů.');
}
if (requestedMode === 'davka' && summaryPath) {
  const base = JSON.parse(readFileSync(summaryPath, 'utf8'));
  const result = JSON.parse(readFileSync(helperPath, 'utf8'));
  assert.deepEqual(result.previous, base.previous, 'Vydané střechy zůstaly geometricky shodné.');
  assert.deepEqual(result.door, base.door, 'Vstupní dveře a jejich kóta se nezměnily.');
  const delta = {
    lod0: result.geometry.lod0 - base.geometry.lod0,
    lod1: result.geometry.lod1 - base.geometry.lod1,
  };
  assert.ok(delta.lod0 <= 2_000, `Celá dlaždice ΔLOD0 ${delta.lod0} > 2 000`);
  assert.ok(delta.lod1 <= 2_000, `Celá dlaždice ΔLOD1 ${delta.lod1} > 2 000`);
  console.log('A/B Δ celé dlaždice LOD0 / LOD1:', JSON.stringify(delta));
  const viewsDelta = Object.fromEntries(Object.keys(result.counts).map(view => {
    const measured = result.counts[view], previous = base.counts[view];
    const row = { calls: measured.tileCalls - previous.tileCalls,
      lod0: measured.lod0Tris - previous.lod0Tris, lod1: measured.lod1Tris - previous.lod1Tris };
    assert.equal(row.calls, 0, `${view}: přírůstek draw callů dlaždice`);
    assert.ok(row.lod0 <= 2_000 && row.lod1 <= 2_000, `${view}: ΔLOD0/ΔLOD1 ${row.lod0}/${row.lod1} > 2 000`);
    return [view, row];
  }));
  console.log('A/B Δ po pohledech (draw cally / LOD0 / LOD1):', JSON.stringify(viewsDelta));
  if (result.crossfade && base.crossfade) {
    console.log('A/B Δ pás prolnutí LOD0 / LOD1 / součet:', JSON.stringify({
      lod0: result.crossfade.lod0Tris - base.crossfade.lod0Tris,
      lod1: result.crossfade.lod1Tris - base.crossfade.lod1Tris,
      sum: result.crossfade.tileTris - base.crossfade.tileTris,
    }));
  }
}
if (['chybi', 'chybny-hash'].includes(requestedMode) && summaryPath) {
  const baseline = JSON.parse(readFileSync(summaryPath, 'utf8'));
  const result = JSON.parse(readFileSync(helperPath, 'utf8'));
  assert.deepEqual(result.shape, baseline.shape, `${requestedMode} obnoví původní geometrii bez IPR`);
  console.log(`${requestedMode}: geometrie po výpadku se shoduje s režimem bez dlaždice IPR.`);
}
