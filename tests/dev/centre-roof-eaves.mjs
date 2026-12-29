import { pos, shootViews } from './lib/fixed-views.mjs';

const out = pos[0] ?? 'test-results/centre-roof-eaves';
await shootViews({
  out, cols: 2, settle: .4,
  metricsPath: out + '/pohledy.json', diagnosticsPath: out + '/konzole.json',
  states: [{ label: 'poledne', date: '2026-06-15', hour: 12 }],
  views: [
    ['smirickych', 50.0884237, 14.4044483, 50.0886327, 14.4041291, .63, .08, 59],
    ['morzinsky', 50.0880703, 14.401412, 50.0883496, 14.4011215, .61, .08, 67],
    ['hrzanu', 50.0866152, 14.4237188, 50.0867611, 14.4232855, .63, .08, 54],
    ['na-kamenci', 50.0862703, 14.4214588, 50.0864188, 14.420959, .61, .08, 49],
    ['lichtenstejnsky', 50.0877796, 14.4023449, 50.0880589, 14.4019881, .64, .08, 63],
  ],
});
