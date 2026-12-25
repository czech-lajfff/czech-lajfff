// A/B M04 přes sdílenou kontrolu dávek IPR 3D; --tile=3,7 | -1,8 | 0,8 | 1,8.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['3,7', {
    views: [
      ['den', [1750, null, 3750], [1780, 20, 3750]],
      ['strechy', [1750, 85, 3750], [1780, 18, 3750]],
      ['dalky', [1250, 180, 3750], [1740, 20, 3750]],
      ['letadlo', [1750, 320, 3750], [1750, 0, 3750]],
      ['hranice', [1740, null, 3998], [1740, 18, 4015]],
    ],
    routes: [[[1732.6, 3999.6], [1748, 4009.3]]],
  }],
  ['-1,8', {
    views: [
      ['den', [-250, null, 4250], [-220, 20, 4250]],
      ['strechy', [-250, 85, 4250], [-220, 18, 4250]],
      ['dalky', [-700, 180, 4400], [-260, 20, 4400]],
      ['letadlo', [-250, 320, 4250], [-250, 0, 4250]],
      ['hranice', [-10, null, 4191], [10, 18, 4191]],
    ],
    routes: [[[-365.5, 3999.1], [-367.6, 4004.8]]],
    entrances: [
      { osm: 296718629, type: 'restaurant' }, { osm: 2197111618, type: 'restaurant' },
      { osm: 3902646920, type: 'restaurant' }, { osm: 1404829317, type: 'shop' },
    ],
  }],
  ['0,8', {
    views: [
      ['den', [250, null, 4250], [280, 20, 4250]],
      ['strechy', [250, 85, 4250], [280, 18, 4250]],
      ['dalky', [-200, 180, 4400], [240, 20, 4400]],
      ['letadlo', [250, 320, 4250], [250, 0, 4250]],
      ['hranice', [490, null, 4250], [510, 18, 4250]],
    ],
    routes: [[[497.7, 4123.7], [500.7, 4131.8]]],
    entrances: [{ osm: 3253373461, type: 'restaurant' }],
  }],
  ['1,8', {
    views: [
      ['den', [750, null, 4250], [780, 20, 4250]],
      ['strechy', [750, 85, 4250], [780, 18, 4250]],
      ['dalky', [300, 180, 4400], [740, 20, 4400]],
      ['letadlo', [750, 320, 4250], [750, 0, 4250]],
      ['hranice', [490, null, 4250], [510, 18, 4250]],
    ],
    routes: [[[497.7, 4123.7], [500.7, 4131.8]]],
    entrances: [
      { osm: 776060385, type: 'restaurant' }, { osm: 776032727, type: 'pub' },
      { osm: 10931074376, type: 'cafe' },
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '3,7';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const tile = tileArg.split(',').map(Number);
const opt = key => process.argv.find(arg => arg.startsWith(`--${key}=`))?.slice(key.length + 3);
const mode = opt('mode') ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = opt('out') ?? `test-results/p4-m04-${tileArg.replace(',', '_')}`;
await checkIprBuildingBatch({ label: `p4-m04-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });
if (mode === 'davka') {
  const baselinePath = opt('srovnat');
  if (!baselinePath) throw new Error('Dávka potřebuje --srovnat=.../main.json.');
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const result = JSON.parse(readFileSync(`${out}/${noMulti ? 'davka-fallback' : 'davka'}.json`, 'utf8'));
  const delta = { lod0: result.geometry.lod0 - baseline.geometry.lod0,
    lod1: result.geometry.lod1 - baseline.geometry.lod1 };
  assert.ok(delta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${delta.lod0} > 2 000`);
  assert.ok(delta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${delta.lod1} > 2 000`);
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(delta),
    'maximum', Math.max(delta.lod0, delta.lod1));
}
