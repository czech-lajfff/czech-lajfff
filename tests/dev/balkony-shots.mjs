// Kamery u dvou různých zdrojů geometrie: panelový rastr a skutečné části z OSM.
import { toLatLon } from '../../tools/lib/proj.mjs';
import { pos, shootViews } from './lib/fixed-views.mjs';
const look = (name, x, z, tx, tz, pitch) => [name, ...toLatLon(x,z), ...toLatLon(tx,tz), pitch, 0.08];
await shootViews({ out: pos[0] ?? 'test-results/balkony', cols: 2,
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  views: [
    look('pankrac', 959, 3978, 943, 3966, -0.30),
    look('krc', 859, 5117, 842, 5124, -0.23),
  ],
});
