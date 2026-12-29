// Hacking devices (#245): UI puzzle, local visuals, expiry, collision and nearby NPC reactions.
// Usage: GAME_URL=http://localhost:5173/ node tests/dev/hacking.mjs [output-dir]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2] ?? 'test-results/hacking';
mkdirSync(out, { recursive: true });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('mode', 'sports'); url.searchParams.set('title', '1');
const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', hasTouch: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

async function openTerminal() {
  await page.evaluate(() => window.game.phone.toggle(true));
  await page.locator('#phone [data-a="terminal"]').click();
}

async function selectAction(actionId, targetId = '') {
  const values = await page.locator('#phone [data-a="hack:select"]').evaluateAll(es => es.map((e) => e.dataset.v));
  const value = values.find((v) => v?.endsWith(`|${actionId}`) && (!targetId || v.startsWith(`${targetId}|`)));
  assert.ok(value, `Terminal lists a visible ${actionId} target; candidates: ${values.join(', ')}`);
  const selectedTargetId = value.slice(0, -(actionId.length + 1));
  await page.locator('#phone [data-a="hack:select"]').nth(values.indexOf(value)).click();
  try {
    await page.waitForSelector('#phone .hack-slot', { timeout: 15_000 * T });
  } catch (error) {
    console.error('Terminál po výběru:', await page.locator('#phone').innerText(), errors);
    throw error;
  }
  const pattern = (await page.locator('#phone [data-pattern]').getAttribute('data-pattern')).split(',').map(Number);
  for (let i = 0; i < pattern.length; i++) {
    let current = Number(await page.locator('#phone .hack-slot').nth(i).getAttribute('data-choice'));
    while (current !== pattern[i]) {
      await page.locator('#phone .hack-slot').nth(i).click();
      current = Number(await page.locator('#phone .hack-slot').nth(i).getAttribute('data-choice'));
    }
  }
  await page.locator('#phone [data-a="hack:submit"]').click();
  return selectedTargetId;
}

try {
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page, { buttonTimeout: 30_000, ready: false });
  await page.waitForFunction(() => !!window.game?.roads?.graph, null, { timeout: 180_000 * T });

  const view = await page.evaluate(async () => {
    const g = window.game;
    g.hud.notify = () => {};
    document.getElementById('hud-notify')?.classList.add('hidden');
    document.getElementById('hud-notify')?.replaceChildren();
    g.time.setDate(2026, 6, 15); g.time.seconds = 22 * 3600;
    g.city.weather.force('clear', 999, true);
    const { FLOODLIT } = await import('/src/data/floodlit.ts');
    const { nearestFloodZonePoint } = await import('/src/world/floodlight.ts');
    const zone = FLOODLIT.find((q) => q.name === 'Týnský chrám');
    if (!zone) throw new Error('Týn floodlight zone is missing.');
    const visibleAt = (x, z, tx, tz) => !g.collision.inside(x, z, g.terrain.heightAt(x, z) + 0.8)
      && g.collision.rayDistance(x, z, tx, tz, g.terrain.heightAt(x, z) + 1.55) >= Math.hypot(tx - x, tz - z) - 0.85;
    let best = null;
    const preferred = { x: 120, z: 10 }, preferredTarget = nearestFloodZonePoint(zone, preferred.x, preferred.z);
    const preferredDistance = Math.hypot(preferredTarget.x - preferred.x, preferredTarget.z - preferred.z);
    if (preferredDistance <= 30 && visibleAt(preferred.x, preferred.z, preferredTarget.x, preferredTarget.z, preferredDistance)) {
      let clearance = 12;
      for (let j = 0; j < 8; j++) {
        const q = j * Math.PI / 4;
        clearance = Math.min(clearance, g.collision.rayDistance(preferred.x, preferred.z,
          preferred.x + Math.cos(q) * 12, preferred.z + Math.sin(q) * 12, g.terrain.heightAt(preferred.x, preferred.z) + 1.55));
      }
      best = { p: preferred, target: preferredTarget, clearance };
    }
    for (let r = 10; r <= 44 && !best; r += 2) for (let i = 0; i < 32; i++) {
      const a = i * Math.PI / 16, x = zone.x + Math.cos(a) * r, z = zone.z + Math.sin(a) * r;
      const edge = nearestFloodZonePoint(zone, x, z), d = Math.hypot(edge.x - x, edge.z - z);
      if (d > 30 || !visibleAt(x, z, edge.x, edge.z, d)) continue;
      const y = g.terrain.heightAt(x, z) + 1.55;
      let clearance = 12;
      for (let j = 0; j < 8; j++) {
        const q = j * Math.PI / 4;
        clearance = Math.min(clearance, g.collision.rayDistance(x, z, x + Math.cos(q) * 12, z + Math.sin(q) * 12, y));
      }
      if (!best || clearance > best.clearance) best = { p: { x, z }, target: edge, clearance };
    }
    if (!best) throw new Error('No direct player view of the Týn floodlight target within 30 m.');
    const { p, target } = best;
    const yaw = Math.atan2(target.x - p.x, target.z - p.z);
    g.player.spawn(p.x, p.z, yaw);
    g.rig.firstPerson = true; g.rig.yaw = yaw; g.rig.pitch = -0.22; g.rig.targetDistance = g.rig.distance = 4;
    g.rig.target.copy(g.player.pos); g.rig.snap();
    const eyeY = g.terrain.heightAt(p.x, p.z) + 1.7, targetY = g.terrain.heightAt(target.x, target.z) + 12;
    g.rig.update = () => { g.camera.position.set(p.x, eyeY, p.z); g.camera.lookAt(target.x, targetY, target.z); };
    return { p, target, zone, yaw };
  });
  console.log('floodlight camera', view.p, 'target', view.target);
  await page.waitForFunction(() => window.game.world.missingAround(window.game.player.pos.x, window.game.player.pos.z).missing === 0, null, { timeout: 60_000 * T });
  await page.waitForFunction(() => window.game.flood.uFloodNight.value > 0.5 && window.game.city.lamps.on.value > 0.5, null, { timeout: 30_000 * T });
  await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
  await page.screenshot({ path: `${out}/pred.png` });
  await page.screenshot({ path: `${out}/nasviceni-before.png` });

  await openTerminal();
  assert.ok(await page.locator('#phone').innerText().then(s => s.includes('Terminál')));
  await selectAction('flood-cool');
  await page.waitForFunction(() => window.game.flood.uFloodHackOn.value > 0.8, null, { timeout: 10_000 * T });
  assert.match(await page.locator('#phone').innerText(), /Týnského chrámu/);
  const floodState = await page.evaluate(() => ({
    target: window.game.flood.uFloodHackA.value.toArray(),
    color: window.game.flood.uFloodHackColor.value.toArray(),
  }));
  assert.ok(Math.abs(floodState.target[0] - view.zone.x) < 0.1 && Math.abs(floodState.target[1] - view.zone.z) < 0.1,
    `only the selected floodlight zone is targeted: ${floodState.target}`);
  assert.ok(floodState.color[2] > floodState.color[0] * 1.5, `cool-white tint is visibly different: ${floodState.color}`);
  await page.screenshot({ path: `${out}/nasviceni.png` });
  await page.evaluate(() => window.game.phone.toggle(false));
  for (let frame = 1; frame <= 4; frame++) {
    await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
    await page.screenshot({ path: `${out}/nasviceni-${String(frame).padStart(2, '0')}.png` });
  }
  await page.evaluate(() => window.game.time.advance(91));
  await page.waitForFunction(() => window.game.flood.uFloodHackOn.value === 0, null, { timeout: 10_000 * T });

  await page.evaluate(() => {
    const g = window.game, x = 319.18, z = -341.48;
    g.player.spawn(x, z, 0); g.rig.firstPerson = true; g.rig.yaw = 0; g.rig.pitch = -0.1; g.rig.target.copy(g.player.pos); g.rig.snap();
  });
  await page.waitForFunction(() => window.game.world.missingAround(window.game.player.pos.x, window.game.player.pos.z).missing === 0, null, { timeout: 60_000 * T });
  const shop = await page.evaluate(() => {
    const g = window.game;
    const windows = g.world.tilesNear(319, -341, 30).flatMap((tile) => tile.shutters ?? []);
    for (const front of windows) {
      const mx = (front.ax + front.bx) / 2, mz = (front.az + front.bz) / 2;
      const x = mx + front.nx * 3, z = mz + front.nz * 3;
      const y = g.terrain.heightAt(x, z);
      const d = Math.hypot(mx - x, mz - z);
      if (g.collision.inside(x, z, y + 0.8) || g.collision.rayDistance(x, z, mx, mz, y + 1.55) < d - 0.85) continue;
      const yaw = Math.atan2(mx - x, mz - z);
      g.player.spawn(x, z, yaw); g.rig.firstPerson = true; g.rig.yaw = yaw; g.rig.pitch = -0.1; g.rig.target.copy(g.player.pos); g.rig.snap();
      const eyeY = y + 1.7, targetY = g.terrain.heightAt(mx, mz) + 1.8;
      g.rig.update = () => { g.camera.position.set(x, eyeY, z); g.camera.lookAt(mx, targetY, mz); };
      const ax = Math.round(front.ax * 10), az = Math.round(front.az * 10), bx = Math.round(front.bx * 10), bz = Math.round(front.bz * 10);
      const ordered = ax < bx || (ax === bx && az <= bz) ? [ax, az, bx, bz] : [bx, bz, ax, az];
      const id = `shop:${ordered[0]},${ordered[1]}:${ordered[2]},${ordered[3]}`;
      g.time.paused = true;
      return { id, x, z, mx, mz };
    }
    return null;
  });
  assert.ok(shop, 'a visible, anonymous shopfront exists in loaded world tiles');
  await page.waitForFunction(() => window.game.world.missingAround(window.game.player.pos.x, window.game.player.pos.z).missing === 0, null, { timeout: 60_000 * T });
  await page.screenshot({ path: `${out}/shop-before.png` });
  console.log('shopfront test approach', shop);
  await openTerminal();
  const shutterId = await selectAction('shutter-close', shop.id);
  assert.ok(shutterId.startsWith('shop:'), `anonymous shopfront target id: ${shutterId}`);
  await page.screenshot({ path: `${out}/roleta.png` });
  await page.evaluate(() => window.game.phone.toggle(false));
  await page.evaluate(() => window.game.time.advance(1.2));
  await page.evaluate(() => import('/src/world/shopShutters.ts').then((m) => { window.__shopShutters = m; }));
  await page.waitForFunction(() => Math.abs(window.__shopShutters.shopShutterUniforms.uShopShutterDrop.value - 0.5) < 0.1);
  await page.screenshot({ path: `${out}/roleta-napul.png` });
  await page.evaluate(() => window.game.time.advance(1.3));
  await page.waitForFunction(() => window.__shopShutters.shopShutterUniforms.uShopShutterDrop.value > 0.95);
  const shutterUniforms = await page.evaluate(async () => {
    const m = await import('/src/world/shopShutters.ts'), u = m.shopShutterUniforms;
    return { on: u.uShopShutterOn.value, drop: u.uShopShutterDrop.value, remaining: m.shopShutterRemaining(window.game.time.abs), line: u.uShopShutterLine.value.toArray() };
  });
  assert.ok(shutterUniforms.on > 0.5 && shutterUniforms.remaining > 50 && shutterUniforms.drop >= 0 && shutterUniforms.drop <= 1,
    `shutter is active and progressing towards restoration: ${JSON.stringify(shutterUniforms)}`);
  await page.screenshot({ path: `${out}/roleta-aktivni.png` });
  await page.evaluate(() => window.game.time.advance(61));

  // Dlaždice u startu má stávající sloupky. Před hledáním načti její okolí.
  await page.evaluate(() => window.game.player.spawn(20, -18, 0));
  await page.waitForFunction(() => {
    const g = window.game, p = g.player.pos;
    return g.world.missingAround(p.x, p.z).missing === 0;
  }, null, { timeout: 60_000 * T });
  const bollard = await page.evaluate(() => {
    const g = window.game, p = g.player.pos;
    const targets = g.furniture.terminalTargets(p.x, p.z, 95)
      .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    for (const target of targets) for (let i = 0; i < 16; i++) {
      const angle = i * Math.PI / 8;
      const x = target.x + Math.cos(angle) * 3.2, z = target.z + Math.sin(angle) * 3.2;
      const y = g.terrain.heightAt(x, z), ground = g.terrain.heightAt(target.x, target.z);
      if (g.collision.inside(x, z, y + 0.8) || Math.abs(y - ground) > 0.8) continue;
      if (g.collision.rayDistance(x, z, target.x, target.z, y + 1.55) < 2.95) continue;
      const yaw = Math.atan2(target.x - x, target.z - z);
      g.player.spawn(x, z, yaw);
      g.rig.update = () => {
        g.camera.position.set(x, y + 1.7, z);
        g.camera.lookAt(target.x, ground + 0.45, target.z);
      };
      return { id: target.id, x: target.x, z: target.z };
    }
    return null;
  });
  assert.ok(bollard, 'A mapped bollard has a clear outside viewpoint.');
  await waitForSim(page, 0.5, Math.max(30_000, (0.5) * 6000));
  await page.screenshot({ path: `${out}/sloupek-00.png` });
  await openTerminal();
  assert.equal(await selectAction('bollard-lower', bollard.id), bollard.id);
  await page.evaluate(() => window.game.phone.toggle(false));
  for (let frame = 1; frame <= 6; frame++) {
    await page.evaluate(async () => {
      const g = window.game;
      g.time.advance(0.5);
      await g.waitSim(0.1);
    });
    await page.screenshot({ path: `${out}/sloupek-${String(frame).padStart(2, '0')}.png` });
  }
  assert.equal(await page.evaluate(id => window.game.collision.tileSegs.has(`device:${id}`), bollard.id), false);
  await page.evaluate(() => window.game.time.advance(36));
  await page.waitForFunction(id => window.game.collision.tileSegs.has(`device:${id}`), bollard.id, { timeout: 10_000 * T });
  await page.screenshot({ path: `${out}/sloupek-obnoven.png` });

  const realLifeUrl = new URL(url); realLifeUrl.searchParams.set('mode', 'real-life');
  await page.goto(realLifeUrl.href);
  await page.waitForFunction(() => window.game?.gameMode === 'real-life' && !!window.game.phone, null, { timeout: 180_000 * T });
  assert.equal(await page.evaluate(() => window.game.phone.extraApps.some(app => app.id === 'terminal')), false);
  assert.deepEqual(errors, [], `browser console is clean: ${errors.join('; ')}`);
  console.log(`✓ floodlight, shutter and bollard, expiry, collision restoration and nearby reactions; ${browser.version()}`);
} finally {
  await context.close();
  await browser.close();
}
