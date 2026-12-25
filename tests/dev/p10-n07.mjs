// A/B N07: Praha 10, p10-07. Použití: --tile=8,6|10,2|9,5|10,3; --mode=main|davka|chybi|chybny-hash.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['8,6', {
    views: [
      ['den', [4250, null, 3250], [4280, 20, 3250]],
      ['strechy', [4210, 105, 3205], [4250, 22, 3250]],
      ['dalky', [3750, 190, 2750], [4250, 25, 3250]],
      ['letadlo', [4250, 320, 3250], [4250, 0, 3250]],
      ['hranice', [4485, null, 3122], [4525, 20, 3122]],
    ],
    routes: [],
    entrances: [{ osm: 7523275342, type: 'shop' }],
  }],
  ['10,2', {
    views: [
      ['den', [5250, null, 1250], [5280, 20, 1250]],
      ['strechy', [5200, 110, 1220], [5250, 22, 1250]],
      ['dalky', [4750, 190, 750], [5250, 25, 1250]],
      ['letadlo', [5250, 320, 1250], [5250, 0, 1250]],
      ['hranice', [5392, null, 1480], [5392, 20, 1520]],
    ],
    routes: [],
  }],
  ['9,5', {
    views: [
      ['den', [4750, null, 2750], [4780, 20, 2750]],
      ['strechy', [4700, 110, 2720], [4750, 22, 2750]],
      ['dalky', [4250, 190, 2250], [4750, 25, 2750]],
      ['letadlo', [4750, 320, 2750], [4750, 0, 2750]],
      ['hranice', [4970, null, 2964], [5030, 20, 2964]],
    ],
    routes: [],
  }],
  ['10,3', {
    views: [
      ['den', [5250, null, 1750], [5280, 20, 1750]],
      ['strechy', [5200, 110, 1720], [5250, 22, 1750]],
      ['dalky', [4750, 190, 1250], [5250, 25, 1750]],
      ['letadlo', [5250, 320, 1750], [5250, 0, 1750]],
      ['hranice', [5207, null, 1980], [5207, 20, 2020]],
    ],
    routes: [[[4980, 1586.6], [5018.5, 1586.6]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '8,6';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);

await checkIprBuildingBatch({
  label: `p10-n07-${tileArg.replace(',', '_')}`,
  tile: tileArg.split(',').map(Number),
  previous: [],
  ...test,
});
