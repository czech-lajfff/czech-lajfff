// Hratelná in-line stezka v Troji: vybavení, suchý povrch, jízda vpřed/vzad, brzda i bezpečné ukončení.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { gameUrl, checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { arg } from './lib/fixed-views.mjs';

const out = arg('out', 'test-results/inline-skating');
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, hasTouch: true, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const ev = (fn, value) => page.evaluate(fn, value);
  const url = gameUrl(); url.searchParams.set('quality', 'medium'); url.searchParams.set('lang', 'en');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page, { buttonTimeout: 60_000 * T });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 120_000 * T });
  const start = await ev(() => {
    const g = window.game, p = g.inlineSkating.start;
    g.time.setDate(2026, 6, 15);
    g.city.weather.force('clear', 999, true);
    g.city.weather.temp = 20; g.city.weather.wet = 0; g.city.weather.snowCover = 0;
    g.player.spawn(p.x, p.z, Math.PI / 2);
    g.rig.follow = false; g.rig.yaw = Math.PI / 2; g.rig.pitch = 0.18;
    g.rig.targetDistance = 3; g.rig.distance = 3; g.rig.height = 0.9;
    g.rig.target.copy(g.player.pos); g.rig.snap();
    return p;
  });
  await page.waitForFunction(([x, z]) => {
    const g = window.game;
    return g.world.isAreaLoaded(x, z, 45) && !g.world.pendingApply && g.inlineSkating.onTrail(x, z);
  }, [start.x, start.z], { timeout: 180_000 * T });
  assert.equal(await ev(() => window.game.player.skating), false, 'before mounting the player walks normally');
  await page.waitForFunction(() => window.game.offerKeys.e, null, { timeout: 30_000 * T });
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.game.inlineSkating.isEquipped && window.game.inlineSkating.isActive, null, { timeout: 15_000 * T });
  await page.waitForFunction(() => document.querySelector('#touch [data-touch="jump"]')?.textContent === 'Brake');
  assert.equal(await ev(() => {
    const a = window.game.player.avatar;
    return a.bones[10].getObjectByName('inline-skate-left')?.visible && a.bones[13].getObjectByName('inline-skate-right')?.visible;
  }), true, 'low-poly four-wheel skates are attached to the animated feet');
  await page.waitForFunction(() => document.getElementById('hud-prompt')?.textContent?.includes('Take off inline skates'));
  await ev(() => window.game.setSettings({ ...window.game.settings, language: 'cs' }));
  await page.waitForFunction(() => document.getElementById('hud-prompt')?.textContent?.includes('Sundat in-line brusle'));
  await ev(() => window.game.setSettings({ ...window.game.settings, language: 'en' }));
  const sceneUsage = await ev(() => {
    const g = window.game, renderer = g.renderer, shadowAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false; renderer.info.autoReset = true;
    renderer.render(g.scene, g.camera);
    const usage = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    renderer.shadowMap.autoUpdate = shadowAuto;
    return usage;
  });
  assert.ok(sceneUsage.calls <= 150 && sceneUsage.triangles <= 400_000, `active path budget: ${JSON.stringify(sceneUsage)}`);
  console.log(`In-line stezka: hlavní průchod ${sceneUsage.calls} volání / ${sceneUsage.triangles.toLocaleString('en-GB')} trojúhelníků`);
  await ev(() => {
    const g = window.game;
    g.time.paused = true; g.time.seconds = 7 * 3600 + 15 * 60;
    g.city.weather.temp = 15; g.city.weather.wet = 0; g.city.weather.snowCover = 0;
    g.rig.yaw = Math.PI / 2 + 0.55;
  });
  await ev(() => window.game.waitSim(0.25));
  await page.screenshot({ path: `${out}/troja-inline-pojizdene.png` });
  await ev(() => { window.game.rig.yaw = Math.PI / 2; });

  const speedForward = await ev(async () => {
    const g = window.game;
    g.input.setVirtual('KeyW', 1); await g.waitSim(0.8); g.input.setVirtual('KeyW', 0);
    return g.player.vel.x;
  });
  assert.ok(speedForward > 1, `forward rolling speed: ${speedForward}`);
  const speedBraked = await ev(async () => {
    const g = window.game;
    g.input.setVirtual('Space', 1); await g.waitSim(0.65); g.input.setVirtual('Space', 0);
    return g.player.vel.x;
  });
  assert.ok(Math.abs(speedBraked) < speedForward * 0.25, `Space brake: ${speedForward} → ${speedBraked}`);
  const reverse = await ev(async () => {
    const g = window.game;
    g.input.setVirtual('KeyS', 1); await g.waitSim(0.9); g.input.setVirtual('KeyS', 0);
    return { speed: g.player.vel.x, heading: g.player.heading };
  });
  assert.ok(reverse.speed < -1, `backward rolling speed: ${reverse.speed}`);
  assert.ok(Math.abs(reverse.heading - Math.PI / 2) < 0.2, 'backward skating does not turn the avatar away from travel direction');

  await ev(() => { window.game.city.weather.wet = 0.4; });
  await page.waitForFunction(() => !window.game.inlineSkating.isEquipped && !window.game.player.skating, null, { timeout: 15_000 * T });
  await ev(([x, z]) => {
    const g = window.game;
    g.city.weather.wet = 0;
    g.player.spawn(x, z, Math.PI / 2);
  }, [start.x, start.z]);
  await page.waitForFunction(() => window.game.offerKeys.e, null, { timeout: 30_000 * T });
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.game.inlineSkating.isActive, null, { timeout: 15_000 * T });
  await ev(() => window.game.player.spawn(700, -2500, 0));
  await ev(async () => window.game.waitSim(0.6));
  assert.equal(await ev(() => window.game.inlineSkating.isEquipped), false, 'leaving the mapped path dismounts safely');
  assert.equal(await ev(() => window.game.player.skating), false);
  await page.waitForFunction(() => document.querySelector('#touch [data-touch="jump"]')?.textContent === 'Jump');
  assert.deepEqual(errors, []);
  console.log('✓ Troja: in-line brusle, čtyřkolečkový model, jízda vpřed/vzad, brzda, mokro a odchod ze stezky; bez chyb v konzoli');
} finally { await browser.close(); }
