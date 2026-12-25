// Stejné kamery na main i na větvi. GAME_URL vybere server, argument určuje výstupní adresář.
import { pos, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  views: [
    ['synagoga', 50.09035, 14.42047, 50.09035, 14.42085, -0.29, 0.3],
    ['strechy', 50.09046, 14.42019, 50.09038, 14.42085, 0.61, 0.3, 60],
    ['narodni', 50.08175, 14.41634, 50.08144, 14.41600, -0.13, 0.3],
  ],
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  out: pos[0] ?? 'test-results/spanelska',
});
