// A/B M03 přes sdílenou kontrolu dávek IPR 3D; --tile=x,z vybere jednu z vlastních dlaždic.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { M03_TILES } from '../../tools/ipr-3d/p4-m03-rules.mjs';

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '0,7';
const tile = tileArg.split(',').map(Number);
if (tile.length !== 2 || !M03_TILES.some(([x, z]) => x === tile[0] && z === tile[1])) {
  throw new Error(`Dlaždice ${tileArg} nepatří oddílu p4-03.`);
}
const [tx, tz] = tile, cx = tx * 500 + 250, cz = tz * 500 + 250;
const boundaryX = tx * 500 + 500;
const views = [
  ['den', [cx, null, cz], [cx + 30, 20, cz]],
  ['strechy', [cx, 85, cz], [cx + 30, 18, cz]],
  ['dalky', [cx - 500, 180, cz - 100], [cx, 20, cz]],
  ['letadlo', [cx, 320, cz], [cx, 0, cz]],
  ['hranice', [boundaryX - 10, null, cz], [boundaryX + 10, 18, cz]],
];

// Chůze přes hranici x = 500 (0/7 ↔ 1/7) a vstup do dostupného obchodu OSM 776032683.
const walk = tx === 0 && tz === 7;
const routes = walk ? [[[490, 3986], [510, 3986]]] : [];
const entrances = walk ? [{ osm: 776032683, type: 'shop' }] : undefined;

await checkIprBuildingBatch({
  label: `p4-m03-${tx}_${tz}`, tile, previous: [], views, routes, entrances,
});
