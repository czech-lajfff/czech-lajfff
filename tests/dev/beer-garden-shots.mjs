// Stejné letní kamery pro snímky main/větev; třetí volitelný pohled změří Letenskou pláň.
import assert from 'node:assert/strict';
import { pos, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  views: [
    ['letna', 50.096045, 14.425524, 50.09618, 14.42537, 0.18, 0.04],
    ['riegrovy', 50.080383, 14.44264, 50.08028, 14.44292, 0.14, 0.04],
    ['plan', 50.09670, 14.41585, 50.09618, 14.42530, 0.08, 0.04],
  ],
  states: [{ label: 'leto', date: '2026-06-15', hour: 19 }],
  out: pos[0] ?? 'test-results/pivni-zahradky',
  only: pos[1]?.split(','),
  settle: 1.8,
  async prepareView(page, name) {
    if (name !== 'plan') return;
    const visible = await page.evaluate(async () => {
      const g = window.game, cam = g.camera.position, pl = g.player.pos;
      await g.waitSim(0.6);
      let pieces = 0, seats = 0;
      g.beerGardens?.collect(cam.x, cam.z, 15, () => pieces++);
      g.beerGardens?.forEachSeat(pl.x, pl.z, 72, () => seats++);
      // Dva rendery téhož snímku. Pohyb aut a lidí jinak rozkolísá A/B mezi dvěma načteními hry.
      const source = g.beerGardens, renderer = g.renderer;
      let delta = 0;
      if (source) {
        const collect = source.collect, shadow = renderer.shadowMap.autoUpdate;
        const calls = () => { renderer.render(g.scene, g.camera); return renderer.info.render.calls; };
        renderer.shadowMap.autoUpdate = false;
        try {
          const enabled = calls();
          source.collect = () => {};
          source.dirty = true;
          g.furniture.update(true);
          delta = enabled - calls();
        } finally {
          source.collect = collect;
          source.dirty = true;
          g.furniture.update(true);
          renderer.shadowMap.autoUpdate = shadow;
        }
      }
      return { pieces, seats, delta };
    });
    assert.deepEqual(visible, { pieces: 0, seats: 0, delta: 0 }, 'z Letenské pláně se zahrádka nepřidává do dávky');
    console.log('Letenská pláň: párový snímek se zdrojem a bez zdroje, rozdíl', visible.delta, 'draw callů');
  },
});
