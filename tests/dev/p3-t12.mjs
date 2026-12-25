// A/B T12 přes sdílenou kontrolu dávek IPR 3D; dlaždice 8/−1.
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const test = {
  views: [
    ['den', [4250, null, -250], [4280, 20, -250]],
    ['strechy', [4250, 90, -250], [4280, 20, -250]],
    ['dalky', [4100, 180, -250], [4260, 20, -250]],
    ['letadlo', [4250, 320, -250], [4250, 0, -250]],
    ['hranice', [4493, null, -292], [4520, 18, -302]],
  ],
  // Ulice Pod Lipami (OSM way 4 643 077) pokračuje přes hranici x = 4 500 m.
  routes: [[[4492, -290], [4509, -300]]],
  entrances: [
    { osm: 10065096948, type: 'cafe' },
  ],
};

const tile = [8, -1];
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p3-t12';
await checkIprBuildingBatch({ label: 'p3-t12', tile, previous: [], ...test });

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
