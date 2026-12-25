// A/B N04 přes sdílenou kontrolu dávek; --mode=main|davka|chybi|chybny-hash,
// --no-multidraw a --srovnat=… přebírá knihovna ipr-building-batch.mjs.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { N04_TILES } from '../../tools/ipr-3d/p10-n04-rules.mjs';

const tileArg = process.argv.find(value => value.startsWith('--tile='))?.slice(7);
if (!tileArg) throw new Error('Zadejte jednu přidělenou dlaždici přes --tile=X,Z.');
const tile = tileArg.split(',').map(Number);
if (tile.length !== 2 || tile.some(value => !Number.isSafeInteger(value)) ||
    !N04_TILES.some(([x, z]) => x === tile[0] && z === tile[1])) {
  throw new Error(`Dlaždice ${tileArg} nepatří oddílu p10-04.`);
}

const [tx, tz] = tile;
const x = tx * 500 + 250, z = tz * 500 + 250;
const views = [
  ['den', [x, null, z], [x + 28, 20, z - 12]],
  ['strechy', [x, 85, z], [x + 25, 18, z]],
  ['dalky', [x - 240, 180, z + 220], [x + 8, 22, z - 6]],
  ['letadlo', [x, 320, z], [x, 0, z]],
  ['hranice', [tx * 500 + 8, null, z], [tx * 500 - 14, 18, z]],
];

// Dlaždice 8/3 sousedí s dlaždicí 8/4 po hranici z = 2 000 m. Na Stezce
// vede po obou stranách hranice a vstup do restaurace OSM 2717283633 je v 8/3.
const walkingRoute = [[4209, 1987], [4209, 2003], [4208, 2021]];
await checkIprBuildingBatch({
  label: `p10-n04-${tx}-${tz}`, tile, previous: [], views,
  routes: tx === 8 && tz === 3 ? [walkingRoute] : [],
  entrances: tx === 8 && tz === 3 ? [{ osm: 2717283633, type: 'restaurant' }] : undefined,
});
