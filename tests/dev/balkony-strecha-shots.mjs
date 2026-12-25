// Jediný pevný pohled na strojovnu, atiku a lodžie téhož domu (Pankrác, OSM 49733210).
import { toLatLon } from '../../tools/lib/proj.mjs';
import { pos, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  out: pos[0] ?? 'test-results/balkony-strecha',
  states: [{ label: 'poledne', date: '2026-06-15', hour: 12 }],
  views: [['pankrac', ...toLatLon(1055, 4008), ...toLatLon(1032, 3983), 0.44, 0.08, 127]],
  async prepareView(page) {
    await page.waitForFunction(() => {
      const m = window.game.buildings.group.getObjectByName('ploche-strechy');
      return m?.visible && m.count > 0 && !m.castShadow;
    });
  },
});
