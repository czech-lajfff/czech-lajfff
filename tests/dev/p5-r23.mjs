// A/B R23 přes sdílenou kontrolu dávek IPR 3D; --tile=-10,10 | -9,11 | -10,11.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-10,10', {
    label: 'p5-r23-t1',
    views: [
      ['den', [-4750, null, 5250], [-4720, 20, 5250]],
      ['strechy', [-4750, 85, 5250], [-4720, 18, 5250]],
      ['dalky', [-5100, 180, 5250], [-4750, 20, 5250]],
      ['letadlo', [-4750, 320, 5250], [-4750, 0, 5250]],
      ['hranice', [-4989, null, 5485], [-4989, 18, 5515]],
    ],
    // OSM 32845363 (Liščí) přes hranici z = 5 500 m.
    routes: [[[-4989.3, 5480], [-4989.3, 5535]]],
  }],
  ['-9,11', {
    label: 'p5-r23-t2',
    views: [
      ['den', [-4250, null, 5750], [-4220, 20, 5750]],
      ['strechy', [-4250, 85, 5750], [-4220, 18, 5750]],
      ['dalky', [-4600, 180, 5750], [-4250, 20, 5750]],
      ['letadlo', [-4250, 320, 5750], [-4250, 0, 5750]],
      ['hranice', [-4525, null, 5528], [-4475, 18, 5518]],
    ],
    // Pokračování OSM 32955232 / 115590872 přes hranici x = −4 500 m.
    routes: [[[-4480.5, 5517.5], [-4514.6, 5529.6]]],
    entrances: [
      { osm: 296760797, type: 'restaurant' }, { osm: 7680187381, type: 'pub' },
      { osm: 13970695332, type: 'restaurant' }, { osm: 14057976574, type: 'shop' },
    ],
  }],
  ['-10,11', {
    label: 'p5-r23-t3',
    views: [
      ['den', [-4750, null, 5750], [-4720, 20, 5750]],
      ['strechy', [-4750, 85, 5750], [-4720, 18, 5750]],
      ['dalky', [-5100, 180, 5750], [-4750, 20, 5750]],
      ['letadlo', [-4750, 320, 5750], [-4750, 0, 5750]],
      ['hranice', [-4515, null, 5530], [-4480, 18, 5517]],
    ],
    routes: [[[-4514.6, 5529.6], [-4480.5, 5517.5]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '-10,10';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);
const viewArg = process.argv.find(arg => arg.startsWith('--view='))?.slice(7);
const views = viewArg ? test.views.filter(([name]) => name === viewArg) : test.views;
if (viewArg && views.length !== 1) throw new Error(`Neznámý pohled: ${viewArg}.`);

await checkIprBuildingBatch({
  label: test.label,
  tile: tileArg.split(',').map(Number),
  previous: [],
  ...test,
  views,
});
