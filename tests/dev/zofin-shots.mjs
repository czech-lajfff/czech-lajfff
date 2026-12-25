// Čtyři stejné kamery před změnou a po ní; GAME_URL přepíná main/větev.
// Pozice i výška očí jsou pevné, první dva pohledy jsou z veřejného břehu a mostu.
import { shootViews, pos } from './lib/fixed-views.mjs';

const target = [50.079010, 14.412857];
await shootViews({
  views: [
    ['nabrezi', 50.07903, 14.41399, ...target, -0.035, 0.1, 10.1],
    ['jiraskuv-most', 50.07540, 14.40966, ...target, 0.0, 0.1, 15.0],
    ['portikus', 50.07952, 14.41287, ...target, -0.13, 0.1, 8.6],
    ['zahrada', 50.07862, 14.41280, ...target, -0.13, 0.1, 8.6],
  ],
  states: [{ label: 'den', date: '2026-03-19', hour: 10.5 }],
  out: pos[0] ?? 'test-results/zofin-shots',
  only: pos[1] ? [pos[1]] : undefined,
  settle: 1.5,
  prepareView: async (page, name) => {
    await page.waitForFunction(() => {
      const { world, player } = window.game;
      return world.isAreaLoaded(player.pos.x, player.pos.z, 450) && world.pendingApply === 0;
    });
    // Delší ohnisko z mostu, ať je střecha a průčelí čitelné i na srovnávacím listu.
    await page.evaluate((fov) => { window.game.settings.fov = fov; }, name === 'jiraskuv-most' ? 23 : 62);
  },
});
