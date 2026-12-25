// Kamery 02, 05 a 09 z nočního auditu #415. Spustit na obou serverech s různou výstupní složkou:
// GAME_URL=http://localhost:5294/ PW_GL=mesa xvfb-run -a -s "-screen 0 1400x900x24" \
//   node tests/dev/audit-noc-opravy.mjs test-results/audit-noc-opravy (pro main přidat --baseline=1)
import { arg, pos, shootViews } from './lib/fixed-views.mjs';
import { checkRenderer } from '../lib/browser.mjs';
import assert from 'node:assert/strict';

/** Změří skutečný shader hry nad jednou lucernou bez proměnlivého pozadí. */
async function checkHalo(page) {
  const values = await page.evaluate(async () => {
    const T = await import('/node_modules/.vite/deps/three.js');
    const g = window.game, r = g.renderer, source = g.city.lamps.glow;
    const geo = source.geometry.clone(), mat = source.material.clone();
    const scene = new T.Scene();
    scene.background = new T.Color(0);
    const cam = new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 200);
    const target = new T.WebGLRenderTarget(128, 128), restore = r.getRenderTarget();
    const mesh = new T.Mesh(geo, mat);
    const wall = new T.Mesh(new T.PlaneGeometry(4, 4), new T.MeshBasicMaterial({ color: 0 }));
    geo.instanceCount = 1;
    geo.getAttribute('iBase').setXYZ(0, 0, 0, 0);
    geo.getAttribute('iHead').setXYZ(0, 0, 4, 0);
    geo.getAttribute('iPar').setXYZ(0, 0, 0.55, 1);
    geo.getAttribute('iCol').setXYZ(0, 1, 0.68, 0.32);
    mat.fog = false;
    mat.uniforms.fogNear.value = 199;
    mat.uniforms.fogFar.value = 200;
    mat.uniforms.uWet.value = 0;
    mesh.frustumCulled = false;
    wall.position.set(0, 4, 1);
    scene.add(mesh, wall);
    const sample = (d, on, blocked) => {
      cam.position.set(0, 4, d);
      cam.lookAt(0, 4, 0);
      wall.visible = blocked;
      mat.uniforms.uOn.value = on;
      r.render(scene, cam);
      const px = new Uint8Array(4), x = 0.8 * 0.55 * (1 + d / 180);
      r.readRenderTargetPixels(target, Math.floor(64 + x * 32), 64, 1, 1, px);
      return px[0];
    };
    try {
      r.setRenderTarget(target);
      return { near: sample(16, 1, false), far: sample(150, 1, false), off: sample(16, 0, false), blocked: sample(16, 1, true) };
    } finally {
      r.setRenderTarget(restore);
      target.dispose(); geo.dispose(); mat.dispose(); wall.geometry.dispose(); wall.material.dispose();
    }
  });
  assert.ok(values.near > 40 && values.far < 8, `Závoj má být čitelný jen zblízka: ${JSON.stringify(values)}`);
  assert.equal(values.off, 0, 'Vypnutá lucerna nemá závoj.');
  assert.equal(values.blocked, 0, 'Závoj neprochází zdí.');
  console.log(`✓ shader lucerny (červený kanál 0–255): ${JSON.stringify(values)}`);
}

await shootViews({
  out: pos[0] ?? 'test-results/audit-noc-opravy',
  only: pos[1]?.split(','),
  cols: 2,
  states: [{ label: 'noc', date: '2026-12-15', hour: 23, wet: 0, snow: 0 }],
  views: [
    ['02-karluv-most', 50.08643, 14.41193, 50.08722, 14.4068, 0.08, 0.4],
    ['05-vaclavske', 50.0821, 14.42625, 50.079, 14.4309, 0.03, 0.4],
    ['09-andel', 50.0716932, 14.4041800, 50.071972, 14.4036225, 0.06, 0.4],
  ],
  async prepareView(page, name) {
    if (name.startsWith('02')) {
      await checkRenderer(page);
      if (arg('baseline', '0') !== '1') await checkHalo(page);
    }
    // Odlehlý LOD a lampy už musí být načtené; bez maskování chyby timeoutem.
    await page.waitForFunction(() => {
      const g = window.game, p = g.player.pos;
      return g.world.stats.farMs > 0 && g.world.isAreaLoaded(p.x, p.z, 450) &&
        g.world.pendingApply === 0 && g.city.lamps.pending === 0 && g.city.lamps.stats.glow > 0;
    }, null, { timeout: 120_000 });
  },
});
