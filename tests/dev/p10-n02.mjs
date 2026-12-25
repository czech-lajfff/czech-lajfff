// A/B N02 přes sdílenou kontrolu dávek IPR 3D; `--mode=` a `--no-multidraw` přebírá knihovna.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { N02_TILES } from '../../tools/ipr-3d/p10-n02-rules.mjs';

const option = key => process.argv.find(arg => arg.startsWith(`--${key}=`))?.slice(key.length + 3);
const tileOption = option('tile');
const tiles = tileOption ? N02_TILES.filter(tile => tile.join('/') === tileOption) : N02_TILES;
if (tileOption && !tiles.length) throw new Error(`Dlaždice ${tileOption} nepatří oddílu p10-02.`);
const baseOut = option('out') ?? 'test-results/p10-n02';
const mode = option('mode') ?? 'davka';
const baseRun = mode === 'main' ? undefined : option('srovnat') ?? baseOut;
const replaceOption = (key, value) => {
  for (let i = process.argv.length - 1; i >= 2; i--) if (process.argv[i].startsWith(`--${key}=`)) process.argv.splice(i, 1);
  if (value !== undefined) process.argv.push(`--${key}=${value}`);
};

const poiByTile = new Map([
  ['5/4', [{ osm: 1250173290, type: 'shop' }]],
  ['6/3', [{ osm: 1636841398, type: 'restaurant' }]],
  ['5/5', [{ osm: 6860080973, type: 'shop' }]],
]);

for (const tile of tiles) {
  const [tx, tz] = tile, x = tx * 500, z = tz * 500, key = `${tx}_${tz}`;
  const views = [
    ['den', [x + 350, null, z + 250], [x + 380, 20, z + 250]],
    ['strechy', [x + 350, 95, z + 250], [x + 380, 18, z + 250]],
    ['dalky', [x - 170, 180, z + 250], [x + 340, 20, z + 250]],
    ['letadlo', [x + 350, 320, z + 250], [x + 350, 0, z + 250]],
    ['hranice', [x + 490, null, z + 250], [x + 515, 18, z + 275]],
  ];
  replaceOption('out', `${baseOut}/${key}`);
  replaceOption('srovnat', baseRun ? `${baseRun}/${key}/main.json` : undefined);
  await checkIprBuildingBatch({
    label: `p10-n02-${key}`, tile, previous: [], views,
    // Přípotoční přechází přes východní hranici dlaždic 5/4 a 6/4.
    routes: tile[0] === 5 && tile[1] === 4
      ? [[[2994, 2387], [3001, 2394]]]
      : [],
    entrances: poiByTile.get(tile.join('/')),
  });
}
