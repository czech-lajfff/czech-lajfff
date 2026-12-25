// Vzorek nových střech v dlaždici 1/4: den, noc, blízko, dálka, průlet, hranice, chůze a vstup.
import assert from 'node:assert/strict';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { T } from '../lib/browser.mjs';

const arg = (key, fallback) => process.argv.find(value => value.startsWith(`--${key}=`))?.slice(key.length + 3) ?? fallback;
const out = arg('out', 'test-results/p2-n08');

await checkIprBuildingBatch({
  label: 'p2-n08',
  tile: [1, 4],
  previous: [],
  views: [
    ['den', [542, null, 2390], [558, 15, 2387]],
    ['strechy', [558, 55, 2387], [558, 8, 2387]],
    ['dalky', [1250, 180, 2240], [560, 14, 2387]],
    // Stejné místo jako tests/dev/p2-n08-flight.mjs (150 m nad terénem), pro A/B přírůstku při průletu.
    ['prulet', [750, 163, 2250], [750, 10, 2450]],
    ['hranice', [994, 50, 2415], [1008, 10, 2415]],
  ],
  routes: [[[994, 2415], [1006, 2415]]],
  entrances: [
    { osm: 2407656724, type: 'pub' },
    { osm: 3372830201, type: 'restaurant' },
    { osm: 3391113979, type: 'shop' },
  ],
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
