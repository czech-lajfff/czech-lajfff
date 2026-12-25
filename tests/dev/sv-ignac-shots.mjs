// Pevný čas a pohledy na sv. Ignáce. --baseline: stejné záběry na main, bez požadavku na vlastní model.
import assert from 'node:assert/strict';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { pos, shootViews } from './lib/fixed-views.mjs';

const baseline = process.argv.includes('--baseline');
const church = toLatLon(-38, 1337);
const tower = toLatLon(14.35, 1333.85);
const views = [
  ['petrin', 50.08378, 14.39524, ...tower, 0.065, 0.2, 178],
  ['vysehrad', 50.06553, 14.41845, ...tower, -0.006, 0.2, 49],
  ['karlovo', ...toLatLon(-82, 1320), ...church, -0.34, 0.2],
  ['jecna', ...toLatLon(-57, 1301), ...toLatLon(-13, 1338), -0.32, 0.2],
];

await shootViews({
  views, out: pos[0] ?? 'test-results/sv-ignac', only: pos[1]?.split(','),
  states: [{ label: 'den', date: '2026-06-15', hour: 15 }],
  setupPage(page) { page.setDefaultTimeout(90_000); },
  async prepareView(page, name) {
    const distant = name === 'petrin' || name === 'vysehrad';
    await page.evaluate(({ distant }) => {
      const g = window.game;
      g.settings.fov = g.camera.fov = distant ? 18 : 58;
      g.camera.updateProjectionMatrix();
    }, { distant });
    await page.waitForFunction(() => window.game.world.stats.farMs > 0 && window.game.world.pendingApply === 0);
    if (baseline) return;
    if (distant) {
      const state = await page.evaluate(() => {
        const g = window.game, e = g.landmarks.farProxies.get('svIgnac');
        if (!e || e.hidden) return null;
        const world = e.center.clone().set(14.35, e.matrix.elements[13] + 40, 1333.85);
        const point = world.clone().project(g.camera);
        const r = g.renderer, gl = r.getContext(), { width, height } = r.domElement;
        const x = Math.round((point.x * 0.5 + 0.5) * width);
        const y = Math.round((point.y * 0.5 + 0.5) * height);
        // Výřez jen kolem báně a lucerny (nad hřebenem lodi), ne kolem celého kostela.
        const pxPerMetre = height / (2 * Math.tan(g.camera.fov * Math.PI / 360) * world.distanceTo(g.camera.position));
        const rx = Math.ceil(5.5 * pxPerMetre), ry = Math.ceil(5.5 * pxPerMetre);
        if (x < rx || x >= width - rx || y < ry || y >= height - ry || point.z >= 1) return null;
        const read = () => {
          r.render(g.scene, g.camera);
          const pixels = new Uint8Array(4 * rx * 2 * ry * 2);
          gl.readPixels(x - rx, y - ry, 2 * rx, 2 * ry, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          return pixels;
        };
        const before = read();
        g.landmarks.batches.setVisible(e, false);
        const after = read();
        g.landmarks.batches.setVisible(e, true);
        let changed = 0;
        for (let i = 0; i < before.length; i += 4) {
          if (Math.abs(before[i] - after[i]) + Math.abs(before[i + 1] - after[i + 1]) + Math.abs(before[i + 2] - after[i + 2]) > 30) changed++;
        }
        return changed;
      });
      assert.ok(state > 10, `${name}: věž zástupce nezměnila panoráma (${state} px)`);
      console.log(`✓ ${name}: věž v panoramatu (${state} px)`);
    } else {
      await page.waitForFunction(() => {
        const l = window.game.landmarks;
        return l.farProxies.get('svIgnac')?.hidden && Number.isFinite(l.towerOrigin('svIgnac'));
      });
      const delta = await page.evaluate(() => {
        const g = window.game, l = g.landmarks, { batches } = l;
        const pos = l.farProxies.get('svIgnac').matrix.elements;
        const e = batches.withLod.find(({ matrix }) => matrix.elements[12] === pos[12] && matrix.elements[14] === pos[14]);
        if (!e || e.hidden || e.level !== 0 || !e.slots.every(({ inst }) =>
          inst.every((item) => !item || /^landmarks:(matte|semi|metal)$/.test(item.batch.mesh.name)))) return null;
        const r = g.renderer, sm = r.shadowMap, renderShadow = sm.render, auto = sm.autoUpdate;
        let shadowCalls = 0, shadowTris = 0;
        sm.autoUpdate = true;
        sm.render = function (...args) {
          const info = r.info.render, calls = info.calls, tris = info.triangles;
          renderShadow.apply(this, args);
          shadowCalls = info.calls - calls;
          shadowTris = info.triangles - tris;
        };
        const sample = () => {
          r.render(g.scene, g.camera);
          return [r.info.render.calls, r.info.render.triangles, shadowCalls, shadowTris];
        };
        try {
          const withModel = sample();
          batches.setVisible(e, false);
          const withoutModel = sample();
          return withModel.map((v, i) => v - withoutModel[i]);
        } finally {
          batches.setVisible(e, true);
          sm.render = renderShadow;
          sm.autoUpdate = auto;
        }
      });
      assert.ok(delta && delta[1] > 0 && delta[1] <= 3000,
        `${name}: nečekaná cena modelu ${delta}`);
      console.log(`✓ ${name}: přesný model nahradil zástupce; přírůstek draw/tris ${delta.slice(0, 2).join('/')}, stín ${delta.slice(2).join('/')}`);
    }
  },
});
