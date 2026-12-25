// Pevné letní a zimní záběry kontroly nad stejným vzorkem počasí a dvěma referenčními místy.
import assert from 'node:assert/strict';
import { checkRenderer, T } from '../lib/browser.mjs';
import { arg, shootViews } from './lib/fixed-views.mjs';

const reference = process.argv.includes('--reference');
const views = [
  ['karlovo', 50.0753, 14.41939, 50.07550, 14.41961, 0.02, 0.55],
  ['jecna', 50.075635, 14.42326, 50.075655, 14.42280, 0.06, 0.55],
];
const states = [
  { label: 'leto', date: '2026-06-26', hour: 14 },
  { label: 'zima', date: '2026-12-26', hour: 14 },
];
let initialized = false;
await shootViews({
  views, states, out: arg('out', `test-results/summer-heat/${reference ? 'main' : 'pilot'}`), cols: 2,
  async prepareView(page, name, state) {
    if (!initialized) {
      await checkRenderer(page);
      initialized = true;
    }
    await page.evaluate(() => {
      // Stejná teplota vzduchu i na zimní kameře. Sezónní rozhodnutí patří kalendáři.
      const g = window.game;
      g.city.weather.climateTemp = () => 29;
      g.lastMinute = -1; // obnov i údaj na HUD při zastavených hodinách
      document.querySelectorAll('#hud-top-left > div, #hud-weather').forEach(el => { el.style.visibility = 'visible'; });
    });
    const text = name === 'karlovo' ? 'chladnější v zeleni' : 'teplejší na ulici';
    const visible = !reference && state.label === 'leto';
    await page.waitForFunction(({ reference, visible, text }) => {
      const row = document.querySelector('#hud-summer-surface');
      const g = window.game, p = g.player.pos;
      return g.city.weather.temp === 29 && document.querySelector('#hud-weather').textContent.includes('29 °C')
        && g.world.isAreaLoaded(p.x, p.z, 450) && g.world.pendingApply === 0
        && g.world.lodDone && !g.terrain.uploading
        && (reference ? !row : row?.hidden === !visible && (visible ? row.textContent.includes(text) : row.textContent === ''));
    }, { reference, visible, text }, { timeout: 55_000 * T });
    const measured = await page.evaluate(() => {
      const g = window.game, p = g.player.pos, r = g.renderer;
      const moving = [g.people.mesh, g.peds.view.umbrellas, g.roads.traffic.view.group, g.transitSys.group, g.vehicles.group,
        g.city.geese.mesh, g.city.pigeons.mesh, g.city.skyBirds.mesh];
      const visibility = moving.map(object => object.visible);
      const auto = r.shadowMap.autoUpdate;
      try {
        moving.forEach(object => { object.visible = false; });
        r.shadowMap.autoUpdate = false;
        r.render(g.scene, g.camera);
        return { calls: r.info.render.calls, triangles: r.info.render.triangles,
          terrain: g.terrain.heightAt(p.x, p.z), weather: document.querySelector('#hud-weather').textContent };
      } finally {
        moving.forEach((object, i) => { object.visible = visibility[i]; });
        r.shadowMap.autoUpdate = auto;
      }
    });
    assert.match(measured.weather, /29 °C/);
    console.log(`KONTROLA ${name} ${state.label} ${JSON.stringify(measured)} – ${visible ? text : 'bez popisku'}`);
  },
});
