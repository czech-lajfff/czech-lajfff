// A/B Q03 přes sdílenou kontrolu dávek IPR 3D.
// Volitelně jeden běh: --tile=-5,-4 (opakovaně i pro ostatní přidělené dlaždice).
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

if (!process.argv.some(arg => arg.startsWith('--mode='))) process.argv.push('--mode=main');

const cases = new Map([
  ['-5,-4', {
    views: [
      ['den', [-2250, null, -1750], [-2220, 20, -1750]],
      ['strechy', [-2250, 85, -1750], [-2220, 18, -1750]],
      ['dalky', [-2750, 180, -1750], [-2260, 20, -1750]],
      ['letadlo', [-2250, 320, -1750], [-2250, 0, -1750]],
      ['hranice', [-2306, null, -1498], [-2308, 18, -1520]],
    ],
    // Studentská překračuje z = −1 500 mezi −5/−3 a −5/−4.
    routes: [[[-2305.8, -1494], [-2306.5, -1506]]],
    entrances: [
      { osm: 10819220023, type: 'cafe' },
      { osm: 2905214115, type: 'restaurant' },
      { osm: 4173356372, type: 'cafe' },
    ],
  }],
  ['-6,-2', {
    views: [
      ['den', [-2750, null, -750], [-2720, 20, -750]],
      ['strechy', [-2750, 85, -750], [-2720, 18, -750]],
      ['dalky', [-3250, 180, -750], [-2760, 20, -750]],
      ['letadlo', [-2750, 320, -750], [-2750, 0, -750]],
      ['hranice', [-2501, null, -720], [-2525, 18, -730]],
    ],
    // Cukrovarnická překračuje x = −2 500 do dlaždice −5/−2.
    routes: [[[-2505, -719], [-2495, -718]]],
    entrances: [
      { osm: 2012033689, type: 'cafe' },
      { osm: 2090887394, type: 'restaurant' },
      { osm: 5318818158, type: 'pub' },
      { osm: 12776348274, type: 'cafe' },
    ],
  }],
  ['-6,1', {
    views: [
      ['den', [-2750, null, 750], [-2720, 20, 750]],
      ['strechy', [-2750, 85, 750], [-2720, 18, 750]],
      ['dalky', [-3250, 180, 750], [-2760, 20, 750]],
      ['letadlo', [-2750, 320, 750], [-2750, 0, 750]],
      ['hranice', [-3002, null, 900], [-2978, 18, 898]],
    ],
    // Atletická překračuje x = −3 000 do sousední dlaždice −7/1.
    routes: [[[-3005, 900], [-2995, 899]]],
  }],
  ['-3,-6', {
    views: [
      ['den', [-1250, null, -2750], [-1220, 20, -2750]],
      ['strechy', [-1250, 85, -2750], [-1220, 18, -2750]],
      ['dalky', [-1750, 180, -2750], [-1260, 20, -2750]],
      ['letadlo', [-1250, 320, -2750], [-1250, 0, -2750]],
      ['hranice', [-1400, null, -2501], [-1390, 18, -2490]],
    ],
    // Papírenská překračuje z = −2 500 do sousední dlaždice −3/−5.
    routes: [[[-1406, -2505], [-1399, -2495]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7);
const selected = tileArg ? [[tileArg, cases.get(tileArg)]] : [...cases];
if (selected.some(([, test]) => !test)) throw new Error(`Neznámá kontrolní dlaždice: ${tileArg}.`);
for (const [key, test] of selected) {
  const tile = key.split(',').map(Number);
  await checkIprBuildingBatch({ label: `p6-q03-${key.replace(',', '_')}`, tile, previous: [], ...test });
}
