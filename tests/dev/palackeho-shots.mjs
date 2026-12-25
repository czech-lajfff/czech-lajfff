// Palackého most ve stejných pohledech jako fotografie v docs/visuals/palackeho-most.md; na main i na větvi.
import { arg, pos, shootViews } from './lib/fixed-views.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';

// Osa jako v src/world/palackehoLayout.ts, zapsaná zvlášť, aby skript běžel i na main bez tohoto souboru.
const a = [-540.29, 1612.87], b = [-790.5, 1650.3], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
const ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l;
const at = (s, o) => toLatLon(a[0] + ux * s + uz * o, a[1] + uz * s - ux * o);
/** [název, stanice a odstup oka, cíl, sklon dolů, výška oka] */
const view = (name, eye, target, pitch, y) => [name, ...at(...eye), ...at(...target), pitch, 0.6, y];

await shootViews({
  views: [
    view('nabrezi-proti-proudu', [6, 34], [120, 0], 0.06, 11.5),
    view('horejsi-nabrezi', [238, 52], [130, 0], -0.02, 7),
    view('naplavka', [2, 200], [120, 0], -0.02, 8),
    view('mostovka', [104, -4.6], [250, -2], 0.03, 13.8),
    view('pilir-z-lode', [150, 24], [133, 5], -0.2, 5),
    view('chodnik-u-arkyre', [124, 5.6], [134, 8], 0.12, 13.8),
    view('shora', [60, 150], [125, 0], 0.32, 65),
  ],
  states: arg('states', 'den') === 'noc' ? [{ label: 'noc', date: '2026-06-15', hour: 23 }] : [{ label: 'den', date: '2026-06-15', hour: 13 }],
  out: pos[0] ?? 'test-results/palackeho-shots',
  only: pos[1]?.split(','),
});
