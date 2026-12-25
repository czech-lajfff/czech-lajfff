// A/B T16 přes sdílenou kontrolu dávek IPR 3D; dlaždice 10/−2.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const test = {
  views: [
    ['den', [5250, null, -750], [5280, 20, -750]],
    ['strechy', [5250, 90, -750], [5280, 20, -750]],
    ['dalky', [4900, 180, -800], [5260, 20, -800]],
    ['letadlo', [5250, 320, -800], [5250, 0, -800]],
    ['hranice', [5450, null, -814], [5520, 18, -813]],
  ],
  // Pěšina OSM way 142294156 pokračuje přes hranici dlaždic x = 5 500 m.
  routes: [[[5494, -813.4], [5504, -813.5]]],
  entrances: [
    { osm: 13703144849, type: 'cafe' },
    { osm: 307002590, type: 'restaurant' },
    { osm: 308811279, type: 'restaurant' },
    { osm: 4808009022, type: 'restaurant' },
    { osm: 11247426034, type: 'pharmacy' },
    { osm: 7155868222, type: 'shop' },
    { osm: 10957473926, type: 'shop' },
    { osm: 305313392, type: 'shop' },
    { osm: 308366334, type: 'shop' },
  ],
};

const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const noMulti = process.argv.includes('--no-multidraw');
const out = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p3-t16';
await checkIprBuildingBatch({ label: 'p3-t16', tile: [10, -2], previous: [], ...test });

if (mode === 'davka' && process.argv.some(arg => arg.startsWith('--srovnat='))) {
  const { readFileSync } = await import('node:fs');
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
}
