// Stejné kamery na main i větvi; spečený snímek viz docs/visuals/brusleni.md.
import { pos, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  views: [
    ['vaclavske', 50.08286, 14.42563, 50.082577, 14.425821, 0.17, 0.01],
    ['letna', 50.09808, 14.41661, 50.09830, 14.4169718, 0.16, 0.01],
    ['letna-led', 50.09824, 14.41678, 50.09831, 14.41706, 0.3, 0.01],
    ['vaclavske-led', 50.08266, 14.42576, 50.08255, 14.42585, 0.3, 0.01],
  ],
  states: [{ label: 'zima', date: '2026-12-10', hour: 14.5 }, { label: 'vecer', date: '2026-12-10', hour: 17.5 }],
  out: pos[0] ?? 'test-results/brusleni',
  settle: 1.5,
  prepareView: (page) => page.evaluate(() => {
    const g = window.game, w = g.city.weather;
    Object.defineProperty(w, 'temp', { configurable: true, get: () => -3, set: () => {} });
    const { x, z } = g.player.pos, y = g.terrain.heightAt(x, z) + 4.2;
    const { yaw, pitch } = g.rig;
    g.rig.update = () => {
      g.camera.position.set(x, y, z);
      g.camera.lookAt(x + Math.sin(yaw) * 10, y - Math.tan(pitch) * 10, z + Math.cos(yaw) * 10);
    };
  }),
});
