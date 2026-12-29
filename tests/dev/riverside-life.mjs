// Jedna pevná kamera mezi Palackého mostem a Výtoní; --reference pro stejný pohled na main.
import assert from 'node:assert/strict';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { shootViews, pos } from './lib/fixed-views.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

await shootViews({
  views: [['rasinovo', ...toLatLon(-518, 1907), ...toLatLon(-516, 1940), .13, .4, 8.5]],
  out: pos[0] ?? 'test-results/riverside-life',
  states: [
    { date: '2026-07-18', hour: 13, label: 'sobota' },
    { date: '2026-07-19', hour: 16, label: 'nedele' },
    { date: '2026-01-10', hour: 13, label: 'zima' },
  ],
  async prepareView(page, name, state) {
    await waitForSim(page, 2, Math.max(30_000, (2) * 6000));
    if (process.argv.includes('--reference')) return;
    const r = await page.evaluate(() => {
      const g = window.game, life = g.embankments.life, p = g.player.pos;
      const known = window.__bankSeats ??= new Set();
      life.forEachSeat(p.x, p.z, 72, ({ seat }) => {
        known.add(seat.x + ":" + seat.z);
      });
      return { ...life.drawn, seated: g.seated.list.filter(s => known.has(s.x + ":" + s.z)).length };
    });
    console.log(state.label, r);
    assert.equal(r.stalls > 0, state.label === 'sobota');
    assert.equal(r.boats > 0, state.label !== 'zima');
    if (state.label === 'nedele') assert.ok(r.seated > 0, 'V letním odpoledni někdo sedí na hraně.');
    if (state.label === 'zima') assert.equal(r.seated, 0);
  },
});
