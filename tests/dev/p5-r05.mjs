// A/B proudu R05 přes sdílenou kontrolu dávek IPR 3D.
// Parametry --mode=, --no-multidraw, --srovnat=… a --out=… přebírá knihovna.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const requested = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7);
const outIndex = process.argv.findIndex(arg => arg.startsWith('--out='));
const outRoot = outIndex < 0 ? undefined : process.argv.splice(outIndex, 1)[0].slice(6);
const available = [[-3, 6], [-6, 4], [-5, 5], [-7, 3]];
const tiles = requested ? available.filter(tile => tile.join(',') === requested) : available;
if (tiles.length !== (requested ? 1 : available.length)) throw new Error(`Neplatná dlaždice R05: ${requested}.`);

for (const tile of tiles) {
  const [tx, tz] = tile, minX = tx * 500, minZ = tz * 500;
  const centerX = minX + 250, centerZ = minZ + 250;
  const views = [
    ['den', [centerX, null, centerZ], [centerX + 25, 20, centerZ - 30]],
    ['strechy', [centerX, 85, centerZ], [centerX + 25, 18, centerZ - 30]],
    ['dalky', [centerX - 520, 180, centerZ - 160], [centerX, 20, centerZ]],
    ['letadlo', [centerX, 320, centerZ], [centerX, 0, centerZ]],
    ['hranice', [minX + 8, null, centerZ], [minX - 30, 18, centerZ]],
  ];
  // Západní okraj −5/5 navazuje na obytnou ulici K Popelce v −5/4.
  const routes = tx === -5 && tz === 5
    ? [[[-2457, 2512], [-2457, 2488]]]
    : [];
  // V dlaždici −3/6 je doložená restaurace; kontrola vyzkouší vstup i návrat ven.
  const entrances = tx === -3 && tz === 6 ? [{ osm: 6066758524, type: 'restaurant' }] : undefined;
  if (outRoot) process.argv.push(`--out=${outRoot}/t_${tx}_${tz}`);
  try {
    await checkIprBuildingBatch({
      label: `p5-r05-${tx}_${tz}`, tile, previous: [], views, routes, entrances,
    });
  } finally {
    if (outRoot) process.argv.pop();
  }
}
