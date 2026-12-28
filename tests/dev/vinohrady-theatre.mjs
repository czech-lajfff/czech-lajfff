import { arg, pos, shootViews } from './lib/fixed-views.mjs';

const out = pos[0] ?? 'test-results/vinohrady-theatre';
const ultra = arg('quality', 'medium') === 'ultra';
await shootViews({
  only: ultra ? ['pruceli'] : undefined,
  out, cols: ultra ? 1 : 2, settle: 0.4,
  metricsPath: out + '/pohledy.json', diagnosticsPath: out + '/konzole.json',
  states: [
    { label: 'poledne', date: '2026-06-15', hour: 12 },
    { label: 'noc', date: '2026-06-15', hour: 22 },
  ].slice(0, ultra ? 1 : 2),
  views: [
    ['pruceli',50.07582025,14.43688067,50.07605442,14.43698003,-.33,.08,61],
    ['rimska',50.07597645,14.43646895,50.07605442,14.43698003,-.23,.08,61.1],
    ['vychod',50.07580914,14.43736843,50.07605442,14.43698003,-.23,.08,61.5],
    ['provaziste',50.07572268,14.43756481,50.07631604,14.43708972,.23,.08,93],
  ],
});
