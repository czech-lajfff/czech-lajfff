// Praha 2 / N05: den, noc, dálka a hrana dlaždice ve stejném vykreslovači.
import { arg, pos, shootViews } from './lib/fixed-views.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';

const local = (x, z) => toLatLon(x, z);
const center = local(1755, 1265), edge = local(1498, 1300), target = local(1795, 1265), far = local(1750, 1270);
await shootViews({
  out: pos[0] ?? 'test-results/p2-n05', cols: 2, moving: false,
  states: [
    { label: 'den', date: arg('date', '2026-06-15'), hour: 13 },
    { label: 'noc', date: arg('date', '2026-06-15'), hour: 22 },
  ],
  views: [
    ['p2-n05-ulice', ...center, ...target, 0.02, 6],
    ['p2-n05-hranice', ...edge, ...target, 0.10, 75],
    ['p2-n05-dalky', ...local(1150, 1270), ...far, 0.20, 600],
  ],
});
