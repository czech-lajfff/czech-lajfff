// A/B N05 přes sdílenou kontrolu dávek IPR 3D; `--tile=all` spouští čtyři dlaždice sériově.
// Režimy: main (bez dávky), davka, chybi, chybny-hash; --no-multidraw ověří náhradní kreslení.
// PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/p10-n05.mjs --tile=all --mode=davka
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['9,1', {
    views: [
      ['den', [4705, null, 944], [4746, 20, 944]],
      ['strechy', [4705, 85, 944], [4746, 18, 944]],
      ['dalky', [4246, 180, 944], [4746, 20, 944]],
      ['letadlo', [4705, 320, 944], [4746, 0, 944]],
      ['hranice', [4800, null, 990], [4800, 18, 1015]],
    ],
    // OSM 8095394, Pod Strašnickou vinicí, přechází přes z = 1 000 m mezi 9/1 a 9/2.
    routes: [[[4802, 995], [4807, 1002]]],
  }],
  ['9,2', {
    routes: [],
    views: [
      ['den', [4617, null, 1213], [4657, 20, 1213]],
      ['strechy', [4617, 85, 1213], [4657, 18, 1213]],
      ['dalky', [4157, 180, 1213], [4657, 20, 1213]],
      ['letadlo', [4617, 320, 1213], [4657, 0, 1213]],
      ['hranice', [4800, null, 1010], [4800, 18, 990]],
    ],
    entrances: [
      { osm: 457731260, type: 'restaurant' }, { osm: 566395678, type: 'fast_food' },
      { osm: 12105765602, type: 'cafe' }, { osm: 3245718961, type: 'pub' },
      { osm: 296671087, type: 'shop' },
    ],
  }],
  ['7,6', {
    routes: [],
    views: [
      ['den', [3905, null, 3279], [3946, 20, 3279]],
      ['strechy', [3905, 85, 3279], [3946, 18, 3279]],
      ['dalky', [3446, 180, 3279], [3946, 20, 3279]],
      ['letadlo', [3905, 320, 3279], [3946, 0, 3279]],
      ['hranice', [3985, null, 3279], [4010, 18, 3279]],
    ],
  }],
  ['8,5', {
    routes: [],
    views: [
      ['den', [3968, null, 2767], [4009, 20, 2767]],
      ['strechy', [3968, 85, 2767], [4009, 18, 2767]],
      ['dalky', [3509, 180, 2767], [4009, 20, 2767]],
      ['letadlo', [3968, 320, 2767], [4009, 0, 2767]],
      ['hranice', [4010, null, 2790], [3990, 18, 2790]],
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? 'all';
const selected = tileArg === 'all' ? [...cases.keys()] : [tileArg];
for (const tileKey of selected) if (!cases.has(tileKey)) throw new Error(`Neznámá kontrolní dlaždice ${tileKey}.`);
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) ?? 'davka';
const baseOut = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? 'test-results/p10-n05';
const skipBaseline = process.argv.includes('--no-baseline');
const extraArgs = process.argv.slice(2).filter(arg => !arg.startsWith('--tile=') && !arg.startsWith('--out=') &&
  !arg.startsWith('--srovnat=') && arg !== '--no-baseline');

for (const tileKey of selected) {
  const tile = tileKey.split(',').map(Number);
  const perTileOut = `${baseOut}/t_${tile[0]}_${tile[1]}`;
  process.argv.splice(2, process.argv.length - 2, ...extraArgs, `--tile=${tileKey}`,
    `--out=${perTileOut}`, ...(mode === 'main' || skipBaseline ? [] : [`--srovnat=${perTileOut}/main.json`]));
  const test = cases.get(tileKey);
  const inspect = async page => page.evaluate(() => {
    const w = window.game.world;
    return { iprUpgrades: w.stats.iprUpgrades, iprQueue: w.iprQueue.size, pendingApply: w.pendingApply,
      loadedBuildingTiles: [...window.game.buildings.tiles.keys()] };
  });
  await checkIprBuildingBatch({ label: `p10-n05-${tile[0]}_${tile[1]}`, tile, previous: [], ...test, inspect });
}
