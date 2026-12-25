// A/B T17 přes sdílenou kontrolu dávek IPR 3D.
// Jedna dlaždice na běh: --tile=5,0 | 6,0 | 4,-1 | 3,-1.
// Pro každou: den, střechy, dálka, letadlo ve 320 m a hranice; davka navíc ověří chůzi a interiér.
// Příklady: --mode=main --out=test-results/p3-t17/5_0/main
//           --mode=davka --srovnat=…/main.json --out=test-results/p3-t17/5_0/davka
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const cases = new Map([
  ['5,0', {
    views: [
      ['den', [2550, null, 180], [2600, 22, 180]],
      ['strechy', [2750, 105, 205], [2700, 20, 205]],
      ['dalky', [2200, 180, 250], [2700, 24, 250]],
      ['letadlo', [2700, 320, 250], [2750, 0, 250]],
      ['hranice', [2960, null, 270], [3040, 22, 270]],
    ],
    routes: [[[2992, 262], [3010, 279]]], // pěšina přes hranici 5/0–6/0
    entrances: [
      { osm: 2821281433, type: 'shop' }, { osm: 3623039044, type: 'shop' },
      { osm: 4408101376, type: 'cafe' }, { osm: 5544792472, type: 'shop' },
      { osm: 5547761543, type: 'hotel' }, { osm: 9409991964, type: 'restaurant' },
      { osm: 10169052245, type: 'cafe' }, { osm: 3693116031, type: 'restaurant' },
    ],
  }],
  ['6,0', {
    views: [
      ['den', [3220, null, 100], [3260, 22, 100]],
      ['strechy', [3300, 105, 250], [3250, 20, 250]],
      ['dalky', [3700, 180, 250], [3200, 24, 250]],
      ['letadlo', [3200, 320, 200], [3300, 0, 200]],
      ['hranice', [2960, null, 270], [3040, 22, 270]],
    ],
    routes: [[[2992, 262], [3010, 279]]], // pěšina přes hranici 5/0–6/0
    entrances: [
      { osm: 307453840, type: 'restaurant' }, { osm: 339048771, type: 'restaurant' },
      { osm: 3373296451, type: 'shop' }, { osm: 10169052245, type: 'cafe' },
      { osm: 10207927716, type: 'shop' }, { osm: 10207964232, type: 'restaurant' },
    ],
  }],
  ['4,-1', {
    views: [
      ['den', [2250, null, -260], [2300, 20, -260]],
      ['strechy', [2300, 95, -300], [2250, 18, -300]],
      ['dalky', [1550, 180, -260], [2250, 24, -260]],
      ['letadlo', [2200, 320, -250], [2300, 0, -250]],
      ['hranice', [2045, null, -195], [1970, 18, -195]],
    ],
    routes: [[[2010, -203], [1986, -192]]], // pěšina přes hranici 4/−1–3/−1
    entrances: [
      { osm: 575173347, type: 'cafe' }, { osm: 10171146976, type: 'cafe' },
      { osm: 11750493417, type: 'cafe' }, { osm: 4261137977, type: 'shop' },
      { osm: 13683943850, type: 'shop' }, { osm: 449705982, type: 'restaurant' },
    ],
  }],
  ['3,-1', {
    views: [
      ['den', [1750, null, -300], [1800, 20, -300]],
      ['strechy', [1800, 95, -400], [1750, 18, -400]],
      ['dalky', [1250, 180, -250], [1800, 24, -250]],
      ['letadlo', [1800, 320, -250], [1800, 0, -250]],
      ['hranice', [2045, null, -195], [1970, 18, -195]],
    ],
    routes: [[[2010, -203], [1986, -192]]], // pěšina přes hranici 4/−1–3/−1
    entrances: [
      { osm: 3346737424, type: 'cafe' }, { osm: 4825527335, type: 'cafe' },
      { osm: 3986180425, type: 'shop' }, { osm: 4162190295, type: 'shop' },
      { osm: 4223562510, type: 'shop' }, { osm: 4472602589, type: 'shop' },
      { osm: 4834139404, type: 'pub' }, { osm: 296693360, type: 'hotel' },
    ],
  }],
]);

const tileArg = process.argv.find(arg => arg.startsWith('--tile='))?.slice(7) ?? '5,0';
const test = cases.get(tileArg);
if (!test) throw new Error(`Neznámá kontrolní dlaždice ${tileArg}.`);

await checkIprBuildingBatch({ label: 'p3-t17', tile: tileArg.split(',').map(Number), previous: [], ...test });
