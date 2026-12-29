// Fictional lamp terminal (#245): sports mode, visible modern fixture, deterministic puzzle, one-minute restoration.
// Usage: GAME_URL=http://localhost:5174/ node tests/dev/hacking-lamps.mjs [output-dir]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2] ?? 'test-results/hacking-lamps';
mkdirSync(out, { recursive: true });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('mode', 'sports');
url.searchParams.set('title', '1');
const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', hasTouch: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

try {
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page, { buttonTimeout: 30_000, ready: false });
  await page.waitForFunction(() => !!window.game?.roads?.graph, null, { timeout: 180_000 * T });
  await page.waitForFunction(() => {
    const g = window.game, p = g.player.pos;
    return g.city.lamps.terminalTargets(p.x, p.z, 1700, g.time.abs).length > 0;
  }, null, { timeout: 60_000 * T });
  const setUp = await page.evaluate(() => {
    const g = window.game;
    g.hud.notify = () => {};
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 22 * 3600;
    g.city.weather.force('clear', 999, true);
    const p = g.player.pos;
    const lamps = g.city.lamps.index.query(p.x, p.z, 1700);
    let result = null;
    for (const lamp of lamps) {
      if (lamp.style !== 1 || lamp.ceiling || !lamp.id) continue;
      for (const radius of [5, 6, 7]) for (let i = 0; i < 16; i++) {
        const a = i * Math.PI / 8, x = lamp.x + Math.cos(a) * radius, z = lamp.z + Math.sin(a) * radius;
        const y = g.terrain.heightAt(x, z);
        if (g.collision.inside(x, z, y + 0.8)) continue;
        if (g.collision.rayDistance(x, z, lamp.x, lamp.z, y + 1.55) < radius - 0.25) continue;
        result = { id: lamp.id, x, z, lx: lamp.x, lz: lamp.z };
        break;
      }
      if (result) break;
    }
    if (!result) return { error: `No visible modern lamp within 1.7 km of spawn (${lamps.length} candidates)` };
    const yaw = Math.atan2(result.lx - result.x, result.lz - result.z);
    g.player.spawn(result.x, result.z, yaw);
    g.rig.firstPerson = true; g.rig.yaw = yaw; g.rig.pitch = -0.82; g.rig.targetDistance = g.rig.distance = 4;
    g.rig.target.copy(g.player.pos); g.rig.snap();
    return result;
  });
  assert.ok(!setUp.error, setUp.error);
  await page.waitForFunction(() => window.game.world.missingAround(window.game.player.pos.x, window.game.player.pos.z).missing === 0, null, { timeout: 60_000 * T });
  await page.waitForFunction(() => window.game.city.lamps.on.value > 0.5, null, { timeout: 20_000 * T });
  await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
  await page.screenshot({ path: `${out}/pred.png` });
  const mapRevision = await page.evaluate(() => window.game.city.lamps.light.revision);

  await page.evaluate(() => window.game.phone.toggle(true));
  assert.equal(await page.evaluate(() => window.game.gameMode), 'sports');
  assert.ok(await page.locator('#phone [data-a="terminal"]').count(), 'Terminal app is listed in sports mode');
  await page.click('#phone [data-a="terminal"]');
  const lampAction = page.locator('#phone [data-a="hack:select"][data-v$="|lamp-off"]').first();
  await lampAction.waitFor();
  await lampAction.click();
  await page.waitForSelector('#phone .hack-slot');
  const pattern = (await page.locator('#phone [data-pattern]').getAttribute('data-pattern')).split(',').map(Number);
  await page.evaluate(() => window.game.setSettings({ ...window.game.settings, language: 'en' }));
  await page.waitForFunction(() => document.querySelector('#phone h2')?.textContent?.includes('Terminal'));
  assert.equal(await page.locator('#phone [data-pattern]').getAttribute('data-pattern'), pattern.join(','), 'language refresh keeps the same generated puzzle');
  assert.match(await page.locator('#phone').innerText(), /Match the symbols/);
  await page.evaluate(() => window.game.setSettings({ ...window.game.settings, language: 'cs' }));
  await page.waitForFunction(() => document.querySelector('#phone h2')?.textContent?.includes('Terminál'));
  const input = page.locator('#phone .hack-slot');
  for (let i = 0; i < pattern.length; i++) {
    let current = Number(await input.nth(i).getAttribute('data-choice'));
    let steps = 0;
    while (current !== pattern[i]) {
      if (i === 0) {
        await input.nth(i).click(); // Mouse.
      } else if (i === 1) {
        await input.nth(i).focus(); await page.keyboard.press('Enter'); // Keyboard: native button activation.
      } else {
        const box = await input.nth(i).boundingBox();
        assert.ok(box);
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2); // Touch: no drag or colour cue.
      }
      current = Number(await input.nth(i).getAttribute('data-choice'));
      assert.ok(++steps <= 4, 'each symbol cycles through the complete set');
    }
  }
  await page.click('#phone [data-a="hack:submit"]');
  await page.waitForFunction((id) => window.game.city.lamps.disabledUntil.has(id), setUp.id, { timeout: 10_000 * T });
  await page.waitForFunction((revision) => window.game.city.lamps.light.revision > revision, mapRevision, { timeout: 10_000 * T });
  const live = await page.evaluate((id) => {
    const g = window.game, stop = g.city.lamps.disabledUntil.get(id);
    return { remaining: stop - g.time.abs, inTargets: g.city.lamps.terminalTargets(g.player.pos.x, g.player.pos.z, 30, g.time.abs).find(x => x.id === id)?.enabled };
  }, setUp.id);
  assert.ok(live.remaining > 59 && live.remaining <= 60.1, `local effect lasts one minute: ${live.remaining}`);
  assert.equal(live.inTargets, false, 'the selected lamp is visibly marked off in the terminal');
  await page.locator('#phone').evaluate(el => { el.scrollTop = 0; });
  await page.screenshot({ path: `${out}/terminal.png` });
  await page.evaluate(() => window.game.phone.toggle(false));
  await page.evaluate(() => { window.game.rig.snap(); });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/po.png` });

  await page.evaluate(() => window.game.time.advance(61));
  await page.waitForFunction((id) => !window.game.city.lamps.disabledUntil.has(id), setUp.id, { timeout: 10_000 * T });
  assert.ok(await page.evaluate((id) => window.game.city.lamps.terminalTargets(window.game.player.pos.x, window.game.player.pos.z, 30, window.game.time.abs).find(x => x.id === id)?.enabled, setUp.id), 'the lamp returns to its normal state');

  await page.evaluate(() => window.game.phone.toggle(true));
  await page.click('#phone [data-a="terminal"]');
  const blinkValue = await page.locator('#phone [data-a="hack:select"]').evaluateAll((buttons, id) =>
    buttons.map(button => button.dataset.v).find(value => value === `${id}|lamp-blink`), setUp.id);
  assert.ok(blinkValue, 'the same electric lamp offers the slow blink action');
  await page.locator('#phone [data-a="hack:select"]').nth((await page.locator('#phone [data-a="hack:select"]').evaluateAll(buttons => buttons.map(button => button.dataset.v))).indexOf(blinkValue)).click();
  const blinkPattern = (await page.locator('#phone [data-pattern]').getAttribute('data-pattern')).split(',').map(Number);
  const blinkSlots = page.locator('#phone .hack-slot');
  for (let i = 0; i < blinkPattern.length; i++) {
    let current = Number(await blinkSlots.nth(i).getAttribute('data-choice'));
    while (current !== blinkPattern[i]) {
      await blinkSlots.nth(i).click();
      current = Number(await blinkSlots.nth(i).getAttribute('data-choice'));
    }
  }
  const blinkRevision = await page.evaluate(() => window.game.city.lamps.light.revision);
  await page.locator('#phone [data-a="hack:submit"]').click();
  await page.waitForFunction((id) => window.game.city.lamps.effectAction(id, window.game.time.abs) === 'blink', setUp.id, { timeout: 10_000 * T });
  await page.waitForFunction((revision) => window.game.city.lamps.light.revision > revision, blinkRevision, { timeout: 10_000 * T });
  const phaseStart = await page.evaluate((id) => window.game.city.lamps.effects.get(id).on, setUp.id);
  await page.evaluate(() => window.game.time.advance(0.7));
  await page.waitForFunction((id) => window.game.city.lamps.effects.get(id)?.on !== true, setUp.id, { timeout: 10_000 * T });
  assert.equal(phaseStart, true, 'the pulse starts lit');
  const phaseRevision = await page.evaluate(() => window.game.city.lamps.light.revision);
  await page.evaluate(() => window.game.time.advance(0.7));
  await page.waitForFunction((id) => window.game.city.lamps.effects.get(id)?.on === true, setUp.id, { timeout: 10_000 * T });
  await page.waitForFunction((revision) => window.game.city.lamps.light.revision > revision, phaseRevision, { timeout: 10_000 * T });
  await page.locator('#phone').evaluate(el => { el.scrollTop = 0; });
  await page.screenshot({ path: `${out}/lamp-blik.png` });
  await page.evaluate(() => window.game.phone.toggle(false));
  await page.evaluate(() => window.game.time.advance(61));
  await page.waitForFunction((id) => !window.game.city.lamps.effectAction(id, window.game.time.abs), setUp.id, { timeout: 10_000 * T });

  const realLifeUrl = new URL(url); realLifeUrl.searchParams.set('mode', 'real-life');
  await page.goto(realLifeUrl.href);
  await page.waitForFunction(() => window.game?.gameMode === 'real-life' && !!window.game.phone, null, { timeout: 180_000 * T });
  assert.equal(await page.evaluate(() => window.game.phone.extraApps.some(app => app.id === 'terminal')), false, 'the Terminal is not registered in Real life mode');
  assert.deepEqual(errors, [], `browser console is clean: ${errors.join('; ')}`);
  console.log(`✓ sports-mode terminal, visible lamp ${setUp.id}, blackout and blink refresh the light map, puzzle input by mouse/keyboard/touch, timed reset; ${browser.version()}`);
} finally {
  await context.close();
  await browser.close();
}
