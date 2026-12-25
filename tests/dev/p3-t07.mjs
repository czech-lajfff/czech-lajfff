// A/B T07 přes sdílenou kontrolu dávek IPR 3D; dlaždice 5/−1.
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const test = {
  views: [
    ['den', [2780, null, -115], [2815, 18, -125]],
    ['strechy', [2780, 90, -115], [2815, 18, -125]],
    ['dalky', [2520, 180, -180], [2790, 20, -120]],
    ['letadlo', [2780, 320, -115], [2780, 0, -115]],
    ['hranice', [2987, null, -225], [3020, 18, -205]],
  ],
  // Domažlická (OSM way 31536425) pokračuje přes hranici x = 3 000 m.
  routes: [[[2992, -252], [3008, -205]]],
  entrances: [
    { osm: 12644063894, type: 'cafe' },
    { osm: 7253025107, type: 'cafe' },
    { osm: 467964159, type: 'restaurant' },
  ],
};

const tile = [5, -1];
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p3-t07';
await checkIprBuildingBatch({ label: 'p3-t07', tile, previous: [], ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const baselinePath = process.argv.find(arg => arg.startsWith('--srovnat='))?.slice(10);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const resultName = noMulti ? 'davka-fallback' : 'davka';
  const batch = JSON.parse(readFileSync(`${out}/${resultName}.json`, 'utf8'));
  const delta = Object.fromEntries(Object.keys(batch.counts).map(view => [view, {
    calls: batch.counts[view].tileCalls - baseline.counts[view].tileCalls,
    triangles: batch.counts[view].tileTris - baseline.counts[view].tileTris,
  }]));
  console.log('A/B Δ dlaždice po pohledech (draw cally / trojúhelníky):', JSON.stringify(delta));
  console.log('A/B maximum:', Math.max(0, ...Object.values(delta).map(row => row.triangles)));
}
