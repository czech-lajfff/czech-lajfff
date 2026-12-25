// Kamery 07 a 08 z denního auditu; stejný výřez i v odlišném osvětlení.
import { shootViews, arg } from './lib/fixed-views.mjs';
await shootViews({
  views: [
    ['07-letna', 50.093508, 14.412539, 50.088, 14.413, .10, .08, 68],
    ['08-petrin', 50.08363, 14.39514, 50.0909, 14.4005, .075, .08, 204],
  ],
  states: [{ label: 'leto', date: '2026-06-15', hour: 13 }, { label: 'podzim', date: '2026-09-15', hour: 16 }],
  prepareView: (page, name) => page.evaluate(fov => { window.game.settings.fov = fov; }, name === '07-letna' ? 29 : 16),
  out: arg('out', 'test-results/dalka-dominanty'),
});
