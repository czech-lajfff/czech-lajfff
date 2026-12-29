// Audit III (#209): zimní poledne v Real life mode. Inspirováno lib/fixed-views.mjs,
// ale bez setDate/seconds: aplikace čte skutečnou pražskou časovou zónu z hodin prohlížeče.
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { toLocal, BBOX } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

// ID, poloha očí (lat/lon), azimut od severu (°), sklon dolů (°), výška nad terénem (m).
const views = [
  ['01-dlouha', 50.09057, 14.42576, 254, -7, 1.7],
  ['02-hastalske', 50.091436, 14.424658, 292.5, -4, 1.7],
  ['03-betlemske', 50.084194, 14.417861, 265, -5, 1.7],
  ['04-parizska', 50.088750, 14.419778, 340, -5, 1.7],
  ['05-vratislavova', 50.066181, 14.418625, 122, -6, 1.7],
  ['06-rasinovo', 50.064705, 14.415449, 90, -10, 1.7],
  ['07-krymska', 50.070778, 14.450722, 340, -5, 1.7],
  ['08-vitezne', 50.100056, 14.395556, 345, 0, 1.7],
  ['09-palmovka', 50.104861, 14.477250, 275, 0, 1.7],
  ['10-petrin', 50.085731, 14.402636, 20, 5, 2.2],
  ['11-vitkov', 50.087917, 14.446198, 315, 10, 2.0],
  ['12-riegrovy', 50.079714, 14.440258, 292.5, 2, 1.7],
];
const [out = 'test-results/audit-3', filter = ''] = process.argv.slice(2);
const active = filter ? views.filter(([id]) => filter.split(',').includes(id.slice(0, 2))) : views;
if (!active.length) throw new Error('Filtr nevybral žádné stanoviště.');
mkdirSync(out, { recursive: true });

const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  // Datum auditu (11. 12. 2026), fixováno na 12:00 SEČ nezávisle na hodinách hostitele.
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00+01:00'));
  const url = gameUrl({ title: true });
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 60000 * T });
  if (await page.locator('#title-modes').isHidden()) await page.click('[aria-controls="title-modes"]');
  await page.click('[data-mode="real-life"]');
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 30000 * T });
  await page.evaluate(() => {
    const g = window.game;
    g.hud.notify = () => {};
    document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
    g.city.weather.force('clear', 999, true);
    g.city.weather.snowCover = g.city.weather.wet = 0;
  });

  for (const [id, lat, lon, azimuth, pitch, height] of active) {
    if (lat < BBOX.south || lat > BBOX.north || lon < BBOX.west || lon > BBOX.east) {
      throw new Error(`${id}: stanoviště mimo výřez Prahy`);
    }
    await page.evaluate(([x, z, azimuth, pitch, height]) => {
      const g = window.game;
      const yaw = (180 - azimuth) * Math.PI / 180;
      g.player.spawn(x, z, yaw);
      g.player.avatar.root.visible = false;
      g.rig.yaw = yaw;
      g.rig.update = () => {
        const eyeY = g.terrain.heightAt(x, z) + height;
        g.camera.position.set(x, eyeY, z);
        g.camera.lookAt(x + Math.sin(yaw) * 10, eyeY - Math.tan(pitch * Math.PI / 180) * 10, z + Math.cos(yaw) * 10);
      };
    }, [...toLocal(lat, lon), azimuth, pitch, height]);
    await page.waitForFunction(() => {
      const g = window.game, p = g.camera.position;
      const { missing, total } = g.world.missingAround(p.x, p.z);
      return total && !missing && !g.world.pendingApply && g.world.lodDone && !g.terrain.uploading && !g.detail.busy;
    }, null, { timeout: 60000 * T });
    await waitForSim(page, 8, Math.max(30_000, (8) * 6000));
    await page.screenshot({ path: `${out}/${id}.jpg`, type: 'jpeg', quality: 87 });
    const sample = await page.evaluate(() => {
      const g = window.game, r = g.renderer, auto = r.shadowMap.autoUpdate;
      const { live, today, hour } = g.time;
      if (!live || today.y !== 2026 || today.m !== 12 || today.d !== 11 || hour !== 12) {
        throw new Error('Herní hodiny nejsou v živém režimu dne auditu.');
      }
      r.shadowMap.autoUpdate = false;
      r.info.autoReset = true;
      r.render(g.scene, g.camera);
      const { calls, triangles } = r.info.render;
      r.shadowMap.autoUpdate = auto;
      return { calls, triangles, fogFar: Math.round(g.scene.fog.far), eyeY: g.camera.position.y.toFixed(1) };
    });
    console.log(id, sample);
  }
  if (errors.length) throw new Error(`Chyby v konzoli:\n${errors.join('\n')}`);
  console.log('✓ Bez chyb v konzoli.');
} finally {
  await browser.close();
}
