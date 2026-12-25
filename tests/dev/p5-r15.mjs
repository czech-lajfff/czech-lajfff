// A/B R15 přes sdílenou kontrolu dávek IPR 3D; `--mode=` a `--no-multidraw` přebírá knihovna.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const tiles = [
  { tile: [-6, 9], batch: false },
  { tile: [-11, 3], batch: true },
  { tile: [-4, 10], batch: true },
  { tile: [-9, 7], batch: true },
];
const requested = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const selected = tiles.filter(({ tile }) => !requested || `${tile[0]}/${tile[1]}` === requested);
if (!selected.length) throw new Error(`Neznámá dlaždice R15: ${requested}.`);

for (const { tile, batch } of selected) {
  // −6/9 má jeden záznam OSM v Praze 5, ale žádnou vydatelnou střechu. Testuje se v režimu main;
  // režimy závislé na BIN mají smysl jen pro tři dlaždice s dávkou.
  if (!batch && mode !== 'main') continue;
  const [tx, tz] = tile, key = `${tx}/${tz}`;
  const cx = tx * 500 + 250, cz = tz * 500 + 250;
  const xmax = (tx + 1) * 500;
  const views = [
    ['den', [cx, null, cz], [cx + 30, 20, cz]],
    ['strechy', [cx, 85, cz], [cx + 30, 18, cz]],
    ['dalky', [cx - 500, 180, cz], [cx, 20, cz]],
    ['letadlo', [cx, 320, cz], [cx, 0, cz]],
    ['hranice', [xmax - 20, null, cz], [xmax + 5, 18, cz]],
  ];
  const label = `p5-r15-${tx}_${tz}`;
  const addCompare = batch && ['davka', 'chybi', 'chybny-hash'].includes(mode) &&
    !process.argv.some(arg => arg.startsWith('--srovnat='));
  if (addCompare) process.argv.push(`--srovnat=test-results/${label}/bez.json`);
  try {
    await checkIprBuildingBatch({
      label, tile, previous: [], views,
      // OSM 93571924: trasa překročí hranici dlaždic −11/3 a −10/3 a vrátí se.
      routes: key === '-11/3' ? [[[-5010, 1538.5], [-5000, 1539], [-4990, 1540]]] : [],
      // Vstupy z POI v dotčených dlaždicích; knihovna vybere dostupné dveře a ověří návrat.
      entrances: key === '-4/10' ? [
        { osm: 296763927, type: 'shop' },
        { osm: 296785682, type: 'shop' },
        { osm: 1712556991, type: 'restaurant' },
        { osm: 1794973876, type: 'fast_food' },
        { osm: 14252207010, type: 'restaurant' },
      ] : undefined,
    });
  } finally {
    if (addCompare) process.argv.pop();
  }
}
