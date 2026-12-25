// A/B stejné kamery, prosincové dopoledne u mola a pohled z horní paluby.
// Na main přidej --baseline, první argument je adresář snímků.
import { shootViews, pos } from './lib/fixed-views.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { checkRenderer } from '../lib/browser.mjs';

const baseline = process.argv.includes('--baseline');
const view = (name, x, z, tx, tz, pitch, eye) =>
  [name, ...toLatLon(x, z), ...toLatLon(tx, tz), pitch, .1, eye];

await shootViews({
  views: [
    view('molo', -335, -472, -380, -488, .08, 7.15),
    view('paluba', -660.068286, .622489, -708.5, 122.35, .15, 4.93),
  ],
  states: [{ label: 'prosinec', date: '2026-12-11', hour: (10 * 60 + 58) / 60 }],
  out: pos[0] ?? 'test-results/sightseeing-shots', settle: .7,
  async prepareView(page, name) {
    if (name === 'molo') await checkRenderer(page);
    if (!baseline && name === 'paluba') await page.evaluate(() => {
      const ride = window.game.transitSys.cruises.sightseeing;
      ride.update = () => { ride.progress = .33; };
    });
  },
});
