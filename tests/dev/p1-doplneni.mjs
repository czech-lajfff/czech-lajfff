// A/B doplnění P1 z listu 57-0 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=-4,-2 | -3,-2 | -2,-2.
// Celá dlaždice (vydaná dávka + doplněk) proti stavu bez dávky:
//   --mode=bez --out=DIR, pak --mode=davka --srovnat=DIR/bez.json --out=DIR.
// Na main dá stejné měření základ vydané dávky pro inventuru (--zaklad).
import { readFileSync } from 'node:fs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const TILES = [[-4, -2], [-3, -2], [-2, -2]];
const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-3,-2';
const tile = tileArg.split(',').map(Number);
if (tile.length !== 2 || !TILES.some(([x, z]) => x === tile[0] && z === tile[1])) {
  throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
}
const tilePath = new URL(`../../public/data/world/t_${tile[0]}_${tile[1]}.bin`, import.meta.url);
const worldTile = decodeTile(readFileSync(tilePath));
const batch = JSON.parse(readFileSync(new URL(`../../tools/ipr-3d/batches/t_${tile[0]}_${tile[1]}.json`, import.meta.url), 'utf8'));
// Kamery míří na vydané řádky (sloty pod blokem 16000), aby stály stejně jako při měření základu na main.
const selectedIds = new Set(batch.buildings.filter(({ slot }) => slot < 16000).map(({ id }) => id));
const focusRows = worldTile.buildings.filter(row => selectedIds.has(row.id));
const focus = focusRows.length ? focusRows : worldTile.buildings;
const centers = focus.map(({ p }) => {
  const xs = p.filter((_, i) => i % 2 === 0), zs = p.filter((_, i) => i % 2 === 1);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
});
const cx = centers.reduce((sum, p) => sum + p[0], 0) / centers.length;
const cz = centers.reduce((sum, p) => sum + p[1], 0) / centers.length;
const tx = tile[0] * 500, tz = tile[1] * 500;
const views = [
  ['den', [cx - 24, null, cz + 24], [cx, 18, cz]],
  ['strechy', [cx - 24, 85, cz + 24], [cx, 18, cz]],
  ['dalky', [cx - 330, 180, cz + 110], [cx, 18, cz]],
  ['letadlo', [cx, 320, cz + 12], [cx, 0, cz]],
  ['hranice', [tx + 492, null, tz + 250], [tx + 512, 18, tz + 250]],
];

await checkIprBuildingBatch({ label: 'p1-doplneni', tile, previous: [], views, routes: [] });
