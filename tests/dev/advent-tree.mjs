// Vánoční strom na Staroměstském náměstí: z očí 5, 20 a 60 m od kmene a kolem přepnutí úrovní (36, 42 a 48 m), ve dne,
// v noci a se sněhem. Datum už při startu rozhoduje o přítomnosti trhu. Počty trojúhelníků a volání jsou v metriky.json.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/advent-tree.mjs [výstup] [--quality=medium|ultra] [--only=5m,20m]
import { arg, pos, shootViews } from './lib/fixed-views.mjs';

const TREE = [50.08752, 14.42112], out = pos[0] ?? 'test-results/advent-tree';
/** stanoviště `d` metrů od stromu směrem k orloji (jihozápad), pohled na strom zvednutý o `up` rad */
const from = (d, up) => [TREE[0] - (d * 0.75) / 111_200, TREE[1] - (d * 0.66) / 71_500, ...TREE, -up, 0.4];

await shootViews({
  out,
  only: arg('only')?.split(','),
  metricsPath: `${out}/metriky.json`,
  states: [
    { label: 'den', date: '2026-12-15', hour: 12 },
    { label: 'snih', date: '2026-12-15', hour: 12, snow: 1 },
    { label: 'noc', date: '2026-12-15', hour: 18 },
  ],
  views: [
    ['5m', ...from(5.8, 0.12)], ['20m', ...from(20, 0.32)], ['36m', ...from(36, 0.22)],
    ['42m', ...from(42, 0.2)], ['48m', ...from(48, 0.18)], ['60m', ...from(60, 0.14)],
  ],
});
