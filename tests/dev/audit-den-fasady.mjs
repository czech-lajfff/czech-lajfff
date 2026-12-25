// Kamery 01 a 10 z denního auditu (#416); funguje i proti nezměněnému main.
import { pos, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  views: [
    ['01-tyn', 50.08723, 14.42094, 50.08765, 14.42275, -.16, .08],
    ['10-krizikova', 50.091972, 14.448806, 50.09246, 14.45255, -.03, .08],
  ],
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  out: pos[0] ?? 'test-results/audit-den-fasady',
  cols: 2,
  prepareView: (page) => page.evaluate(() => { window.game.settings.fov = 62; }),
});
