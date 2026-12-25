// Audit IV (#209, #210, #211, #212): zimní poledne v Real life mode. Inspirováno lib/fixed-views.mjs,
// ale bez setDate/seconds: aplikace čte skutečnou pražskou časovou zónu z hodin prohlížeče.
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { toLocal, BBOX } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';

// ID, poloha očí (lat/lon), azimut od severu (°), sklon dolů (°).
// Vazba na fotografická stanoviště a odchylky: docs/visuals/audit-4.md.
const views = [
  ['01-manesova-jirak', 50.077972, 14.449000, 240, -8],
  ['02-husitska', 50.087222, 14.451417, 240, -3],
  ['03-sokolovska', 50.093750, 14.449972, 90, -5],
  ['04-komunardu', 50.098889, 14.450167, 0, -2],
  ['05-arbesovo', 50.076493, 14.404384, 276, -3],
  ['06-letenske', 50.099778, 14.422139, 60, -3],
  ['07-nuselske-schody', 50.069056, 14.435917, 345, -12],
  ['08-kodanska', 50.070583, 14.458972, 20, -5],
  ['09-cechova', 50.101472, 14.421056, 355, -10],
  ['10-smichovska-naplavka', 50.070503, 14.411086, 168, 0],
  ['11-kotorska', 50.052167, 14.439417, 310, -3],
  ['12-biskupcova', 50.088278, 14.468778, 0, -3],
];
const eyeHeight = 1.7;
const [out = 'test-results/audit-4', filter = ''] = process.argv.slice(2);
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

  for (const [id, lat, lon, azimuth, pitch] of active) {
    console.log(`Stanoviště: ${id}`);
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
    }, [...toLocal(lat, lon), azimuth, pitch, eyeHeight]);
    await page.waitForFunction(() => {
      const g = window.game, p = g.camera.position;
      const { missing, total } = g.world.missingAround(p.x, p.z);
      return total && !missing && !g.world.pendingApply && g.world.lodDone && !g.terrain.uploading && !g.detail.busy;
    }, null, { timeout: 60000 * T });
    const settledAt = await page.evaluate(() => window.game.simTime + 8);
    await page.waitForFunction(until => window.game.simTime >= until, settledAt, { timeout: 60000 * T });
    const sample = await page.evaluate(() => {
      const g = window.game;
      const { live, today, hour } = g.time;
      if (!live || today.y !== 2026 || today.m !== 12 || today.d !== 11 || hour !== 12) {
        throw new Error('Herní hodiny nejsou v živém režimu dne auditu.');
      }
      if (g.settings.quality !== 'medium') throw new Error('Audit vyžaduje střední kvalitu.');
      // Three.js nuluje info po stínové mapě; jde jen o hlavní průchod.
      const { calls, triangles } = g.renderer.info.render;
      return { calls, triangles, fogFar: Math.round(g.scene.fog.far), eyeY: g.camera.position.y.toFixed(1) };
    });
    await page.screenshot({ path: `${out}/${id}.jpg`, type: 'jpeg', quality: 87, timeout: 15000 * T });
    console.log(id, sample);
    if (errors.length) throw new Error(`Chyby v konzoli při záběru ${id}:\n${errors.join('\n')}`);
  }
  console.log('✓ Bez chyb v konzoli.');
} finally {
  await browser.close();
}
