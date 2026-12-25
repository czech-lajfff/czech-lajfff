// Kamera 01 denního auditu: od Minuty k západnímu štítu.
import { arg, shootViews } from './lib/fixed-views.mjs';
await shootViews({
  views: [['01-tyn', 50.08723, 14.42094, 50.08765, 14.42275, -.16, .08]],
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  prepareView: page => page.evaluate(() => { window.game.settings.fov = 62; }),
  out: arg('out', 'test-results/tyn-pruceli'),
});
