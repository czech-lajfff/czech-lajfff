// Stejná kamera a stejných 8 % energie na main (--reference) i na větvi.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const ref = process.argv.includes('--reference');
const out = 'test-results/fatigue';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 640 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(new URL('?quality=medium', process.env.GAME_URL || 'http://localhost:5174').href);
  await startGame(page, { buttonTimeout: 240000 });
  await checkRenderer(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.seconds = 13 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    g.rig.yaw = Math.PI / 2; g.rig.pitch = .08; g.rig.distance = g.rig.targetDistance = 3;
    g.energy.level = 8; g.lowNoted = true;
    return g.waitSim(1);
  });
  const edges = () => page.evaluate(() => {
    const s = getComputedStyle(document.querySelector('#app > .fatigue-overlay'), '::after');
    return s.display !== 'none' && s.backdropFilter.includes('blur');
  });
  if (!ref) {
    assert.equal(await edges(), true);
    await page.evaluate(() => { window.game.player.tiredSeconds = 6; });
  }
  await page.screenshot({ path: out + (ref ? '/main.jpg' : '/unava.jpg') });
  if (!ref) {
    const openSettings = () => page.evaluate(() => window.game.openSettings());
    const closeSettings = () => page.locator('#settings [data-act="close"]').click();
    const toggle = page.getByLabel('Omezit projevy únavy v obraze');
    const reducedMotion = page.getByLabel('Omezit pohyb kamery');
    const steadyFov = () => page.waitForFunction(() => window.game.camera.fov === window.game.settings.fov);
    const narrowedFov = () => page.waitForFunction(() => window.game.camera.fov < window.game.settings.fov - 1);
    await narrowedFov();
    await openSettings();
    await toggle.check();
    await closeSettings();
    assert.equal(await edges(), false); await steadyFov();
    await openSettings();
    await toggle.uncheck();
    await reducedMotion.check();
    await closeSettings();
    assert.equal(await edges(), false); await steadyFov();
    await page.waitForFunction(() => window.game.player.tiredSeconds === 0);
    await openSettings();
    await reducedMotion.uncheck();
    const action = page.locator('#set-action');
    const key = page.locator('#set-key');
    await action.selectOption('ShiftLeft'); await key.selectOption('KeyJ');
    await action.selectOption('KeyW'); await key.selectOption('KeyI');
    await closeSettings();
    await narrowedFov();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await edges(), false); await steadyFov();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await narrowedFov();

    // Stejný první krok pěšky: fyzická klávesa J spustí kanonickou akci sprintu.
    await page.keyboard.down('i');
    await page.keyboard.down('Shift');
    const step = energy => page.evaluate(level => {
      const g = window.game, p = g.player;
      p.vel.set(0, 0, 0); p.onGround = true; p.stamina = 1;
      p.update(.05, g.rig.yaw, level);
      return Math.hypot(p.vel.x, p.vel.z);
    }, energy);
    const walk = await step(8);
    await page.keyboard.up('Shift');
    await page.keyboard.down('j');
    const tiredSprint = await step(8), restedSprint = await step(100);
    await page.keyboard.up('j');
    await page.keyboard.up('i');
    assert.ok(walk > 0 && tiredSprint > walk && restedSprint > tiredSprint, 'Přemapovaný sprint se při únavě zkrátí');

    await page.evaluate(() => {
      const g = window.game, v = g.vehicles.vehicles.find(v => v.kind === 'car');
      g.setSettings({ ...g.settings, reducedMotion: true });
      v.paid = true; g.vehicles.enter(v); v.speed = 4;
    });
    await page.keyboard.down('i');
    assert.equal(await page.evaluate(() => window.game.input.isDown('KeyW')), true);
    await page.waitForFunction(() => document.querySelector('#hud-notify').textContent.includes('Mikrospánek'));
    assert.ok(await page.evaluate(() => window.game.vehicles.current.speed < 4));
    await page.keyboard.up('i');
    await page.evaluate(() => {
      const g = window.game;
      g.setSettings({ ...g.settings, reducedMotion: false });
      g.player.godMode = true;
      return g.waitSim(.1);
    });
    assert.equal(await edges(), false);
  }
  assert.deepEqual(errors, []);
  console.log('Únava: ověřeno bez chyb v konzoli.');
} finally { await browser.close(); }
