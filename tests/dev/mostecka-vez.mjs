// Kamera 02 denního auditu: z mostu k průjezdu.
import { arg, shootViews } from './lib/fixed-views.mjs';
await shootViews({
  views: [['02-most', 50.086313, 14.412890, 50.08616, 14.41360, -.18, .08, 15]],
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  prepareView: page => page.evaluate(() => { window.game.settings.fov = 62; }),
  out: arg('out', 'test-results/mostecka-vez'),
});
