// A/B dlaždice −1/3 (Praha 2, oddíl p2-06) přes sdílenou knihovnu: ulice, dálka, pohled
// z letadla, hranice dlaždice, chůze přes hranici x = 0 a noc. Skutečný průlet letadlem,
// vstup do obchodu a výpadky s chybami konzole kontroluje tests/dev/ipr-n06.mjs.
import assert from 'node:assert/strict';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { T } from '../lib/browser.mjs';

const arg = (key, fallback) => process.argv.find(value => value.startsWith(`--${key}=`))?.slice(key.length + 3) ?? fallback;
const out = arg('out', 'test-results/p2-n06');

await checkIprBuildingBatch({
  label: 'p2-n06',
  tile: [-1, 3],
  previous: [],
  views: [
    ['den', [-280, null, 1780], [-250, 18, 1730]],
    ['dalky', [700, 90, 1750], [-250, 20, 1750]],
    // Kamera letadla ve 320 m nad dlaždicí.
    ['letadlo', [-250, 320, 1750], [-250, 0, 1750]],
    ['hranice', [-15, null, 1940], [15, 15, 1915]],
  ],
  // Volný pěší koridor přes hranici x = 0, nalezený tests/dev/ipr-n06.mjs (hranice.json).
  routes: [[[-12, 1514], [12, 1514]]],
  inspect: async (page, { active }) => {
    await page.evaluate(async () => {
      window.game.time.seconds = 22 * 3600;
      await window.game.waitSim(.35);
    });
    await page.waitForFunction(() => window.game.buildings.night.value > .7, null, { timeout: 60_000 * T });
    assert.ok(await page.evaluate(() => window.game.buildings.night.value > .7), 'Noční světla se nepřepnula.');
    if (active) await page.screenshot({ path: `${out}/noc.jpg`, type: 'jpeg', quality: 87, timeout: 60_000 * T });
    return { nocniSvetla: await page.evaluate(() => window.game.buildings.night.value) };
  },
});
