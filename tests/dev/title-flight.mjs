// Přelety z panoramatu do hry a z pauzy zpět; ověřuje počasí, přeskočení i omezený pohyb.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { launchBrowser, gameUrl, checkRenderer, describe } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser();
try {
  console.log('prohlížeč:', describe(browser));
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, hasTouch: true });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

  const url = gameUrl({ title: true });
  url.searchParams.set('lang', 'cs');
  url.searchParams.set('quality', 'medium');
  await fixClock(page);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await clearWeather(page);
  await page.waitForFunction(() => window.game.world.lodDone, null, { timeout: 120_000 });

  const heights = await page.evaluate(async () => {
    const { renderTitleFrame } = await import('/src/ui/TitleScreen.ts');
    const { CLOUD_BASE } = await import('/src/city/clouds.ts');
    const g = window.game;
    const agl = () => g.camera.position.y - g.terrain.heightAt(g.camera.position.x, g.camera.position.z);
    g.city.weather.force('clear', 48, true);
    renderTitleFrame(g, 0, 0);
    const clear = agl();
    g.city.weather.force('fog', 48, true);
    renderTitleFrame(g, 0, 0);
    const fog = agl(), fogY = g.camera.position.y;
    g.city.weather.force('cloudy', 48, true);
    renderTitleFrame(g, 0, 0);
    const cloud = agl(), cloudY = g.camera.position.y;
    g.city.weather.force('clear', 48, true);
    renderTitleFrame(g, 0, 0);
    return { clear, fog, cloud, fogY, cloudY, cloudBase: CLOUD_BASE };
  });
  assert.equal(heights.clear, 300, 'za jasna má panorama výšku 300 m nad terénem');
  assert.ok(heights.fog < 90 && heights.fog > 0, `mlha sníží kameru k terénu (${heights.fog.toFixed(1)} m)`);
  assert.ok(heights.cloud < heights.clear, `nízká oblačnost sníží panorama (${heights.cloud.toFixed(1)} m)`);
  assert.ok(heights.fogY < heights.cloudBase && heights.cloudY < heights.cloudBase, 'kamera zůstane pod modelovou základnou mraků');
  console.log('výška panoramatu AGL:', JSON.stringify(heights));

  const shots = resolve(process.env.TITLE_FLIGHT_SHOTS ?? 'test-results/title-flight');
  mkdirSync(shots, { recursive: true });
  const startedAt = await page.evaluate(() => performance.now());
  await startGame(page, { input: 'mouse', force: true, ready: false });
  await page.waitForSelector('#title-flight-skip', { timeout: 5000 });
  const from = await page.evaluate(() => ({ y: window.game.camera.position.y, p: window.game.camera.position.toArray() }));
  assert.equal(await page.evaluate(() => window.game.started), false, 'hra začne až na konci přeletu');
  await page.waitForTimeout(900);
  const mid = await page.evaluate(() => ({ y: window.game.camera.position.y, p: window.game.camera.position.toArray() }));
  assert.ok(Math.hypot(...mid.p.map((v, i) => v - from.p[i])) > 1, 'kamera se během přeletu plynule pohne');
  await page.screenshot({ path: resolve(shots, '02-title-flight-mid.jpg'), type: 'jpeg', quality: 90 });
  const { calls: maxCalls, triangles: maxTriangles } = await page.evaluate(() => ({
    calls: game.renderer.info.render.calls,
    triangles: game.renderer.info.render.triangles,
  }));
  assert.ok(maxCalls <= 150 && maxTriangles > 0 && maxTriangles <= 400_000,
    `přelet se vejde do rozpočtu (${maxCalls} draw, ${maxTriangles} trojúhelníků)`);
  await page.waitForFunction(() => window.game.started, null, { timeout: 5000 });
  const duration = await page.evaluate(t => performance.now() - t, startedAt);
  assert.ok(duration <= 3000, `přelet trvá nejvýše 3 s (${duration.toFixed(0)} ms)`);
  console.log(`✓ panorama → hráč: ${duration.toFixed(0)} ms; výška ${from.y.toFixed(1)} → ${mid.y.toFixed(1)} m; rozpočet ${maxCalls} draw / ${maxTriangles} trojúhelníků`);

  // Návrat z pauzy stoupá zpět nad město; Escape přeskočí bez předání klávesy do hry.
  await page.evaluate(() => window.game.setPaused(true));
  await page.evaluate(() => document.querySelector('#pause [data-act="title"]').click());
  await page.waitForSelector('#title-flight-skip', { timeout: 5000 });
  const returnY = await page.evaluate(() => window.game.camera.position.y);
  await page.waitForFunction(y => window.game.camera.position.y > y + 20, returnY, { timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.locator('#loading.title-ready').waitFor({ timeout: 180_000 });
  assert.equal(await page.locator('#start-btn').innerText(), 'Pokračovat');
  console.log('✓ pauza → panorama: stoupání ověřeno, přeskočení klávesou funguje');

  // Kliknutí myší při přechodu dovnitř přeskočí i bez zásahu do ovládání hráče.
  await startGame(page, { input: 'mouse', force: true, ready: false });
  await page.waitForSelector('#title-flight-skip', { timeout: 5000 });
  await page.mouse.click(640, 360);
  await page.waitForFunction(() => window.game.started, null, { timeout: 5000 });
  console.log('✓ kliknutí myší přeskočí přílet');

  // Dotyk přeskočí návrat z pauzy. Nová nabídka se načte z uložené hry.
  await page.evaluate(() => window.game.setPaused(true));
  await page.evaluate(() => document.querySelector('#pause [data-act="title"]').click());
  await page.waitForSelector('#title-flight-skip', { timeout: 5000 });
  await page.touchscreen.tap(640, 360);
  await page.locator('#loading.title-ready').waitFor({ timeout: 180_000 });
  console.log('✓ klepnutí přeskočí návrat do nabídky');

  // Reduced motion and low quality both suppress camera travel entirely.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await startGame(page, { input: 'mouse', force: true, ready: false });
  await page.waitForFunction(() => window.game.started, null, { timeout: 3000 });
  assert.equal(await page.locator('#title-flight-skip').count(), 0, 'prefers-reduced-motion nezobrazí přelet');
  await page.evaluate(() => {
    const g = window.game;
    g.setPaused(true);
    g.setSettings({ ...g.settings, quality: 'low' });
    const u = new URL(location.href);
    u.searchParams.set('quality', 'low');
    history.replaceState(null, '', u.href);
    document.querySelector('#pause [data-act="title"]').click();
  });
  await page.locator('#start-btn:not(.hidden)').waitFor({ timeout: 180_000 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await startGame(page, { input: 'mouse', force: true, ready: false });
  await page.waitForFunction(() => window.game.started, null, { timeout: 3000 });
  assert.equal(await page.locator('#title-flight-skip').count(), 0, 'nízká kvalita nezobrazí přelet');
  assert.deepEqual(errors, [], 'v konzoli nejsou chyby');
  console.log('✓ omezení pohybu a nízká kvalita; bez chyb v konzoli');
} finally {
  await browser.close();
}
