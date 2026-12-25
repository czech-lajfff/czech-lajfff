// A/B N03 přes sdílenou kontrolu dávek IPR 3D; jedna dlaždice na běh.
// --tile=7,3 | 5,6 | 6,5 | 7,4; --mode=main|davka|chybi|chybny-hash.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['7,3', {
    views: [
      ['den', [3750, null, 1750], [3780, 20, 1750]],
      ['strechy', [3780, 100, 1770], [3750, 20, 1750]],
      ['dalky', [3320, 180, 1950], [3750, 25, 1750]],
      ['letadlo', [3750, 320, 1750], [3750, 0, 1750]],
      ['hranice', [3752, null, 2008], [3749.5, 18, 1995]],
    ],
    // Amurská překračuje z = 2 000 mezi dlaždicemi 7/4 a 7/3.
    routes: [[[3752, 2008], [3749.5, 1995]]],
    entrances: [
      { osm: 296690531, type: 'restaurant' },
      { osm: 296712018, type: 'shop' },
      { osm: 296843980, type: 'restaurant' },
    ],
  }],
  ['5,6', {
    views: [
      ['den', [2750, null, 3250], [2780, 20, 3250]],
      ['strechy', [2780, 100, 3270], [2750, 20, 3250]],
      ['dalky', [2320, 180, 3450], [2750, 25, 3250]],
      ['letadlo', [2750, 320, 3250], [2750, 0, 3250]],
      ['hranice', [2990, null, 3300], [3010, 20, 3300]],
    ],
  }],
  ['6,5', {
    views: [
      ['den', [3250, null, 2750], [3280, 20, 2750]],
      ['strechy', [3280, 100, 2770], [3250, 20, 2750]],
      ['dalky', [2820, 180, 2950], [3250, 25, 2750]],
      ['letadlo', [3250, 320, 2750], [3250, 0, 2750]],
      ['hranice', [3250, null, 2990], [3250, 20, 3010]],
    ],
  }],
  ['7,4', {
    views: [
      ['den', [3750, null, 2250], [3780, 20, 2250]],
      ['strechy', [3780, 100, 2270], [3750, 20, 2250]],
      ['dalky', [3320, 180, 2450], [3750, 25, 2250]],
      ['letadlo', [3750, 320, 2250], [3750, 0, 2250]],
      ['hranice', [3752, null, 2008], [3749.5, 18, 1995]],
    ],
  }],
]);

const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const tileArg = arg('tile') ?? '7,3';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const tile = tileArg.split(',').map(Number);
const mode = arg('mode') ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = arg('out') ?? `test-results/p10-n03/${tileArg.replace(',', '_')}`;

await checkIprBuildingBatch({
  label: `p10-n03-${tileArg.replace(',', '_')}`, tile, previous: [], ...test,
  routes: test.routes ?? [], out,
});

if (mode === 'davka' && arg('srovnat')) {
  const baseline = JSON.parse(readFileSync(arg('srovnat'), 'utf8'));
  const current = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const deltas = Object.fromEntries(Object.keys(current.counts).map(view => [view, {
    drawCalls: current.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: current.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: current.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  const maximum = Math.max(0, ...Object.values(deltas).map(row => Math.max(row.lod0, row.lod1)));
  const geometry = {
    lod0: current.geometry.lod0 - baseline.geometry.lod0,
    lod1: current.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometry.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometry.lod0} > 2 000`);
  assert.ok(geometry.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometry.lod1} > 2 000`);
  assert.ok(Object.values(deltas).every(row => row.drawCalls === 0), 'Dávka nesmí přidat draw call.');
  console.log('A/B Δ po pohledech:', JSON.stringify(deltas));
  console.log('A/B maximum:', maximum);
  console.log('A/B Δ celé geometrie LOD0/LOD1:', JSON.stringify(geometry));
}
