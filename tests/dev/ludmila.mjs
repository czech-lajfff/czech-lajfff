import { arg, shootViews } from './lib/fixed-views.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';

// Západní průčelí v ose hlavní lodi a šikmý pohled přes severozápadní roh.
await shootViews({
  views: [
    ['pruceli', ...toLatLon(1050, 1355), ...toLatLon(1111, 1344), -0.39, 0.6],
    ['bok', ...toLatLon(1077, 1298), ...toLatLon(1128, 1337), -0.31, 0.6],
  ],
  states: [{ label: 'den', date: '2026-03-01', hour: 14 }, { label: 'noc', date: '2026-03-01', hour: 21 }],
  out: arg('out', 'test-results/ludmila'),
});
