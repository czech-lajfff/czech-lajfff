// A/B proudu N01. Spouští se pro jednu dlaždici: --tile=4,3|4,4|5,3|4,5.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '4,3';
const tile = tileArg.split(',').map(Number);
const label = tile.join('/');
const config = new Map([
  ['4/3', { bounds: [2500, 1805], route: [[2490, 1802], [2510, 1807]],
    views: [
      ['den', [2250, null, 1750], [2280, 20, 1750]],
      ['strechy', [2250, 85, 1750], [2280, 18, 1750]],
      ['dalky', [1800, 180, 1750], [2240, 20, 1750]],
      ['letadlo', [2250, 320, 1750], [2250, 0, 1750]],
      ['hranice', [2490, null, 1805], [2520, 18, 1805]],
    ],
    entrances: [2202478216, 2202478238, 3978266807, 3978266809, 4271032096, 4441826353, 4447189566]
      .map(osm => ({ osm, type: 'restaurant' })).concat([{ osm: 296825951, type: 'cafe' }, { osm: 3658066325, type: 'cafe' }]),
  }],
  ['4/4', { bounds: [2238, 2500], route: [[2238, 2490], [2238, 2510]],
    views: [
      ['den', [2250, null, 2250], [2280, 20, 2250]],
      ['strechy', [2250, 85, 2250], [2280, 18, 2250]],
      ['dalky', [1800, 180, 2250], [2240, 20, 2250]],
      ['letadlo', [2250, 320, 2250], [2250, 0, 2250]],
      ['hranice', [2238, null, 2490], [2238, 18, 2520]],
    ],
  }],
  ['5/3', { bounds: [2500, 1805], route: [[2510, 1807], [2490, 1802]],
    views: [
      ['den', [2750, null, 1750], [2780, 20, 1750]],
      ['strechy', [2750, 85, 1750], [2780, 18, 1750]],
      ['dalky', [2300, 180, 1750], [2740, 20, 1750]],
      ['letadlo', [2750, 320, 1750], [2750, 0, 1750]],
      ['hranice', [2510, null, 1805], [2480, 18, 1805]],
    ],
  }],
  ['4/5', { bounds: [2238, 2500], route: [[2238, 2510], [2238, 2490]],
    views: [
      ['den', [2250, null, 2750], [2280, 20, 2750]],
      ['strechy', [2250, 85, 2750], [2280, 18, 2750]],
      ['dalky', [1800, 180, 2750], [2240, 20, 2750]],
      ['letadlo', [2250, 320, 2750], [2250, 0, 2750]],
      ['hranice', [2238, null, 2510], [2238, 18, 2480]],
    ],
  }],
]);
const selected = config.get(label);
if (!selected) throw new Error(`Neplatná dlaždice N01 ${label}.`);

await checkIprBuildingBatch({
  label: `p10-n01-${tile[0]}_${tile[1]}`, tile, previous: [], views: selected.views,
  routes: [selected.route], ...(selected.entrances ? { entrances: selected.entrances } : {}),
});
