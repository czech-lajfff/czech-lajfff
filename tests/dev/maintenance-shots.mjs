// Pevný pohled na stanoviště na Masarykově nábřeží, se stejnou kamerou na main (--baseline) a na větvi.
// GAME_URL=… PW_GL=mesa xvfb-run -a node tests/dev/maintenance-shots.mjs VÝSTUP [--baseline]
import { shootViews, pos } from './lib/fixed-views.mjs';

const baseline = process.argv.includes('--baseline');
await shootViews({
  views: [['nabrezi', 50.07824, 14.41452, 50.07826, 14.41475, 0.19, 0, 10]],
  states: [{ label: 'meteni', date: '2026-06-15', hour: 8 }, { label: 'pluh', date: '2026-12-10', hour: 12, snow: 0.5 }],
  out: pos[0] ?? 'test-results/maintenance',
  settle: 1.5,
  prepareView: async (page, _name, state) => {
    await page.evaluate(async (label) => {
      const g = window.game;
      await g.roads.ready;
      g.roads.traffic.maxCars = 0;
      // Výška oka a azimut jsou stejné na obou revizích. Stanoviště je vpravo od osy ulice.
      const p = g.player.pos, y = g.collision.groundAt(p.x, p.z).y;
      g.rig.update = () => {
        g.camera.position.set(p.x - 10.3, y + 2.7, p.z - 5.0);
        g.camera.lookAt(p.x - 17.5, y + 0.85, p.z + 1.6);
      };
      if (label === 'pluh') g.city.weather.force('snow', 999, true);
      else g.city.weather.wet = 0.4;
    }, state.label);
    if (baseline) return;
    await page.evaluate((label) => {
      const g = window.game, m = g.roads.maintenance;
      if (m.work) m.finish('cancelled');
      m.offer = m.plan();
      if (!m.offer) throw Error('Snímek: trasa údržby není dostupná');
      m.start();
      if (m.work?.truck.maintenance !== (label === 'pluh' ? 'plough' : 'sweep')) throw Error('Snímek: nesprávný vůz');
    }, state.label);
  },
});
