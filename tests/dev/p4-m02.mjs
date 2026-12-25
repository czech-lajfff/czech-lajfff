// A/B M02 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=1,6 | 2,6 | 3,6 | -1,7.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['1,6', {
    views: [
      ['den', [750, null, 3250], [780, 20, 3250]],
      ['strechy', [750, 85, 3250], [780, 18, 3250]],
      ['dalky', [300, 180, 3250], [760, 20, 3250]],
      ['letadlo', [750, 320, 3250], [750, 0, 3250]],
      ['hranice', [992, null, 3493], [1010, 18, 3493]],
    ],
    // Pěší stezka 139573586 překračuje x = 1 000 m do dlaždice 2/6.
    routes: [[[997.8, 3491.5], [999.6, 3493.5], [1002.8, 3493.5]]],
    entrances: [{ osm: 296659392, type: 'restaurant' }],
  }],
  ['2,6', {
    views: [
      ['den', [1250, null, 3250], [1280, 20, 3250]],
      ['strechy', [1250, 85, 3250], [1280, 18, 3250]],
      ['dalky', [800, 180, 3250], [1260, 20, 3250]],
      ['letadlo', [1250, 320, 3250], [1250, 0, 3250]],
      ['hranice', [1492, null, 3250], [1510, 18, 3250]],
    ],
    routes: [],
  }],
  ['3,6', {
    views: [
      ['den', [1750, null, 3250], [1780, 20, 3250]],
      ['strechy', [1750, 85, 3250], [1780, 18, 3250]],
      ['dalky', [1300, 180, 3250], [1760, 20, 3250]],
      ['letadlo', [1750, 320, 3250], [1750, 0, 3250]],
      ['hranice', [1992, null, 3250], [2010, 18, 3250]],
    ],
    routes: [],
  }],
  ['-1,7', {
    views: [
      ['den', [-250, null, 3750], [-220, 20, 3750]],
      ['strechy', [-250, 85, 3750], [-220, 18, 3750]],
      ['dalky', [-700, 180, 3750], [-240, 20, 3750]],
      ['letadlo', [-250, 320, 3750], [-250, 0, 3750]],
      ['hranice', [-8, null, 3750], [10, 18, 3750]],
    ],
    routes: [],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '1,6';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const tile = tileArg.split(',').map(Number);
await checkIprBuildingBatch({ label: `p4-m02-${tileArg.replace(',', '_')}`, tile, previous: [], ...test });
