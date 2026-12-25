// GAME_URL=http://localhost:4173/prague-life/ node tests/dev/kampa-mill-wheel.mjs [adresář]
// Přidej ?multidraw=0 do GAME_URL pro kontrolu náhrady WEBGL_multi_draw.
import assert from 'node:assert/strict';
import { pos, shootViews } from './lib/fixed-views.mjs';

const out = pos[0] ?? 'test-results/kampa-kolo';

await shootViews({
  views: [['kampa-kolo', 50.086155, 14.407705, 50.0862363, 14.4075823, .025, .02]],
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }, { label: 'noc', date: '2026-06-15', hour: 23 }],
  out,
  metricsPath: out + '/metrics.json',
  diagnosticsPath: out + '/diagnostics.json',
  async prepareView(page, _name, state) {
    const data = await page.evaluate(async (hour) => {
      const g = window.game, { group, batches } = g.landmarks;
      const wheel = group.getObjectByName('kampa-mill-wheel');
      const entry = batches.withLod.find(e => e.parts.has('mill-wheel'));
      if (!wheel || !entry) throw Error('Kolo chybí v dávce památek');
      const point = g.player.pos.clone();
      const water = g.terrain.waterLevelAt(wheel.position.x, wheel.position.z);
      g.rig.update = () => {
        g.camera.position.set(point.x, water + 4.65, point.z);
        g.camera.lookAt(wheel.position.x, water + 3.8, wheel.position.z);
      };
      g.rig.update();
      await g.waitSim(1);
      if (hour >= 22) {
        const lamps = g.city.lamps;
        lamps.light.invalidate();
        for (let i = 0; i < 2; i++) lamps.updateLight(g.renderer, g.camera.position, true, Infinity, g.fires.light);
      }
      const r = g.renderer;
      const measure = (show) => {
        batches.setVisible(entry, show);
        r.shadowMap.needsUpdate = true;
        r.render(g.scene, g.camera);
        const { calls, triangles } = r.info.render;
        const { calls: shadow, triangles: shadowTriangles } = g.shadowRender;
        return { calls, triangles: triangles - shadowTriangles, shadow };
      };
      const off = measure(false), on = measure(true);
      const { x, y, z } = wheel.position;
      return {
        fallback: g.multiDrawFallback.active,
        on, off, position: [x, y, z],
        onFoot: g.collision.resolve(x + .9, z, .35, water).hit,
        byBoat: g.collision.hitsBridgeNavigation(x, z + 4.2, .5, water, 2),
      };
    }, state.hour);
    console.log(JSON.stringify({ state: state.label, ...data }));
    assert.equal(data.on.calls - data.off.calls, 0, 'počet draw callů včetně stínů');
    assert.equal(data.on.shadow - data.off.shadow, 0, 'počet stínových draw callů');
    const triangles = data.on.triangles - data.off.triangles;
    assert.ok(triangles > 0 && triangles <= 1500, 'počet trojúhelníků kola v hlavním průchodu');
    assert.ok(data.onFoot && data.byBoat, 'kolize kola na souši a ve vodě');
  },
});
