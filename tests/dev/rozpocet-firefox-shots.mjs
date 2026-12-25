// Stejné denní pohledy na dávky kamene a kovu před a po sloučení ve Firefoxu.
import { arg, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  views: [
    ['tyn', 50.08730, 14.42068, 50.08760, 14.42222, -0.07, 0.1],
    ['orloj', 50.08685867, 14.42080144, 50.08698152, 14.42071498, -0.36, 0.1],
  ],
  states: [{ label: 'poledne', date: '2026-12-10', hour: 12 }],
  out: arg('out', 'test-results/rozpocet-firefox'),
  prepareView: async (page) => {
    // Bez přehledu města a dokončených posluchačů dlaždic by A/B ukázalo rozdílně načtené pozadí.
    await page.waitForFunction(() => {
      const w = window.game.world, p = window.game.player.pos;
      return w.stats.farMs > 0 && w.isAreaLoaded(p.x, p.z, 600) && w.lodPending === 0 && w.pendingApply === 0;
    }, null, { timeout: 120_000 });
    // Animované postavy skryjeme, aby nerušily vizuální A/B.
    await page.evaluate(() => window.game.people.mesh.layers.disableAll());
  },
});
