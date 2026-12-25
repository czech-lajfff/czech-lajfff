// Praha 2, N10 (oddíl p2-10): stejné kamery na základu, s dávkou a s HTTP 404 / chybným SHA.
// Jedna dlaždice na běh: --tile=3,3 | 3,4 | 2,4 (výchozí 3,3); pro každou dlaždici vlastní --out=…
// (main.json základu se porovnává přes --srovnat=…).
// PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" node tests/dev/p2-n10.mjs --tile=3,3 --mode=davka
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

// Pohledy míří na těžiště vydaných střech dlaždice; trasa vede po ose ulice přes hranici dlaždice.
const cases = new Map([
  ['3,3', {
    views: [
      ['dalky', [1056, 180, 1631], [1656, 80, 1631]],
      ['strechy', [1716, 125, 1646], [1656, 80, 1631]],
      ['hranice', [1498, null, 1631], [1570, 79, 1631]],
      ['ulice', [1620, null, 1505], [1620, 79, 1560]],
    ],
    routes: [[[1620, 1475], [1621, 1525]]], // Šumavská přes hranici s 3/2
  }],
  ['3,4', {
    views: [
      ['dalky', [1142, 140, 2066], [1742, 40, 2066]],
      ['strechy', [1792, 85, 2086], [1742, 40, 2066]],
      ['hranice', [1742, null, 1998], [1742, 38, 2066]],
    ],
    routes: [[[2019, 1993], [1981, 2026]]], // Košická přes hranici dlaždice
  }],
  ['2,4', {
    views: [
      ['dalky', [556, 130, 2127], [1156, 22, 2127]],
      ['strechy', [1206, 70, 2147], [1156, 24, 2127]],
      ['hranice', [998, null, 2255], [1070, 22, 2250]],
      ['ulice', [1010, null, 2254], [1100, 21, 2250]],
    ],
    routes: [[[975, 2255], [1025, 2252]]], // Sarajevská přes hranici s 1/4
  }],
]);
const tileArg = process.argv.find(a => a.startsWith('--tile='))?.slice(7) ?? '3,3';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);

await checkIprBuildingBatch({
  label: 'p2-n10',
  tile: tileArg.split(',').map(Number),
  previous: [],
  ...test,
});
