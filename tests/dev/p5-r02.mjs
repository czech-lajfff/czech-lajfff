// A/B R02 přes sdílenou kontrolu dávek IPR 3D; jedna dlaždice na běh.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-5,2', {
    views: [
      ['den', [-2250, null, 1250], [-2220, 20, 1250]],
      ['strechy', [-2250, 85, 1250], [-2220, 18, 1250]],
      ['dalky', [-2750, 180, 1450], [-2240, 20, 1450]],
      ['letadlo', [-2250, 320, 1450], [-2250, 0, 1450]],
      ['hranice', [-2405, null, 1490], [-2405, 18, 1510]],
    ],
    // Way 139193170 (Nad Výšinkou) pokračuje přes z = 1 500 m do dlaždice −5/3.
    routes: [[[-2406.3, 1494], [-2408.8, 1523.1]]],
  }],
  ['-3,4', {
    views: [
      ['den', [-1250, null, 2250], [-1220, 20, 2250]],
      ['strechy', [-1250, 85, 2250], [-1220, 18, 2250]],
      ['dalky', [-1750, 180, 2450], [-1240, 20, 2450]],
      ['letadlo', [-1250, 320, 2450], [-1250, 0, 2450]],
      ['hranice', [-1490, null, 2115], [-1510, 18, 2115]],
    ],
    // Cesta 141693295 prochází přes x = −1 500 m do dlaždice −4/4.
    routes: [[[-1498.1, 2113.1], [-1501.2, 2115.6]]],
    entrances: [
      { osm: 678886300, type: 'restaurant' },
      { osm: 995953387, type: 'shop' },
      { osm: 14074268442, type: 'shop' },
    ],
  }],
  ['-5,3', {
    views: [
      ['den', [-2250, null, 1750], [-2220, 20, 1750]],
      ['strechy', [-2250, 85, 1750], [-2220, 18, 1750]],
      ['dalky', [-2750, 180, 1950], [-2240, 20, 1950]],
      ['letadlo', [-2250, 320, 1950], [-2250, 0, 1950]],
      ['hranice', [-2405, null, 1510], [-2405, 18, 1490]],
    ],
    routes: [[[-2408.8, 1523.1], [-2406.3, 1494]]],
  }],
  ['-4,4', {
    views: [
      ['den', [-1750, null, 2250], [-1720, 20, 2250]],
      ['strechy', [-1750, 85, 2250], [-1720, 18, 2250]],
      ['dalky', [-2250, 180, 2450], [-1740, 20, 2450]],
      ['letadlo', [-1750, 320, 2450], [-1750, 0, 2450]],
      ['hranice', [-1510, null, 2115], [-1490, 18, 2115]],
    ],
    routes: [[[-1501.2, 2115.6], [-1498.1, 2113.1]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-5,2';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const tile = tileArg.split(',').map(Number);
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ??
  `test-results/p5-r02-${tileArg.replace(',', '_')}`;
await checkIprBuildingBatch({ label: `p5-r02-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const name = noMulti ? 'davka-fallback' : 'davka';
  const batch = JSON.parse(readFileSync(`${out}/${name}.json`, 'utf8'));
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
