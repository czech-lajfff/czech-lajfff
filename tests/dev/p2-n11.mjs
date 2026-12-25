// Praha 2, N11 (oddíl p2-11): stejné kamery na základu, s dávkou a s HTTP 404 / chybným SHA.
// Jedna dlaždice na běh: --tile=0,5 | -1,5 | 1,5 (výchozí 0,5); pro každou dlaždici vlastní --out=…
// (main.json základu se porovnává přes --srovnat=…).
// PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/p2-n11.mjs --tile=0,5 --mode=davka
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

// Pohledy míří na těžiště vydaných střech dlaždice, `letadlo` je kamera 320 m nad ním.
// Trasa vede volným koridorem přes hranici dlaždice (kolize hry, bez schodů a zdí).
const cases = new Map([
  ['0,5', {
    views: [
      ['dalky', [-357, 180, 2640], [243, 40, 2640]],
      ['strechy', [293, 120, 2660], [243, 40, 2640]],
      ['letadlo', [243, 320, 2640], [243, 0, 2640]],
      ['hranice', [-5, null, 2650], [60, 30, 2650]],
    ],
    routes: [[[-12, 2592], [12, 2592]]],
  }],
  ['-1,5', {
    views: [
      ['dalky', [-793, 180, 2613], [-193, 30, 2613]],
      ['strechy', [-143, 110, 2633], [-193, 30, 2613]],
      ['letadlo', [-193, 320, 2613], [-193, 0, 2613]],
      ['hranice', [5, null, 2600], [-60, 25, 2600]],
    ],
    routes: [[[-12, 2592], [12, 2592]]],
  }],
  ['1,5', {
    views: [
      ['dalky', [640, 180, 1918], [640, 40, 2518]],
      ['strechy', [690, 110, 2540], [640, 40, 2518]],
      ['letadlo', [640, 320, 2518], [640, 0, 2518]],
      ['hranice', [640, null, 2495], [640, 30, 2530]],
    ],
    routes: [[[630, 2488], [630, 2512]]],
  }],
]);
const tileArg = process.argv.find(a => a.startsWith('--tile='))?.slice(7) ?? '0,5';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);

await checkIprBuildingBatch({
  label: 'p2-n11',
  tile: tileArg.split(',').map(Number),
  previous: [],
  ...test,
});
