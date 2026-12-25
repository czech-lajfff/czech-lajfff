import { shootViews } from './lib/fixed-views.mjs';

// Stejné ohnisko, stanoviště i slunce jako v denním auditu, pohled 05.
await shootViews({
  views: [['05-narodni', 50.0813416, 14.4140339, 50.0806044, 14.4137824, -.13, .08]],
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  prepareView: page => page.evaluate(() => { window.game.settings.fov = 62; }),
  out: process.argv[2] ?? 'test-results/nd-galerie',
});
