// Náměstí Republiky, pevná kamera východně od vstupní lunety.
import { shootViews, pos } from './lib/fixed-views.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';
await shootViews({
  views: [['republika', ...toLatLon(528, 13), ...toLatLon(490, -15.4), -0.22, 0, 13]],
  states: [{ label: 'den', date: '2026-06-15', hour: 10 }, { label: 'noc', date: '2026-06-15', hour: 23 }],
  out: pos[0] ?? 'test-results/obecni-dum',
});
