// A/B rozpočtu Silvestra: pohled z davu a otevřený výhled přes Vltavu.
// Stejný skript spusť proti main i větvi s jiným GAME_URL a --out.
import { shootViews, arg } from './lib/fixed-views.mjs';

await shootViews({
  views: [
    ['namesti', 50.08745, 14.42095, 50.08761, 14.42292, 0.06, 0.5],
    ['most', 50.08648, 14.41135, 50.09012, 14.40058, 0.04, 0.5],
  ],
  states: [{ label: 'silvestr', date: '2026-12-31', hour: 23.5 }],
  out: arg('out', 'test-results/silvestr-lod'),
  prepareView: async (page, name) => {
    await page.waitForFunction(() => {
      const g = window.game, ny = g.attractions.newYear, p = g.player.pos;
      return ny.crowdsBuilt && ny.crowd.liveCount === 20 && g.world.lodDone && !g.world.pendingApply
        && !g.terrain.uploading && g.world.missingAround(p.x, p.z).missing === 0;
    }, null, { timeout: 120000 });
    // Odečti skutečný parametr při příští aktualizaci, nikoli odhad podle verze hry.
    const lod = await page.evaluate(() => new Promise((resolve, reject) => {
      const g = window.game, buildings = g.buildings, update = buildings.updateLod;
      const timer = setTimeout(() => reject(new Error('LOD budov se po přesunu neaktualizoval')), 15000);
      buildings.updateLod = function (...args) {
        clearTimeout(timer);
        delete this.updateLod;
        update.apply(this, args);
        resolve({ live: g.attractions.newYear.crowd.liveCount, range: args[2] });
      };
    }));
    console.log(`${name}: ${lod.live} živých diváků, dosah plných fasád ${lod.range} m`);
  },
});
