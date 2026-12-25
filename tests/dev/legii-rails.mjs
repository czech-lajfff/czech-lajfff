// Stejné kamery na obou koncích mostu Legií, bez závislosti na výšce hráče.
import { pos, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  views: [
    ['zapad-osou', 50.081258, 14.40786, 50.08128, 14.40860, 0.26, 0.1, 13],
    ['zapad-shora', 50.081270, 14.40812, 50.08129, 14.40860, 1.53, 0.1, 26],
    ['vychod-shora', 50.081392, 14.41288, 50.08136, 14.41218, 1.53, 0.1, 26],
  ],
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  out: pos[0] ?? 'test-results/legii-rails',
});
