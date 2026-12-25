// Exteriér od zahrad a ze Strahovského nádvoří; stejné kamery i na main.
import { shootViews, pos } from './lib/fixed-views.mjs';
await shootViews({
  views: [
    ['zahrady', 50.08722, 14.39212, 50.08637, 14.38943, 0.065, 0.5, 143],
    ['nadvori', 50.08654, 14.38860, 50.08644, 14.38890, -0.29, 0.5, 109],
    ['knihovna', 50.086547, 14.388617, 50.086286, 14.388673, -0.14, 0.5, 109],
    ['konvent', 50.08545, 14.39075, 50.08637, 14.38943, 0.35, 0.5, 166],
  ],
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  out: pos[0] ?? 'test-results/strahov',
});
