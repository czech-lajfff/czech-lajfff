// Jedna nová fasáda a dvě kontroly stylů již na main (#209).
import { pos, shootViews } from './lib/fixed-views.mjs';
await shootViews({ out: pos[0] ?? 'test-results/haly', only: pos[1]?.split(','), states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  views: [
    ['zizkov', 50.08368, 14.47654, 50.08342, 14.47663, -0.035, 0.08],
    ['vrata', 50.08312, 14.47640, 50.08342, 14.47663, -0.035, 0.08],
    ['pankrac', 50.051778, 14.435417, 50.05189, 14.43443, -0.22, 0.08],
    ['karlin', 50.094333, 14.441944, 50.09432, 14.44351, -0.16, 0.08],
  ] });
