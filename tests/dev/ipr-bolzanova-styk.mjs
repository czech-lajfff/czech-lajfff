// Proti čistému základu, samotné 1678 (--solo) a dvojici. Postup: docs/IPR-BOLZANOVA-STYK.md.
import assert from 'node:assert/strict';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const solo = process.argv.includes('--solo');
assert.ok(process.argv.includes('--mode=main') || process.argv.some(a => a.startsWith('--srovnat=') && a.split('=')[1]),
  'Pro srovnání zadejte --srovnat=…/main.json ze stejného prohlížeče.');
const ridges = [[1048.2, 37.5, 169.2]];
if (!solo) ridges.push([1005, 37.9, 146.2]);

await checkIprBuildingBatch({
  label: solo ? 'bolzanova-styk-solo' : 'bolzanova-styk',
  tile: [2, 0],
  previous: [],
  views: [
    ['ulice', [1022, null, 189], [1034, 31, 168]],
    ['zapad', [997, 42, 158], [1035, 31, 154]],
    ['vychod', [1072, 41, 178], [1034, 31, 160]],
    ['dvur', [1046, 67, 116], [1038, 30, 155]],
    ['konec', [997, 39, 132], [1009.2, 35, 138.2]],
  ],
  ridges,
  routes: [[[991, 154.7], [1000, 159.5], [1024, 172.3], [1046, 184.1]]],
  entrances: [{ osm: 296517625, type: 'pub' }],
});
