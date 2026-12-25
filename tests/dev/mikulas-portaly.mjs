import { shootViews } from './lib/fixed-views.mjs';

// Stejné ohnisko, stanoviště i slunce jako v denním auditu, pohled 03.
await shootViews({
  views: [['03-mala', 50.087722, 14.402222, 50.08798, 14.40265, -.38, .08]],
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  prepareView: page => page.evaluate(() => { window.game.settings.fov = 62; }),
  out: process.argv[2] ?? 'test-results/mikulas-portaly',
});
