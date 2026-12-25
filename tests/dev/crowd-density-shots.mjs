// Královská cesta: stejný pohled v Karlově a Celetné na main i na větvi.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/crowd-density-shots.mjs [adresář]
import { pos, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  out: pos[0] ?? 'test-results/crowd-density',
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  moving: true, settle: 1.5,
  views: [
    ['karlova', 50.08603, 14.41749, 50.08614, 14.41793, 0.02, 0.08],
    ['celetna', 50.087166, 14.425639, 50.087156, 14.424371, 0.02, 0.08],
  ],
  async prepareView(page) {
    await page.waitForFunction(() => {
      const g = window.game, P = g.city.peds;
      return P.dress && P.roads && !P.rebuildQueue.length && !g.world.pendingApply;
    });
    await page.evaluate(async () => {
      const { mulberry32 } = await import('/src/core/util.ts');
      const g = window.game, P = g.city.peds, p = g.player.pos;
      g.time.paused = true;
      P.peds = []; P.timer = 0; P.rnd = mulberry32(77);
      for (const src of P.sources.query(p.x, p.z, 200)) P.build(src);
      for (let i = 0; i < 600; i++) P.update(0.05);
    });
  },
});
