import { pos, shootViews } from './lib/fixed-views.mjs';

// Absolutní výška nad hladinou: ve dvojici záběrů na panel a kancelář
// zůstává oko v dosahu střešního detailu. Panoramata kontrolují jeho vypnutí.
await shootViews({
  out: pos[0] ?? 'test-results/ploche-strechy',
  states: [{ label: 'poledne', date: '2026-06-15', hour: 12 }],
  views: [
    ['pankrac', 50.05155, 14.43554, 50.051695, 14.435720, 0.53, 0.08, 128],
    ['karlin', 50.09222, 14.43858, 50.092378, 14.438803, 0.51, 0.08, 41],
    ['letna', 50.09393, 14.41625, 50.09293, 14.4167, 0.14, 0.08, 82],
    ['petrin', 50.0838, 14.3953, 50.08425, 14.3965, 0.13, 0.08, 145],
  ],
  async prepareView(page, name) {
    if (process.env.ROOF_BASELINE || !['pankrac', 'karlin'].includes(name)) return;
    await page.waitForFunction(() => {
      const m = window.game.buildings.group.getObjectByName('ploche-strechy');
      return m?.visible && m.count > 0 && m.count <= 128 && !m.castShadow;
    }, null, { timeout: 20000 });
  },
});
