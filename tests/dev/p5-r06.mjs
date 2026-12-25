// A/B proudu R06 přes sdílenou kontrolu dávek IPR 3D.
// `--mode=` a `--no-multidraw` přebírá knihovna; bez --tile ověří všechny čtyři dlaždice.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { R06_TILES } from '../../tools/ipr-3d/p5-r06-rules.mjs';

const routes = new Map([
  ['-4/6', [[-1840, 3010], [-1840, 2990]]], // pěšina přes severní hranici dlaždice
  ['-2/7', [[-990, 3589], [-1010, 3589]]], // Dobříšská přes západní hranici
  ['-6/5', [[-2680, 2990], [-2680, 3010]]], // pěšina přes jižní hranici
  ['-8/2', [[-3510, 1360], [-3496, 1363]]], // cesta přes východní hranici
]);
const names = new Map([
  ['-4/6', 'p5-r06-_-4_6'], ['-2/7', 'p5-r06-_-2_7'],
  ['-6/5', 'p5-r06-_-6_5'], ['-8/2', 'p5-r06-_-8_2'],
]);
const only = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7);
const tiles = only ? R06_TILES.filter(([x, z]) => `${x}/${z}` === only) : R06_TILES;
if (!tiles.length) throw new Error(`Neplatná dlaždice R06: ${only}.`);

for (const tile of tiles) {
  const key = `${tile[0]}/${tile[1]}`;
  const minX = tile[0] * 500, minZ = tile[1] * 500;
  const center = [minX + 250, minZ + 250];
  const [x, z] = center;
  const views = [
    ['den', [x, null, z], [x + 25, 20, z]],
    ['strechy', [x, 85, z], [x + 25, 18, z]],
    ['dalky', [x - 500, 180, z], [x, 20, z]],
    ['letadlo', [x, 320, z], [x, 0, z]],
    ['hranice', [minX + 490, null, minZ + 250], [minX + 510, 18, minZ + 250]],
  ];
  const baselineDir = process.argv.find(arg => arg.startsWith('--baseline-dir='))?.slice(15);
  const outDir = process.argv.find(arg => arg.startsWith('--out-dir='))?.slice(10);
  const baselineArg = `--srovnat=${baselineDir}/${names.get(key)}/main.json`;
  const outArg = `--out=${outDir}/${names.get(key)}`;
  const insertedBaseline = Boolean(baselineDir && !process.argv.some(arg => arg.startsWith('--srovnat=')));
  if (insertedBaseline) process.argv.push(baselineArg);
  if (outDir) process.argv.push(outArg);
  await checkIprBuildingBatch({
    label: names.get(key), tile, previous: [], views,
    routes: [routes.get(key)],
    ...(key === '-2/7' ? { entrances: [
      { osm: 4905286164, type: 'shop' },
      { osm: 6316787842, type: 'museum' },
      { osm: 13970692525, type: 'fast_food' },
    ] } : {}),
  });
  if (insertedBaseline) process.argv.splice(process.argv.indexOf(baselineArg), 1);
  if (outDir) process.argv.splice(process.argv.indexOf(outArg), 1);
}
