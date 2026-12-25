// A/B T18 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=7,0 | 7,1 | 6,1 | 8,1 | 8,2.
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['7,0', {
    views: [
      ['den', [3750, null, 250], [3780, 20, 250]],
      ['strechy', [3750, 85, 250], [3780, 18, 250]],
      ['dalky', [3250, 180, 600], [3780, 20, 250]],
      ['letadlo', [3750, 320, 250], [3750, 0, 250]],
      ['hranice', [3585, null, 480], [3590, 18, 520]],
    ],
    // Pěšina way 481104236 přechází přes z = 500 mezi dlaždicemi 7/0 a 7/1.
    routes: [[[3586, 489], [3593, 514]]],
    entrances: [
      { osm: 304320923, type: 'shop' },
      { osm: 13767259666, type: 'restaurant' },
      { osm: 305867123, type: 'pub' },
      { osm: 3693130507, type: 'cinema' },
      { osm: 6209712020, type: 'shop' },
      { osm: 6673590415, type: 'shop' },
      { osm: 7288905197, type: 'shop' },
      { osm: 13058936849, type: 'shop' },
      { osm: 13767192399, type: 'shop' },
      { osm: 13767258868, type: 'shop' },
      { osm: 14074386201, type: 'shop' },
      { osm: 14245010366, type: 'shop' },
      { osm: 14245063878, type: 'shop' },
    ],
  }],
  ['7,1', {
    views: [
      ['den', [3750, null, 750], [3780, 20, 750]],
      ['strechy', [3750, 85, 750], [3780, 18, 750]],
      ['dalky', [3250, 180, 850], [3780, 20, 750]],
      ['letadlo', [3750, 320, 750], [3750, 0, 750]],
      ['hranice', [3485, null, 585], [3515, 18, 585]],
    ],
  }],
  ['6,1', {
    views: [
      ['den', [3250, null, 750], [3280, 20, 750]],
      ['strechy', [3250, 85, 750], [3280, 18, 750]],
      ['dalky', [2750, 180, 850], [3280, 20, 750]],
      ['letadlo', [3250, 320, 750], [3250, 0, 750]],
      ['hranice', [3515, null, 585], [3485, 18, 585]],
    ],
  }],
  ['8,1', {
    views: [
      ['den', [4250, null, 750], [4280, 20, 750]],
      ['strechy', [4250, 85, 750], [4280, 18, 750]],
      ['dalky', [3750, 180, 850], [4280, 20, 750]],
      ['letadlo', [4250, 320, 750], [4250, 0, 750]],
      ['hranice', [3985, null, 875], [4015, 18, 875]],
    ],
  }],
  ['8,2', {
    views: [
      ['den', [4250, null, 1250], [4280, 20, 1250]],
      ['strechy', [4250, 85, 1250], [4280, 18, 1250]],
      ['dalky', [3750, 180, 1350], [4280, 20, 1250]],
      ['letadlo', [4250, 320, 1250], [4250, 0, 1250]],
      ['hranice', [4140, null, 980], [4145, 18, 1020]],
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '7,0';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const active = mode === 'davka';
const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
const outPath = resolve(process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p3-t18');
const noMulti = process.argv.includes('--no-multidraw');
await checkIprBuildingBatch({
  label: 'p3-t18', tile: tileArg.split(',').map(Number), previous: [], ...test,
  routes: active && tileArg === '7,0' ? test.routes : [],
  entrances: tileArg === '7,0' ? test.entrances : undefined,
});

// Nezávisle na poloze kamery porovnej celé indexové rozsahy LOD0 a LOD1 dlaždice.
// countTile v pohledech níže hlídá obraz i +0 draw callů; tento součet zachytí skrytý blok LOD1.
if (active && baselinePath) {
  const name = noMulti ? `${mode}-fallback` : mode;
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const result = JSON.parse(readFileSync(join(outPath, `${name}.json`), 'utf8'));
  for (const [level, field] of [['LOD0', 'lod0'], ['LOD1', 'lod1']]) {
    const delta = result.geometry[field] - baseline.geometry[field];
    assert.ok(delta >= 0 && delta <= 2000,
      `Celá geometrie dlaždice ${tileArg}: Δ${level} ${delta}, mez +2 000.`);
    console.log(`Celá geometrie dlaždice ${tileArg}: Δ${level} ${delta}.`);
  }
}
