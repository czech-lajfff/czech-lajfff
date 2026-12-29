// Pevné pohledy na vysoký chór. --baseline vypne aserce modelu pro srovnávací snímky na main.
import assert from 'node:assert/strict';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { shootViews, pos } from './lib/fixed-views.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const target = toLatLon(167, 499.5);
const baseline = process.argv.includes('--baseline');
const views = [
  ['jungmannovo', ...toLatLon(57, 499), ...target, -0.30, 0],
  ['zahrada', ...toLatLon(152, 581), ...target, -0.30, 0],
  ['vaclavske', ...toLatLon(270, 477), ...target, -0.23, 0],
  ['petrin', 50.08362, 14.39572, ...target, 0.058, 0, 172],
  ['vitkov', 50.08834, 14.44949, ...target, 0.022, 0, 98],
  ['letna', 50.09467, 14.41487, ...target, 0.015, 0, 72],
];

await shootViews({
  views,
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }],
  out: pos[0] ?? 'test-results/panna-marie-snezna',
  only: pos.length > 1 ? pos.slice(1) : undefined,
  prepareView: async (page, name) => {
    const [, , , , , pitch, , fixedY] = views.find(([id]) => id === name);
    const near = fixedY === undefined;
    if (near) await page.evaluate((pitch) => {
      const g = window.game;
      const { x, z } = g.player.pos, yaw = g.rig.yaw, y = g.terrain.heightAt(x, z) + 1.65;
      // Sférická kamera s nulovou vzdáleností nemá směr. Tady je skutečný pohled z výšky očí.
      g.rig.update = () => {
        g.camera.position.set(x, y, z);
        g.camera.lookAt(x + Math.sin(yaw) * 10, y - Math.tan(pitch) * 10, z + Math.cos(yaw) * 10);
      };
    }, pitch);
    await waitForSim(page, 0.35, Math.max(30_000, (0.35) * 6000));
    if (baseline) return;
    if (near) await page.waitForFunction(() => {
      const l = window.game.landmarks;
      return l.sites.some((s) => s.name === 'Panna Maria Sněžná' && s.placed)
        && l.farProxies.get('pannaMarieSnezna')?.hidden;
    }, null, { timeout: 60_000 });
    const check = await page.evaluate((near) => {
      const { landmarks: l, camera, renderer, scene } = window.game;
      const proxy = l.farProxies.get('pannaMarieSnezna');
      const exact = l.batches.withLod.find((e) => {
        const [x, , z] = e.matrix.elements.slice(12);
        return Math.hypot(x - 166.8835, z - 499.5308) < 0.1;
      });
      const entry = near ? exact : (proxy?.hidden ? exact : proxy);
      if (!entry || entry.hidden) return null;
      const pos = entry.center.clone();
      pos.y = entry.matrix.elements[13] + (near ? 31 : 45);
      pos.project(camera);
      const inFrame = Math.abs(pos.x) < 1 && Math.abs(pos.y) < 1 && pos.z < 1;
      if (!inFrame) return { inFrame };
      // A/B v jednom okamžiku: podíl změněných pixelů nezkreslí pohyb chodců, denní doba ani stíny.
      const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      const cx = Math.round((pos.x + 1) * w / 2), cy = Math.round((pos.y + 1) * h / 2);
      const r = near ? 170 : 28;
      const x = Math.max(0, cx - r), y = Math.max(0, cy - r);
      const pw = Math.min(w, cx + r) - x, ph = Math.min(h, cy + r) - y;
      const sample = () => {
        renderer.render(scene, camera);
        const pixels = new Uint8Array(pw * ph * 4);
        gl.readPixels(x, y, pw, ph, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        const { calls, triangles } = renderer.info.render;
        return { pixels, calls, triangles };
      };
      const auto = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      try {
        const on = sample();
        l.batches.setVisible(entry, false);
        const off = sample();
        let pixels = 0;
        for (let i = 0; i < on.pixels.length; i += 4) {
          if (Math.abs(on.pixels[i] - off.pixels[i]) + Math.abs(on.pixels[i + 1] - off.pixels[i + 1])
            + Math.abs(on.pixels[i + 2] - off.pixels[i + 2]) > 25) pixels++;
        }
        return { level: entry.level, proxy: entry === proxy, inFrame, pixels,
          calls: on.calls - off.calls, tris: on.triangles - off.triangles };
      } finally {
        l.batches.setVisible(entry, true);
        renderer.shadowMap.autoUpdate = auto;
      }
    }, near);
    assert.ok(check?.inFrame, `${name}: hřeben má být v záběru (${JSON.stringify(check)})`);
    assert.ok(near ? check.level === 0 && !check.proxy : check.level >= (name === 'letna' ? 1 : 2) || check.proxy,
      `${name}: nesprávná úroveň modelu (${JSON.stringify(check)})`);
    console.log(`${name}: samotný model +${check.calls} draw, +${check.tris} tris, změněno ${check.pixels} px`);
    assert.ok(check.pixels > (name === 'zahrada' ? 5000 : near ? 20 : 8), `${name}: model v záběru zakrytý`);
    assert.ok(check.calls === 0 && check.tris <= 3000, `${name}: model překročil rozpočet`);
  },
});
