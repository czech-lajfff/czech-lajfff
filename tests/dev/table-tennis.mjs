// Hratelný zápas na skutečném stole OSM ve Stromovce; zahrnuje volbu AI, podání a návrat na hráčovu pozici.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const url = gameUrl();
url.searchParams.set('quality', 'low');
url.searchParams.set('lang', 'cs');
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
  await fixClock(page);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await startGame(page);
  await clearWeather(page);
  await page.evaluate(() => { window.game.city.weather.wet = 0; window.game.city.weather.snowCover = 0; });

  const [x, z] = toLocal(50.1095461, 14.4205578); // OSM node 12006666644, leisure=pitch / sport=table_tennis / fee=no
  await page.evaluate(([x, z]) => window.game.player.spawn(x, z), [x, z]);
  await page.waitForFunction(([x, z]) => window.game.world.isAreaLoaded(x, z, 80), [x, z], { timeout: 60_000 * T });
  const table = await page.evaluate(([x, z]) => {
    const tables = [...window.game.tableTennis.tables.values()];
    return tables.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0] ?? null;
  }, [x, z]);
  assert.ok(table, 'OSM stůl ve Stromovce se po načtení dlaždice nenašel');
  assert.ok(Math.hypot(table.x - x, table.z - z) < 1.0, `vzdálenost od OSM uzlu ${Math.hypot(table.x - x, table.z - z)}`);

  await page.evaluate((t) => {
    const g = window.game;
    const s = 2.8, h = t.heading;
    g.player.spawn(t.x + Math.sin(h) * s, t.z + Math.cos(h) * s, h + Math.PI);
    g.rig.yaw = h + Math.PI; g.rig.pitch = 0.18; g.rig.snap();
  }, table);
  await page.waitForTimeout(300 * T);
  await page.keyboard.press('e');
  await page.waitForSelector('#dialog:not(.hidden)', { timeout: 10_000 * T });
  assert.match(await page.locator('#dialog').innerText(), /Stolní tenis|Začátečník/);
  await page.locator('#dialog .opts button').first().click();
  await page.waitForFunction(() => window.game.tableTennis.active, null, { timeout: 10_000 * T });
  assert.equal(await page.evaluate(() => window.game.tableTennis.difficulty), 'easy');
  assert.equal(await page.evaluate(() => window.game.tableTennis.score.points[0] + window.game.tableTennis.score.points[1]), 0);
  assert.equal(await page.evaluate(() => window.game.tableTennis.paddles.length), 2);

  const shots = join(homedir(), 'vysledek', 'G42', 'snimky');
  await mkdir(shots, { recursive: true });
  await page.screenshot({ path: join(shots, 'stolni-tenis-po.png') });
  // První podání hráče: skutečný profil míčku má 40 mm, jeho let a rotaci počítá čistá fyzika.
  await page.keyboard.press('e');
  await page.waitForFunction(() => window.game.tableTennis.ballState?.vy > 2, null, { timeout: 5_000 * T });
  const initialBall = await page.evaluate(() => window.game.tableTennis.ballState);
  await page.waitForFunction((initial) => {
    const ball = window.game.tableTennis.ballState;
    return !!ball && ball.vy !== 0 && (ball.y !== initial.y || ball.z !== initial.z);
  }, initialBall, { timeout: 5_000 * T });
  const beforeStick = await page.evaluate(() => window.game.player.pos.toArray());
  await page.evaluate(() => window.game.input.setPad('KeyD', 1));
  await page.waitForTimeout(250 * T);
  await page.evaluate(() => window.game.input.setPad('KeyD', 0));
  assert.ok(await page.evaluate(([x, y, z]) => Math.hypot(window.game.player.pos.x - x, window.game.player.pos.y - y, window.game.player.pos.z - z) > 0.1, beforeStick), 'páčka gamepadu nepohnula hráčem');
  await page.evaluate(() => window.game.input.press('Space'));
  await page.waitForTimeout(1100 * T);
  assert.ok(initialBall.vy > 0 && Math.abs(initialBall.vz) > 1 && Math.abs(initialBall.spinX) > 1, JSON.stringify(initialBall));
  assert.equal(await page.locator('#hud-mission').isVisible(), true);
  assert.match(await page.locator('#hud-mission').innerText(), /Stolní tenis/);
  await page.screenshot({ path: join(shots, 'stolni-tenis-let.png') });
  await page.keyboard.press('p');
  await page.waitForFunction(() => window.game.phone.open, null, { timeout: 5_000 * T });
  // Stav až po otevření: než hra zpracuje klávesu, míček ještě letí.
  const beforePhone = await page.evaluate(() => JSON.stringify(window.game.tableTennis.ballState));
  await page.waitForTimeout(250 * T);
  assert.equal(await page.evaluate(() => JSON.stringify(window.game.tableTennis.ballState)), beforePhone, 'otevřené UI musí hru pozastavit');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.game.phone.open, null, { timeout: 5_000 * T });
  // Myš dává úder; klávesnice i gamepad procházejí stejným vstupním adaptérem.
  assert.equal(await page.evaluate(() => {
    document.querySelector('#app canvas').dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));
    return window.game.tableTennis.swingRequested;
  }), true);
  await page.keyboard.press('f');
  await page.waitForFunction(() => !window.game.tableTennis.active, null, { timeout: 10_000 * T });
  assert.equal(await page.evaluate(() => window.game.player.mode), 'foot');

  // Skutečný dotykový kontext nabízí samostatnou pálku, podání i ukončení zápasu.
  const touchUrl = new URL(url);
  touchUrl.searchParams.set('touch', '1');
  const touchPage = await browser.newPage({ viewport: { width: 900, height: 600 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  touchPage.on('pageerror', e => errors.push(e.message));
  touchPage.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(touchPage);
  await touchPage.goto(touchUrl.href);
  await checkRenderer(touchPage);
  await touchPage.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 });
  await startGame(touchPage);
  await clearWeather(touchPage);
  await touchPage.evaluate(() => {
    window.game.city.weather.wet = 0;
    window.game.city.weather.snowCover = 0;
    // Bez stálých údajů by je po 14 s schoval glance a návrat panelu po zápase by nic neověřil.
    window.game.settings.hudFull = true;
  });
  await touchPage.evaluate(([x, z]) => window.game.player.spawn(x, z), [x, z]);
  await touchPage.waitForFunction(([x, z]) => window.game.world.isAreaLoaded(x, z, 80), [x, z], { timeout: 60_000 * T });
  const touchTable = await touchPage.evaluate(([x, z]) => [...window.game.tableTennis.tables.values()]
    .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0], [x, z]);
  await touchPage.evaluate((t) => window.game.player.spawn(t.x, t.z + 2.8, Math.PI), touchTable);
  await touchPage.waitForTimeout(300 * T);
  await touchPage.locator('[data-touch="e"]').tap();
  await touchPage.waitForSelector('#dialog:not(.hidden)', { timeout: 10_000 * T });
  await touchPage.locator('#dialog .opts button').first().click();
  await touchPage.waitForFunction(() => window.game.tableTennis.active, null, { timeout: 10_000 * T });
  await touchPage.waitForFunction(() => window.game.touch?.root.dataset.ctx === 'table-tennis', null, { timeout: 5_000 * T });
  assert.equal(await touchPage.locator('[data-touch="tt-hit"]').isVisible(), true);
  assert.equal(await touchPage.locator('[data-touch="tt-hit"]').innerText(), 'Pálka');
  // Na výšku 360 × 740 panel s jízdenkou, energií a penězi jinak leží na hlavě soupeře (#1620).
  await touchPage.setViewportSize({ width: 360, height: 740 });
  await touchPage.waitForFunction(() => window.game.touch?.root.dataset.ctx === 'table-tennis', null, { timeout: 5_000 * T });
  assert.equal(await touchPage.locator('#hud-vitals').isVisible(), false);
  // Na výšku oznámení skóre na chvíli schová; musí samo zmizet a skóre se vrátit.
  await touchPage.waitForFunction(() => !document.querySelector('#hud-notify > .notify'), null, { timeout: 10_000 * T });
  await touchPage.waitForSelector('#hud-mission', { state: 'visible', timeout: 10_000 * T });
  assert.match(await touchPage.locator('#hud-mission').innerText(), /Stolní tenis/);
  await touchPage.locator('[data-touch="e"]').tap();
  await touchPage.waitForFunction(() => window.game.tableTennis.ballState?.vy > 2, null, { timeout: 5_000 * T });
  await touchPage.locator('[data-touch="f"]').tap();
  await touchPage.waitForFunction(() => !window.game.tableTennis.active, null, { timeout: 10_000 * T });
  await touchPage.waitForFunction(() => window.game.touch?.root.dataset.ctx !== 'table-tennis', null, { timeout: 5_000 * T });
  await touchPage.waitForSelector('#hud-vitals', { state: 'visible', timeout: 10_000 * T });
  assert.deepEqual(errors, []);
  console.log(`✓ Stolní tenis na OSM ${table.x.toFixed(1)}, ${table.z.toFixed(1)}: výběr AI, pálky, podání a let míčku; klávesnice, gamepad, myš i dotyk; bez chyb v konzoli`);
} finally {
  await browser.close();
}
