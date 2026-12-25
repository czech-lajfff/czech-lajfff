import { shootViews, pos } from './lib/fixed-views.mjs';

// Stejná kamera, ohnisko i slunce jako pohled 06 v denním auditu #416.
await shootViews({
  views: [['06-rasin', 50.072944, 14.413722, 50.0709, 14.414, 0.15, 0.08, 15]],
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  prepareView: (page) =>
    page.evaluate((checkHull) => {
      const g = window.game;
      g.settings.fov = 62;
      if (checkHull) {
        // Bok lodi uprostřed délky a volná voda o šest metrů dál.
        const level = g.terrain.waterLevelAt(-554, 1649.8);
        const hit = x => g.collision.resolve(x, 1649.8, 1, level - 0.5, 1.5).hit;
        if (!hit(-554.2) || hit(-560)) throw Error('Kolize vyvázané lodi neodpovídá boku trupu.');
      }
    }, process.env.CHECK_HULL === '1'),
  out: pos[0] ?? 'test-results/rasinova',
});
