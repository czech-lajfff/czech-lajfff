// GAME_URL=http://localhost:5173/ node tests/dev/mlyn-shots.mjs [adresář]
import { writeFileSync } from 'node:fs';
import { installDrawLayers } from '../lib/draw-layers.mjs';
import { pos, shootViews } from './lib/fixed-views.mjs';
import { toLatLon, toLocal } from '../../tools/lib/proj.mjs';

const out = pos[0] ?? 'test-results/zahozeny-mlyn';
const mill = ['velkoprevorsky-mlyn', 50.086155, 14.407705, 50.0862363, 14.4075823, .025, .02];
// Oko a bod na průčelí v lokálních metrech. Výška oka se měří od země pod kamerou.
const angles = [
  ['rudolfova-stola', -142.1, -1905.0, -131.5, -1909.4, 2.7, 3.9],
  ['objekt-49338401', 1571.36, -2122.19, 1595.35, -2121.35, 2.15, 2.37],
  ['hlubocepy-49795364', -1751.2, 2492.0, -1751.2, 2473.8, 2.7, 2.8],
  ['objekt-179555773', 2140.15, 2767.82, 2150.35, 2746.10, 3.8, 5.56],
  ['vokovice-25552024', -2236.2, -2573.8, -2237.0, -2588.8, 3.6, 5.6],
];
const views = [mill, ...angles.map(([name, x, z, tx, tz]) => [
  name, ...toLatLon(x, z), ...toLatLon(tx, tz), 0, .02,
])];
const millTarget = toLocal(mill[3], mill[4]);
const layers = [];
await shootViews({
  views,
  states: [{ label: 'den', date: '2026-06-15', hour: 13 }, { label: 'noc', date: '2026-06-15', hour: 23 }],
  out,
  only: process.env.MILL_ONLY?.split(','),
  metricsPath: out + '/metrics.json',
  diagnosticsPath: out + '/diagnostics.json',
  async prepareView(page, name, state) {
    if (!layers.length) await page.evaluate(installDrawLayers);
    const calls = await page.evaluate(async ({ angle, hour, millTarget }) => {
      const g = window.game;
      const p = g.player.pos.clone();
      const [, , , tx, tz, height, focus] = angle ?? [];
      const target = angle ? { x: tx, z: tz } : { x: millTarget[0], z: millTarget[1] };
      const water = g.terrain.waterLevelAt(...millTarget);
      const eyeY = height ? g.terrain.heightAt(p.x, p.z) + height : water + 4.65;
      const targetY = height ? g.terrain.heightAt(target.x, target.z) + focus : water + 3.8;
      g.rig.update = () => {
        g.camera.position.set(p.x, eyeY, p.z);
        g.camera.lookAt(target.x, targetY, target.z);
      };
      g.rig.update();
      await g.waitSim(1);
      if (hour >= 22) {
        const lamps = g.city.lamps;
        lamps.light.invalidate();
        for (let i = 0; i < 2; i++) lamps.updateLight(g.renderer, g.camera.position, true, Infinity, g.fires.light);
      }
      const r = g.renderer, auto = r.shadowMap.autoUpdate;
      r.shadowMap.autoUpdate = false;
      r.render(g.scene, g.camera);
      r.shadowMap.autoUpdate = auto;
      return Object.fromEntries(['buildings', 'bridges.group', 'water'].map(layer => [
        layer, window.__drawLayers[layer]?.[0] ?? 0,
      ]));
    }, { angle: angles.find(a => a[0] === name), hour: state.hour, millTarget });
    layers.push({ name, state: state.label, calls });
  },
});
writeFileSync(out + '/layers.json', JSON.stringify(layers, null, 2) + '\n');
