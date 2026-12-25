// A/B M12 přes sdílenou kontrolu dávek IPR 3D; `--mode=` a `--no-multidraw` přebírá knihovna.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const centers = new Map([
  ['-2/11', [-750, 5750]], ['1/11', [750, 5750]], ['2/11', [1250, 5750]], ['5/10', [2750, 5250]],
]);
const selected = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7);
const tiles = selected ? [[selected, centers.get(selected)]] : [...centers];
if (tiles.some(([, center]) => !center)) throw new Error(`Neplatná dlaždice M12: ${selected}.`);
for (const [label, [x, z]] of tiles) {
  const tile = label.split('/').map(Number);
  const views = [
    ['den', [x, null, z], [x + 30, 20, z]],
    ['strechy', [x, 85, z], [x + 30, 18, z]],
    ['dalky', [x - 200, 180, z], [x, 20, z]],
    ['letadlo', [x, 320, z], [x, 0, z]],
    ['hranice', [tile[0] * 500 + 490, null, z], [tile[0] * 500 + 510, 18, z]],
  ];
  const isWestTile = label === '-2/11';
  const isDoorTile = label === '1/11';
  await checkIprBuildingBatch({
    label: `p4-m12-${tile[0]}_${tile[1]}`, tile, previous: [], views,
    routes: isWestTile ? [[[-515, 5777], [-500, 5793], [-485, 5809]]] : [],
    ...(isDoorTile && { entrances: [{ osm: 3665732843, type: 'restaurant' }] }),
  });
}
