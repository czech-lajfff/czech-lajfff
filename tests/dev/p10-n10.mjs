// A/B N10 přes sdílenou kontrolu dávek IPR 3D.
// --tile=10,6 | 11,4 | 11,5 | 10,7; --mode=main|davka|chybi|chybny-hash.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['10,6', {
    views: [
      ['den', [5250, null, 3250], [5280, 20, 3250]],
      ['strechy', [5250, 85, 3250], [5280, 18, 3250]],
      ['dalky', [4900, 180, 3350], [5260, 20, 3350]],
      ['letadlo', [5250, 320, 3250], [5250, 0, 3250]],
      ['hranice', [5250, null, 3490], [5250, 18, 3510]],
    ],
    // Hyacintová překračuje z = 3 500 m mezi dlaždicemi 10/6 a 10/7.
    routes: [[[5282, 3490], [5283, 3510]]],
    entrances: [{ osm: 10960078994, type: 'shop' }],
  }],
  ['11,4', {
    views: [
      ['den', [5750, null, 2250], [5780, 20, 2250]],
      ['strechy', [5750, 85, 2250], [5780, 18, 2250]],
      ['dalky', [5400, 180, 2350], [5760, 20, 2350]],
      ['letadlo', [5750, 320, 2250], [5750, 0, 2250]],
      ['hranice', [5875, null, 2490], [5885, 18, 2510]],
    ],
    // Průběžná překračuje z = 2 500 m mezi dlaždicemi 11/4 a 11/5.
    routes: [[[5872, 2490], [5882, 2510]]],
    entrances: [{ osm: 1960534955, type: 'restaurant' }],
  }],
  ['11,5', {
    views: [
      ['den', [5750, null, 2750], [5780, 20, 2750]],
      ['strechy', [5750, 85, 2750], [5780, 18, 2750]],
      ['dalky', [5400, 180, 2650], [5760, 20, 2650]],
      ['letadlo', [5750, 320, 2750], [5750, 0, 2750]],
      ['hranice', [5875, null, 2510], [5885, 18, 2490]],
    ],
    routes: [[[5882, 2510], [5872, 2490]]],
    entrances: [{ osm: 9610642365, type: 'shop' }],
  }],
  ['10,7', {
    views: [
      ['den', [5250, null, 3750], [5280, 20, 3750]],
      ['strechy', [5250, 85, 3750], [5280, 18, 3750]],
      ['dalky', [4900, 180, 3650], [5260, 20, 3650]],
      ['letadlo', [5250, 320, 3750], [5250, 0, 3750]],
      ['hranice', [5250, null, 3510], [5250, 18, 3490]],
    ],
    routes: [[[5283, 3510], [5282, 3490]]],
    entrances: [{ osm: 1024636292, type: 'restaurant' }],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '10,6';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p10-n10';
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p10-n10-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });

if (mode === 'davka') {
  const baseline = JSON.parse(readFileSync(`${out}/main.json`, 'utf8'));
  const name = noMulti ? 'davka-fallback' : 'davka';
  const batch = JSON.parse(readFileSync(`${out}/${name}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    lod0: batch.counts[view].lod0Tris - baseline.counts[view].lod0Tris,
    lod1: batch.counts[view].lod1Tris - baseline.counts[view].lod1Tris,
  }]));
  const geometryDelta = {
    lod0: batch.geometry.lod0 - baseline.geometry.lod0,
    lod1: batch.geometry.lod1 - baseline.geometry.lod1,
  };
  assert.ok(geometryDelta.lod0 <= 2_000, `Celá geometrie ΔLOD0 = ${geometryDelta.lod0} > 2 000`);
  assert.ok(geometryDelta.lod1 <= 2_000, `Celá geometrie ΔLOD1 = ${geometryDelta.lod1} > 2 000`);
  const maximum = Math.max(0, ...Object.values(delta).map(row => Math.max(row.lod0, row.lod1)));
  const summary = { tile: tileArg, mode: name, delta, geometryDelta, maximum,
    crossfade: batch.crossfade ? {
      lod0: batch.crossfade.lod0Tris - baseline.crossfade.lod0Tris,
      lod1: batch.crossfade.lod1Tris - baseline.crossfade.lod1Tris,
      calls: batch.crossfade.tileCalls - baseline.crossfade.tileCalls,
    } : null };
  console.log('A/B Δ celé geometrie (LOD0 / LOD1):', JSON.stringify(geometryDelta));
  console.log('A/B maximum:', maximum);
  console.log('A/B pásu prolnutí (LOD0 / LOD1 / draw cally):', JSON.stringify(summary.crossfade));
  const path = `${out}/ab.json`;
  const old = (() => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return []; } })();
  writeFileSync(path, JSON.stringify([...old.filter(row => row.tile !== tileArg || row.mode !== name), summary], null, 2) + '\n');
}
