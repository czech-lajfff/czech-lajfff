// Kamera 10 z denního auditu; pravá strana cesty OSM je vlevo od této kamery.
import { shootViews, arg } from './lib/fixed-views.mjs';
await shootViews({
  views: [['10-krizikova', 50.091972, 14.448806, 50.09246, 14.45255, -.03, .08]],
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  prepareView: page => page.evaluate(() => { window.game.settings.fov = 62; }),
  out: arg('out', 'test-results/krizikova-stani'),
});
