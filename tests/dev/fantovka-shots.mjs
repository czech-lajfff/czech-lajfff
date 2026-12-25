// Vrchlického sady: pevné oko nad střechou nové haly a bližší pohled z magistrály.
import { shootViews, pos } from './lib/fixed-views.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';
const centre = toLatLon(992, 476);
await shootViews({
  views: [
    ['sady', ...toLatLon(874, 416), ...centre, 0.02, 0, 40],
    ['pruceli', ...toLatLon(946, 455), ...centre, -0.15, 0, 31],
  ],
  states: [{ label: 'den', date: '2026-06-15', hour: 15 }],
  out: pos[0] ?? 'test-results/fantovka',
});
