// A/B proudu R07; spusť samostatně pro každou dlaždici a režim.
// PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/p5-r07.mjs --tile=-7,4 --mode=davka
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['-7,4', {
    views: [
      ['den', [-3250, null, 2250], [-3220, 20, 2250]],
      ['strechy', [-3240, 85, 2260], [-3250, 18, 2250]],
      ['dalky', [-3480, 180, 2030], [-3250, 20, 2250]],
      ['letadlo', [-3250, 320, 2250], [-3250, 0, 2250]],
      ['hranice', [-3485, null, 2338], [-3515, 20, 2338]],
    ],
    routes: [[[-3505, 2338], [-3495, 2336]]], // Na Šmukýřce přes západní hranu dlaždice.
  }],
  ['-5,6', {
    views: [
      ['den', [-2250, null, 3250], [-2220, 20, 3250]],
      ['strechy', [-2240, 85, 3260], [-2250, 18, 3250]],
      ['dalky', [-2480, 180, 3030], [-2250, 20, 3250]],
      ['letadlo', [-2250, 320, 3250], [-2250, 0, 3250]],
      ['hranice', [-2485, null, 3316], [-2515, 20, 3316]],
    ],
    routes: [[[-2505, 3316], [-2495, 3315]]], // Výmolova přes západní hranu dlaždice.
    entrances: [
      { osm: 7750118238, type: 'cafe' },
      { osm: 8910704910, type: 'fast_food' },
      { osm: 1334769502, type: 'shop' },
    ],
  }],
  ['-3,7', {
    views: [
      ['den', [-1250, null, 3750], [-1220, 20, 3750]],
      ['strechy', [-1240, 85, 3760], [-1250, 18, 3750]],
      ['dalky', [-1480, 180, 3530], [-1250, 20, 3750]],
      ['letadlo', [-1250, 320, 3750], [-1250, 0, 3750]],
      ['hranice', [-1485, null, 3804], [-1515, 20, 3804]],
    ],
    routes: [[[-1505, 3804], [-1495, 3805]]], // Tetínská přes západní hranu dlaždice.
  }],
  ['-8,3', {
    views: [
      ['den', [-3750, null, 1750], [-3720, 20, 1750]],
      ['strechy', [-3740, 85, 1760], [-3750, 18, 1750]],
      ['dalky', [-3980, 180, 1530], [-3750, 20, 1750]],
      ['letadlo', [-3750, 320, 1750], [-3750, 0, 1750]],
      ['hranice', [-3485, null, 1936], [-3515, 20, 1936]],
    ],
    routes: [[[-3495, 1936], [-3505, 1937]]], // Plzeňská přes východní hranu dlaždice.
    entrances: [
      { osm: 5401859026, type: 'restaurant' },
      { osm: 4360818493, type: 'fast_food' },
      { osm: 5745751570, type: 'shop' },
    ],
  }],
]);

const tileArg = process.argv.find(a => a.startsWith('--tile='))?.slice(7) ?? '-7,4';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);

await checkIprBuildingBatch({
  label: `p5-r07-${tileArg.replace(',', '_')}`,
  tile: tileArg.split(',').map(Number),
  previous: [],
  ...test,
});
