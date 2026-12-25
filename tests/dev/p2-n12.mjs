// A/B N12 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=2,1 | 3,1 | -2,3 | -2,4.
// Pro dlaždice bez vydaných objektů jsou smysluplné pouze hlavní režim a kontrola světa.
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['2,1', {
    views: [
      ['den', [1230, null, 620], [1260, 20, 620]],
      ['strechy', [1230, 85, 620], [1260, 18, 620]],
      ['dalky', [650, 180, 760], [1260, 20, 760]],
      ['letadlo', [1230, 320, 760], [1230, 0, 760]],
      ['hranice', [1490, null, 580], [1510, 18, 575]],
    ],
    // Chodník way 114377335 přechází přes hranici dlaždic x = 1 500.
    routes: [[[1494.2, 581.2], [1503.1, 577.8]]],
    entrances: [
      { osm: 2432824680, type: 'shop' },
      { osm: 2993897152, type: 'cafe' },
      { osm: 4850558922, type: 'hotel' },
      { osm: 625826250, type: 'restaurant' },
      { osm: 907947500, type: 'restaurant' },
    ],
  }],
  ['3,1', {
    views: [
      ['den', [1790, null, 910], [1820, 20, 910]],
      ['strechy', [1790, 85, 910], [1820, 18, 910]],
      ['dalky', [1280, 180, 850], [1820, 20, 850]],
      ['letadlo', [1790, 320, 850], [1790, 0, 850]],
      ['hranice', [1490, null, 580], [1510, 18, 575]],
    ],
    routes: [[[1494.2, 581.2], [1503.1, 577.8]]],
    entrances: [
      { osm: 1250173296, type: 'shop' },
      { osm: 2408146786, type: 'shop' },
      { osm: 296612084, type: 'cafe' },
      { osm: 920064653, type: 'theatre' },
      { osm: 268781942, type: 'restaurant' },
    ],
  }],
  ['-2,3', {
    views: [
      ['den', [-820, null, 1710], [-790, 18, 1710]],
      ['strechy', [-820, 85, 1710], [-790, 18, 1710]],
      ['dalky', [-1250, 180, 1750], [-790, 18, 1750]],
      ['letadlo', [-790, 320, 1750], [-790, 0, 1750]],
      ['hranice', [-726, null, 1990], [-726, 18, 2010]],
    ],
    routes: [[[-726, 1990], [-726, 2010]]],
  }],
  ['-2,4', {
    views: [
      ['den', [-790, null, 2280], [-760, 18, 2280]],
      ['strechy', [-790, 85, 2280], [-760, 18, 2280]],
      ['dalky', [-1230, 180, 2310], [-760, 18, 2310]],
      ['letadlo', [-790, 320, 2310], [-790, 0, 2310]],
      ['hranice', [-726, null, 2010], [-726, 18, 1990]],
    ],
    routes: [[[-726, 2010], [-726, 1990]]],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '2,1';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);

await checkIprBuildingBatch({ label: 'p2-n12', tile: tileArg.split(',').map(Number), previous: [], ...test });
