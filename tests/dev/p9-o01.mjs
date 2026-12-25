// A/B O01 přes sdílenou kontrolu dávek IPR 3D; `--mode=` a `--no-multidraw` přebírá knihovna.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '9,-4';
const tile = tileArg.split(',').map(Number);
const specs = new Map([
  ['9,-4', {
    views: [
      ['den', [4750, null, -1750], [4780, 20, -1750]],
      ['strechy', [4750, 85, -1750], [4780, 18, -1750]],
      ['dalky', [4250, 180, -1750], [4750, 20, -1750]],
      ['letadlo', [4750, 320, -1750], [4750, 0, -1750]],
      ['hranice', [4994, null, -1750], [5012, 18, -1750]],
    ],
    // Kurta Konráda překračuje z = −2 000 mezi 9/−5 a 9/−4.
    routes: [[[4740, -2010], [4750, -1990]]],
    entrances: [{ osm: 1054454238, type: 'restaurant' }],
  }],
  ['9,-5', {
    views: [
      ['den', [4750, null, -2250], [4780, 20, -2250]],
      ['strechy', [4750, 85, -2250], [4780, 18, -2250]],
      ['dalky', [4250, 180, -2250], [4750, 20, -2250]],
      ['letadlo', [4750, 320, -2250], [4750, 0, -2250]],
      ['hranice', [4750, null, -2006], [4750, 18, -1988]],
    ], routes: [], entrances: undefined,
  }],
  ['10,-3', {
    views: [
      ['den', [5250, null, -1250], [5280, 20, -1250]],
      ['strechy', [5250, 85, -1250], [5280, 18, -1250]],
      ['dalky', [4750, 180, -1250], [5250, 20, -1250]],
      ['letadlo', [5250, 320, -1250], [5250, 0, -1250]],
      ['hranice', [5250, null, -1506], [5250, 18, -1488]],
    ], routes: [], entrances: undefined,
  }],
  ['10,-4', {
    views: [
      ['den', [5250, null, -1750], [5280, 20, -1750]],
      ['strechy', [5250, 85, -1750], [5280, 18, -1750]],
      ['dalky', [4750, 180, -1750], [5250, 20, -1750]],
      ['letadlo', [5250, 320, -1750], [5250, 0, -1750]],
      ['hranice', [5006, null, -1750], [4988, 18, -1750]],
    ], routes: [], entrances: undefined,
  }],
]);
const test = specs.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
await checkIprBuildingBatch({ label: `p9-o01-${tile[0]}_${tile[1]}`, tile, previous: [], ...test });
