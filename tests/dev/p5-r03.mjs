// A/B proudu R03 přes společnou kontrolu IPR 3D. `--mode=` a `--no-multidraw` přebírá knihovna.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = [
  {
    tile: [-2, 5],
    views: [
      ['den', [-750, null, 2750], [-735, 18, 2750]],
      ['strechy', [-750, 105, 2750], [-750, 18, 2750]],
      ['dalky', [-1170, 180, 2330], [-750, 18, 2750]],
      ['letadlo', [-750, 320, 2750], [-750, 0, 2750]],
      ['hranice', [-735, null, 2992], [-710, 18, 3008]],
    ],
    routes: [[[-722.1, 2992.4], [-722.1, 3010]]],
    entrances: [
      { osm: 296705971, type: 'restaurant' }, { osm: 1152551960, type: 'fast_food' },
      { osm: 1152978992, type: 'shop' }, { osm: 4149919304, type: 'shop' },
      { osm: 4163814177, type: 'restaurant' },
    ],
  },
  {
    tile: [-6, 2],
    views: [
      ['den', [-2750, null, 1250], [-2735, 18, 1250]],
      ['strechy', [-2750, 105, 1250], [-2750, 18, 1250]],
      ['dalky', [-3170, 180, 830], [-2750, 18, 1250]],
      ['letadlo', [-2750, 320, 1250], [-2750, 0, 1250]],
      ['hranice', [-2510, null, 1009], [-2490, 18, 1009]],
    ],
    routes: [[[-2510, 1009.2], [-2490, 1009.2]]],
  },
  {
    tile: [-3, 5],
    views: [
      ['den', [-1250, null, 2750], [-1235, 18, 2750]],
      ['strechy', [-1250, 105, 2750], [-1250, 18, 2750]],
      ['dalky', [-1670, 180, 2330], [-1250, 18, 2750]],
      ['letadlo', [-1250, 320, 2750], [-1250, 0, 2750]],
      ['hranice', [-1490, null, 2604], [-1510, 18, 2604]],
    ],
    routes: [[[-1490, 2604.5], [-1510, 2604.5]]],
  },
  {
    tile: [-5, 4],
    views: [
      ['den', [-2250, null, 2250], [-2235, 18, 2250]],
      ['strechy', [-2250, 105, 2250], [-2250, 18, 2250]],
      ['dalky', [-2670, 180, 1830], [-2250, 18, 2250]],
      ['letadlo', [-2250, 320, 2250], [-2250, 0, 2250]],
      ['hranice', [-2490, null, 2263], [-2510, 18, 2263]],
    ],
    routes: [[[-2490, 2263], [-2510, 2263]]],
  },
];

const outArgument = process.argv.find(arg => arg.startsWith('--out='));
const outBase = outArgument?.slice('--out='.length);
const compareArgument = process.argv.find(arg => arg.startsWith('--srovnat='));
const compareBase = compareArgument?.slice('--srovnat='.length);
const requestedTile = process.argv.find(arg => arg.startsWith('--tile='))?.slice('--tile='.length);
const skippedTiles = new Set((process.argv.find(arg => arg.startsWith('--skip-tile='))?.slice('--skip-tile='.length) ?? '')
  .split(';').filter(Boolean));
const runs = (requestedTile ? cases.filter(({ tile }) => tile.join(',') === requestedTile) : cases)
  .filter(({ tile }) => !skippedTiles.has(tile.join(',')));
if (requestedTile && !runs.length) throw new Error(`Neznámá dlaždice R03: ${requestedTile}.`);
for (const { tile, views, routes, entrances } of runs) {
  if (outArgument) {
    const currentOut = process.argv.findIndex(arg => arg.startsWith('--out='));
    if (currentOut >= 0) process.argv.splice(currentOut, 1);
    process.argv.push(`--out=${outBase}/${tile[0]}_${tile[1]}`);
  }
  if (compareArgument) {
    const currentCompare = process.argv.findIndex(arg => arg.startsWith('--srovnat='));
    if (currentCompare >= 0) process.argv.splice(currentCompare, 1);
    process.argv.push(`--srovnat=${compareBase}/${tile[0]}_${tile[1]}/main.json`);
  }
  await checkIprBuildingBatch({
    label: `p5-r03-${tile[0]}_${tile[1]}`, tile, previous: [], views, routes, entrances,
  });
}
