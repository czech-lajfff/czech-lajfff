// Pevné pohledy na kupoli z Karlova mostu a na průčelí z Křižovnického náměstí.
// GAME_URL=… node tests/dev/krizovnici-shots.mjs [adresář] [--baseline]
import assert from 'node:assert/strict';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { pos, shootViews } from './lib/fixed-views.mjs';

const target = toLatLon(-501.3, 120.1);
const views = [
  ['most', ...toLatLon(-587, 140), ...target, -0.23, 0.6, 6.8],
  ['namesti', ...toLatLon(-519, 160), ...toLatLon(-502, 125), -0.43, 0.6, 7.1],
];
await shootViews({
  views, out: pos[0] ?? 'test-results/krizovnici', cols: 2,
  states: [{ label: 'den', date: '2026-06-15', hour: 15 }, { label: 'noc', date: '2026-06-15', hour: 23 }],
  prepareView: process.argv.includes('--baseline') ? undefined : async (page) => {
    await page.waitForFunction(() => {
      const l = window.game?.landmarks;
      return l?.sites.some((s) => s.name === 'Kostel svatého Františka z Assisi' && s.placed)
        && l.farProxies.get('krizovnici')?.hidden; // po doběhnutí prolnutí
    }, null, { timeout: 60_000 });
    const data = await page.evaluate(() => {
      const g = window.game;
      const ray = (start, end) => {
        const c = Math.cos(0.266), s = Math.sin(0.266);
        const x = -499.96 - start*s, z = 115.36 + start*c;
        return g.collision.rayDistance(x, z, -499.96 - end*s, 115.36 + end*c, g.collision.groundAt(x, z).y + 1);
      };
      return { door: ray(20, 15), square: ray(23, 19.3) };
    });
    assert.ok(data.door > 2.8 && data.door < 3.2, 'kolize na líci průčelí');
    assert.ok(data.square > 3.6, 'chodník před průčelím zůstává volný');
  },
});
