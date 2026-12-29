// Srovnání vysokého a nízkého detailu střech ze stejných kamer. Poziční argumenty filtrují předpony čtvrtí.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DISTRICT_VIEWS } from './lib/district-views.mjs';
import { arg, pos, shootViews } from './lib/fixed-views.mjs';
import { ROOF_VIEWS } from './lib/roof-views.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

// Tři kamery na každou sestavenou část (tools/roof-views.mjs); --kamery=puvodni vezme starší ručně vybrané pohledy.
const VIEWS = arg('kamery') === 'puvodni' ? DISTRICT_VIEWS : ROOF_VIEWS;

await shootViews({
  views: VIEWS,
  states: [
    { label: 'high', date: '2026-06-15', hour: 13 },
    { label: 'low', date: '2026-06-15', hour: 13 },
  ],
  out: 'test-results/roof-districts',
  metricsPath: 'test-results/roof-districts/metrics.json',
  only: pos.length ? pos : undefined,
  weather: 'clear',
  prepareView: async (page, _name, state) => {
    await page.evaluate((roofDetail) => {
      const g = window.game;
      g.setSettings({ ...g.settings, roofDetail });
    }, state.label);
    await waitForSim(page, 2, Math.max(30_000, (2) * 6000));
    await page.waitForFunction(() => {
      const w = window.game.world;
      return !w.iprQueue.size && !w.lodPending && !w.missingAround(window.game.player.pos.x, window.game.player.pos.z).missing;
    }, null, { timeout: 60000 });
  },
});

for (const [name] of VIEWS) {
  if (pos.length && !pos.some(prefix => name.startsWith(prefix))) continue;
  const hash = (level) => createHash('sha1').update(readFileSync(`test-results/roof-districts/${name}-${level}.jpg`)).digest('hex');
  const high = hash('high'), low = hash('low');
  console.log(`${name}: high ${high}, low ${low}`);
  if (high === low) throw new Error(`${name}: oba snímky jsou shodné`);
}
