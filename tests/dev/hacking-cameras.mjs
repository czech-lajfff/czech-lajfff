// Fictional CCTV furniture and terminal actions (#245): GAME_URL=http://localhost:5174/ node tests/dev/hacking-cameras.mjs
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2] ?? 'test-results/hacking-cameras';
mkdirSync(out, { recursive: true });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('mode', 'sports'); url.searchParams.set('title', '1');
const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', hasTouch: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

async function solvePattern() {
  const pattern = (await page.locator('#phone [data-pattern]').getAttribute('data-pattern')).split(',').map(Number);
  const slots = page.locator('#phone .hack-slot');
  for (let i = 0; i < pattern.length; i++) {
    let current = Number(await slots.nth(i).getAttribute('data-choice'));
    let steps = 0;
    while (current !== pattern[i]) {
      await slots.nth(i).click();
      current = Number(await slots.nth(i).getAttribute('data-choice'));
      assert.ok(++steps <= 4, 'each abstract symbol cycles through the complete set');
    }
  }
  await page.click('#phone [data-a="hack:submit"]');
}

try {
  await page.goto(url.href); await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page, { buttonTimeout: 30_000, ready: false });
  await page.waitForFunction(() => !!window.game?.roads?.graph && window.game.cameras.sites.length > 10, null, { timeout: 180_000 * T });
  const setup = await page.evaluate(() => {
    const g = window.game;
    g.hud.notify = () => {};
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600;
    g.city.weather.force('clear', 999, true);
    const sites = [...g.cameras.sites].sort((a, b) => Math.hypot(a.x - g.player.pos.x, a.z - g.player.pos.z) - Math.hypot(b.x - g.player.pos.x, b.z - g.player.pos.z));
    const sees = (site, x, z, y) => {
      const dx = x - site.x, dz = z - site.z, distance = Math.hypot(dx, dz);
      const facing = (dx * Math.sin(site.heading) + dz * Math.cos(site.heading)) / distance;
      const sampleY = y + (site.y + 4.1 - y) * 0.45;
      return distance <= 65 && facing >= Math.cos(Math.PI / 3) && g.collision.rayDistance(site.x, site.z, x, z, sampleY) >= distance - 0.25;
    };
    for (const site of sites) {
      let witness = null;
      for (const range of [8, 12, 16, 22, 30, 40, 55]) {
        const x = site.x + Math.sin(site.heading) * range, z = site.z + Math.cos(site.heading) * range;
        const y = g.terrain.heightAt(x, z);
        if (sees(site, x, z, y + 1.2)) { witness = { x, z, y: y + 1.2 }; break; }
      }
      if (!witness) continue;
      for (let i = 0; i < 32; i++) {
        const angle = i * Math.PI / 16, radius = 7 + (i % 3) * 2;
        const x = site.x + Math.cos(angle) * radius, z = site.z + Math.sin(angle) * radius;
        const y = g.terrain.heightAt(x, z);
        if (g.collision.inside(x, z, y + 0.8)) continue;
        const d = Math.hypot(site.x - x, site.z - z);
        if (g.collision.rayDistance(x, z, site.x, site.z, y + 2.7) < d - 0.25) continue;
        g.player.spawn(x, z, site.heading); g.rig.firstPerson = true; g.rig.yaw = site.heading; g.rig.pitch = 0.1;
        g.rig.target.copy(g.player.pos); g.rig.snap();
        for (const other of g.cameras.sites) {
          if (other.id !== site.id && Math.hypot(other.x - witness.x, other.z - witness.z) <= 65) g.cameras.apply(other.id, 'disable', g.time.abs);
        }
        return { id: site.id, kind: site.kind, x, z, siteX: site.x, siteZ: site.z, witness };
      }
    }
    return { error: 'No camera with a clear 30 m phone line of sight near an open spawn point' };
  });
  assert.ok(!setup.error, setup.error);
  await page.waitForFunction(() => window.game.world.missingAround(window.game.player.pos.x, window.game.player.pos.z).missing === 0, null, { timeout: 60_000 * T });
  await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
  assert.equal(await page.evaluate(() => window.game.cameras.viewId), null, 'no camera view is rendered before opening it');
  await page.screenshot({ path: `${out}/pred-kamerou.png` });

  await page.evaluate(() => window.game.phone.toggle(true));
  assert.equal(await page.evaluate(() => window.game.gameMode), 'sports');
  await page.click('#phone [data-a="terminal"]');
  await page.waitForSelector('#phone [data-a="camera:view"]');
  const cameraButton = page.locator(`#phone [data-a="camera:view"][data-v="${setup.id}"]`);
  assert.equal(await cameraButton.count(), 1, 'nearby camera is listed by the terminal');
  await cameraButton.click();
  await page.waitForFunction(() => !!window.game.cameras.viewId && !!window.game.rig.remoteView);
  assert.ok(await page.locator('#phone').innerText().then(x => x.includes('Živě ·')));
  await page.screenshot({ path: `${out}/pohled-kamerou.png` });
  await page.evaluate(() => window.game.setSettings({ ...window.game.settings, language: 'en' }));
  await page.waitForFunction(() => document.querySelector('#phone .camera-feed-note')?.textContent?.includes('Live ·'));
  await page.evaluate(() => window.game.setSettings({ ...window.game.settings, language: 'cs' }));
  await page.waitForFunction(() => document.querySelector('#phone .camera-feed-note')?.textContent?.includes('Živě ·'));
  const yawBefore = await page.evaluate(() => window.game.cameras.viewState.yaw);
  await page.click('#phone [data-a="camera:turn"][data-v="right"]');
  const yawAfter = await page.evaluate(() => window.game.cameras.viewState.yaw);
  assert.ok(Math.abs(yawAfter - yawBefore) > 0.1, 'accessible phone control pans the main camera view');
  await page.click('#phone [data-a="camera:turn"][data-v="up"]');
  assert.ok(await page.evaluate(() => window.game.cameras.viewState.pitch < 0.16), 'tilt control adjusts the camera view');
  await page.click('#phone [data-a="camera:stop"]');
  await page.waitForFunction(() => window.game.cameras.viewId === null && window.game.rig.remoteView === null);
  assert.equal(await page.evaluate(() => document.body.classList.contains('camera-feed-active')), false, 'return restores the player camera and HUD');

  assert.equal(await page.evaluate(({ x, z, y }) => window.game.cameras.observes(x, z, y, window.game.time.abs), setup.witness), true,
    'an active forward-facing camera can witness an offence position');
  assert.equal(await page.evaluate(({ x, z, y }) => window.game.roads.offences.cameraObserved?.(x, z, y), setup.witness), true,
    'the traffic-offence system uses the active camera witness result');

  await page.click(`#phone [data-a="camera:disable"][data-v="${setup.id}"]`);
  await page.waitForSelector('#phone [data-pattern]');
  await solvePattern();
  await page.waitForFunction((id) => window.game.cameras.state(id).state === 'disabled', setup.id, { timeout: 10_000 * T });
  const disabledFor = await page.evaluate((id) => window.game.cameras.state(id).remaining, setup.id);
  assert.ok(disabledFor > 59 && disabledFor <= 60.1, `camera disable lasts one game minute: ${disabledFor}`);
  assert.equal(await page.locator(`#phone [data-a="camera:view"][data-v="${setup.id}"]`).isDisabled(), true, 'disabled camera cannot provide a live view');
  await page.evaluate(() => window.game.time.advance(61));
  await page.waitForFunction((id) => window.game.cameras.state(id).state === 'active', setup.id, { timeout: 10_000 * T });
  // The phone is deliberately not repainting its whole device list every frame; reopen it to read the restored state.
  await page.evaluate(() => { window.game.phone.toggle(false); window.game.phone.toggle(true); });
  await page.click('#phone [data-a="terminal"]');
  await page.waitForFunction((id) => !document.querySelector(`#phone [data-a="camera:loop"][data-v="${CSS.escape(id)}"]`)?.disabled, setup.id);

  await page.click(`#phone [data-a="camera:loop"][data-v="${setup.id}"]`);
  await page.waitForSelector('#phone [data-pattern]');
  await solvePattern();
  await page.waitForFunction((id) => window.game.cameras.state(id).state === 'loop', setup.id, { timeout: 10_000 * T });
  assert.equal(await page.evaluate(({ x, z, y }) => window.game.cameras.observes(x, z, y, window.game.time.abs), setup.witness), false,
    'a temporary loop removes the camera as an offence witness');
  assert.equal(await page.evaluate(({ x, z, y }) => window.game.roads.offences.cameraObserved?.(x, z, y), setup.witness), false,
    'a temporary loop also removes the traffic-offence evidence flag');
  await page.evaluate(() => window.game.time.advance(61));
  await page.waitForFunction((id) => window.game.cameras.state(id).state === 'active', setup.id, { timeout: 10_000 * T });

  await page.evaluate(() => window.game.phone.toggle(false));
  await page.waitForFunction(() => window.game.rig.remoteView === null);
  const realLifeUrl = new URL(url); realLifeUrl.searchParams.set('mode', 'real-life');
  await page.goto(realLifeUrl.href);
  await page.waitForFunction(() => window.game?.gameMode === 'real-life' && !!window.game.phone, null, { timeout: 180_000 * T });
  assert.equal(await page.evaluate(() => window.game.phone.extraApps.some(app => app.id === 'terminal')), false, 'terminal stays unavailable in Real life mode');
  assert.deepEqual(errors, [], `browser console is clean: ${errors.join('; ')}`);
  console.log(`✓ fictional camera furniture near ${setup.kind}, rotating main-camera view, 60 s disable/loop restoration, console clean; ${browser.version()}`);
} finally {
  await context.close(); await browser.close();
}
