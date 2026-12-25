// A/B M16 přes sdílenou kontrolu dávek IPR 3D; `--mode=` a `--no-multidraw` přebírá knihovna.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const tiles = [
  { tile: [8, 10], center: [4250, 5250], boundary: [[4488, 5192], [4512, 5192]] },
  { tile: [9, 10], center: [4750, 5250], boundary: [[4988, 5250], [5012, 5250]] },
  { tile: [10, 9], center: [5250, 4750], boundary: [[5230, 4990], [5230, 5010]] },
];
const selected = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7);
const requested = selected ? tiles.filter(({ tile }) => tile.join(',') === selected) : tiles;
if (!requested.length) throw new Error(`Neznámá dlaždice M16: ${selected}.`);
const outIndex = process.argv.findIndex(arg => arg.startsWith('--out='));
const baseOut = outIndex < 0 ? null : process.argv[outIndex].slice(6);
for (const { tile, center: [x, z], boundary } of requested) {
  const previousOut = outIndex < 0 ? undefined : process.argv[outIndex];
  if (baseOut) process.argv[outIndex] = `--out=${baseOut}/${tile[0]}_${tile[1]}`;
  try {
    await checkIprBuildingBatch({
      label: `p4-m16-${tile[0]}_${tile[1]}`, tile, previous: [],
      views: [
        ['den', [x, null, z], [x + 25, 18, z]],
        ['strechy', [x, 82, z], [x + 25, 18, z]],
        ['dalky', [x - 470, 180, z - 260], [x, 24, z]],
        ['letadlo', [x, 320, z], [x, 0, z]],
        ['hranice', [boundary[0][0], null, boundary[0][1]], [boundary[1][0], 18, boundary[1][1]]],
      ],
      // Pěší přechod přes hranici 8/10–9/10 na 5. května/Türkově, vstup z 9/10.
      routes: tile[0] === 8 ? [[[4488, 5192], [4512, 5192]]] : [],
      entrances: tile[0] === 9 ? [
        { osm: 2717241359, type: 'shop' }, { osm: 9601769015, type: 'fast_food' },
      ] : undefined,
    });
  } finally {
    if (previousOut !== undefined) process.argv[outIndex] = previousOut;
  }
}
