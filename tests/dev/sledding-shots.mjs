// Stejné pevné pohledy na main (--baseline) a na větvi. Dva vršky svahů v poledne.
import { toLatLon } from '../../tools/lib/proj.mjs';
import { shootViews, arg } from './lib/fixed-views.mjs';

const views = [
  ['petrin', ...toLatLon(-1436, 464), ...toLatLon(-1435, 464.15), 0.16, 2.5],
  ['vitkov', ...toLatLon(2273, -140), ...toLatLon(2273.35, -139.06), 0.16, 2.5],
];
await shootViews({
  views, states: [{ label: 'zima', date: '2026-01-16', hour: 12, snow: 0.75 }],
  weather: 'cloudy', out: arg('out', 'test-results/sledding'),
  async prepareView(page, name) {
    await page.evaluate(async (side) => {
      const g = window.game, { x, y, z } = g.player.pos, yaw = g.player.heading;
      const ex = x + Math.cos(yaw) * side * 2.25 + 2.45 * Math.sin(yaw);
      const ez = z - Math.sin(yaw) * side * 2.25 + 2.45 * Math.cos(yaw);
      g.rig.update = () => {
        g.camera.position.set(ex, y + 0.95, ez);
        g.camera.lookAt(x, y + 0.73, z);
      };
      await g.waitSim(0.3);
    }, name === 'petrin' ? 1 : -1);
    if (process.argv.includes('--baseline')) return;
    await page.evaluate(async () => {
      const g = window.game;
      g.input.setVirtual('KeyS', 1);
      g.input.press('KeyE');
      await g.waitSim(0.35);
      if (!g.sledding.motion) throw new Error('Nástup na sáně se nepodařil');
      if (g.sledding.motion.phase !== 'stopped') throw new Error('Brzda sáně neudržela');
      g.input.setVirtual('KeyS', 0);
    });
  },
});
