// Playable bungee interaction in Sports mode; the run must not emit console errors.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { gameUrl, checkRenderer, launchBrowser, T } from '../lib/browser.mjs';

const url = gameUrl();
url.searchParams.set('mode', 'sports');
url.searchParams.set('lang', 'cs');
url.searchParams.set('quality', 'low');
url.searchParams.set('touch', '1');
const shots = process.argv.find(s => s.startsWith('--shots='))?.slice(8);
const browser = await launchBrowser({ longRun: true });
const clearNotifications = page => page.evaluate(() => {
  const box = document.getElementById('hud-notify');
  if (box) { box.replaceChildren(); box.style.visibility = 'hidden'; }
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 180_000 * T });
  await page.evaluate(() => {
    const g = window.game, b = g.attractions.bungee;
    g.time.setDate(2026, 7, 4);
    g.time.seconds = 13 * 3600;
    g.city.weather.force('clear', 48, true);
    const c = b.controlPoint;
    g.player.spawn(c.x, c.z + 1.2, Math.PI / 2);
    g.rig.firstPerson = false; g.rig.follow = false; g.rig.yaw = Math.PI / 2; g.rig.pitch = 0.18;
    g.rig.distance = g.rig.targetDistance = 10; g.rig.height = 2.4;
    g.rig.target.copy(g.player.pos); g.rig.snap();
  });
  const control = await page.evaluate(() => window.game.attractions.bungee.controlPoint);
  await page.waitForFunction(([x, z]) => window.game.world.isAreaLoaded(x, z, 100), [control.x, control.z], { timeout: 90_000 * T });
  await page.waitForFunction(() => window.game.attractions.bungee.built, null, { timeout: 30_000 * T });
  await page.waitForFunction(() => window.game.scene.getObjectByName('bungee-spectators')?.ready, null, { timeout: 30_000 * T });
  assert.equal(await page.evaluate(() => window.game.attractions.bungee.eventOpen), true);
  assert.equal(await page.evaluate(() => window.game.attractions.bungee.phase), 'idle');
  const craneGeometry = await page.evaluate(() => {
    const g = window.game, root = g.scene.getObjectByName('bungee-crane');
    root.updateMatrixWorld(true);
    const measure = name => {
      const mesh = g.scene.getObjectByName(name);
      mesh.geometry.computeBoundingBox();
      const b = mesh.geometry.boundingBox;
      return { size: [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z], scale: mesh.getWorldScale(g.camera.position.clone()).toArray() };
    };
    const pads = [0, 1, 2, 3].map(i => {
      const pad = g.scene.getObjectByName(`bungee-outrigger-pad-${i}`);
      pad.geometry.computeBoundingBox();
      const p = pad.getWorldPosition(g.camera.position.clone());
      const bottom = p.y + pad.geometry.boundingBox.min.y;
      return Math.abs(bottom - g.collision.groundAt(p.x, p.z, bottom + 1).y);
    });
    return {
      head: measure('bungee-crane-head-body'), pulley: measure('bungee-crane-pulley'), pads,
      boomScale: g.scene.getObjectByName('bungee-boom').getWorldScale(g.camera.position.clone()).toArray(),
      crowd: g.scene.getObjectByName('bungee-spectators').persons,
      crowdShown: g.scene.getObjectByName('bungee-spectators').stats().shown,
      suspension: !!g.scene.getObjectByName('bungee-platform-suspension-cables'),
    };
  });
  assert.ok(Math.max(...craneGeometry.pads) <= 0.1, JSON.stringify(craneGeometry.pads));
  assert.deepEqual(craneGeometry.boomScale, [1, 1, 1]);
  assert.ok(craneGeometry.crowd >= 3, `bungee má mít pár diváků: ${craneGeometry.crowd}`);
  assert.ok(craneGeometry.crowdShown > 0, `dav musí být vykreslený: ${JSON.stringify(craneGeometry)}`);
  assert.ok(craneGeometry.suspension, 'koš musí být zavěšený z hlavy jeřábu');
  // The chassis is solid, boarding next to the control box and the landing spot stay free.
  const solid = await page.evaluate(() => {
    const g = window.game, y = g.player.pos.y, hit = (x, z) => g.collision.resolve(x, z, 0.35, y).hit;
    return { chassis: hit(400 - 4.4, -2235), start: hit(g.player.pos.x, g.player.pos.z), landing: hit(407, -2234) };
  });
  assert.deepEqual(solid, { chassis: true, start: false, landing: false });
  await page.waitForFunction(() => document.getElementById('hud-prompt')?.textContent?.includes('Bungee'), null, { timeout: 5000 * T });
  if (shots) {
    mkdirSync(shots, { recursive: true });
    await clearNotifications(page);
    await page.screenshot({ path: `${shots}/bungee-touch.png` });
  }

  const pressAction = async action => {
    const touchAction = action === 'KeyE' ? 'e' : action === 'KeyF' ? 'f' : null;
    if (touchAction) {
      await page.locator(`[data-touch="${touchAction}"]`).click();
      return;
    }
    const key = await page.evaluate(a => (window.game.input.bindings[a] ?? a).replace(/^Key/, '').toLowerCase(), action);
    await page.keyboard.press(key);
  };
  const advanceRide = seconds => page.evaluate(s => {
    // Advance fixed steps through the production controller: this keeps the browser test fast
    // without bypassing the interaction or rope physics.
    const g = window.game, b = g.attractions.bungee, steps = Math.round(s * 60);
    for (let i = 0; i < steps; i++) {
      g.offers.length = 0;
      b.update(1 / 60);
    }
    return { phase: b.phase, bounces: b.bounceCount, y: g.player.pos.y };
  }, seconds);
  const start = async () => {
    await pressAction('KeyE');
    await page.waitForFunction(() => window.game.hud.dialogOpen, null, { timeout: 5000 * T });
    const briefing = await page.locator('#dialog').innerText();
    assert.match(briefing, /50/);
    assert.match(briefing, /smyšlená/);
    await page.locator('#dialog button').first().click();
    await page.waitForFunction(() => window.game.attractions.bungee.phase === 'ascent', null, { timeout: 5000 * T });
  };

  await start();
  assert.equal(await page.evaluate(() => window.game.player.mode), 'cutscene');
  await advanceRide(15);
  await page.waitForTimeout(200);
  const halfwayHead = await page.evaluate(() => {
    const g = window.game, body = g.scene.getObjectByName('bungee-crane-head-body');
    body.geometry.computeBoundingBox();
    const b = body.geometry.boundingBox;
    return { size: [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z], scale: g.scene.getObjectByName('bungee-crane-head').getWorldScale(g.camera.position.clone()).toArray() };
  });
  await advanceRide(16);
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => window.game.attractions.bungee.phase), 'ready');
  assert.deepEqual(halfwayHead.size, craneGeometry.head.size);
  assert.ok(halfwayHead.scale.every(v => Math.abs(v - 1) < 1e-4), JSON.stringify(halfwayHead));
  const topHead = await page.evaluate(() => {
    const g = window.game, body = g.scene.getObjectByName('bungee-crane-head-body');
    body.geometry.computeBoundingBox();
    const b = body.geometry.boundingBox;
    return { size: [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z], scale: g.scene.getObjectByName('bungee-crane-head').getWorldScale(g.camera.position.clone()).toArray() };
  });
  assert.deepEqual(topHead.size, craneGeometry.head.size);
  assert.ok(topHead.scale.every(v => Math.abs(v - 1) < 1e-4), JSON.stringify(topHead));
  const atTop = await page.evaluate(() => {
    const g = window.game, b = g.attractions.bungee;
    // The test fast-forwards the lift without advancing the camera's real-time smoothing.
    g.rig.snap(); g.rig.update(1 / 60); g.camera.updateMatrixWorld(true);
    g.scene.getObjectByName('bungee-crane').updateMatrixWorld(true);
    const root = g.player.avatar.root, head = g.player.avatar.dims.height * g.player.avatar.scale;
    const feet = root.getWorldPosition(g.camera.position.clone());
    const project = p => p.project(g.camera).toArray();
    const headPoint = feet.clone().add(new feet.constructor(0, head, 0));
    return {
      platformHeight: g.player.pos.y - b.crane.groundY, status: b.status(),
      player: [g.player.pos.x, g.player.pos.y, g.player.pos.z], camera: [g.camera.position.x, g.camera.position.y, g.camera.position.z],
      target: [g.rig.target.x, g.rig.target.y, g.rig.target.z], yaw: g.rig.yaw, pitch: g.rig.pitch, distance: g.rig.distance,
      viewYaw: g.rig.viewYaw, viewPitch: g.rig.viewPitch, rigHeight: g.rig.height, targetDistance: g.rig.targetDistance,
      cameraDir: g.camera.getWorldDirection(g.camera.position.clone()).toArray(), cameraEuler: g.camera.rotation.toArray(),
      rootVisible: root.visible, rootWorld: feet.toArray(),
      projectedFeet: project(feet.clone()), projectedHead: project(headPoint),
      boomScale: g.scene.getObjectByName('bungee-boom').getWorldScale(g.camera.position.clone()).toArray(),
      viewClearance: Math.abs(g.player.pos.z - g.scene.getObjectByName('bungee-boom').getWorldPosition(g.camera.position.clone()).z),
      floorGap: g.player.pos.y - (g.scene.getObjectByName('bungee-platform').getWorldPosition(g.camera.position.clone()).y + 0.18),
      onGround: g.player.onGround,
      missionClear: document.getElementById('hud-mission').getBoundingClientRect().right <= document.getElementById('minimap').getBoundingClientRect().left,
    };
  });
  assert.ok(atTop.platformHeight >= 49 && atTop.platformHeight <= 51.5, JSON.stringify(atTop));
  assert.match(atTop.status, /50/);
  assert.ok(Math.abs(atTop.projectedFeet[0]) < 0.9 && Math.abs(atTop.projectedFeet[1]) < 0.9, JSON.stringify(atTop));
  assert.ok(Math.abs(atTop.projectedHead[0]) < 0.9 && Math.abs(atTop.projectedHead[1]) < 0.9, JSON.stringify(atTop));
  assert.ok(atTop.rootVisible, 'hráč v koši musí být viditelný');
  assert.ok(atTop.viewClearance > 1.5, 'paprsek kamery nesmí procházet výložníkem');
  assert.ok(Math.abs(atTop.floorGap) < 0.05 && atTop.onGround, 'postava stojí na podlaze koše');
  assert.ok(atTop.missionClear, 'dotykový stavový řádek musí být vlevo od minimapy');
  if (shots) {
    await clearNotifications(page);
    await page.evaluate(() => {
      const g = window.game, b = g.attractions.bungee;
      b.__shotUpdate = b.update; b.update = () => {};
      g.rig.setMode(65, 0, false); g.rig.distance = 65; g.rig.yaw = -Math.PI / 2; g.rig.pitch = 0.35;
      g.rig.target.set(410, b.crane.groundY + 27, -2232); g.rig.snap(); g.rig.update(1 / 60);
    });
    await page.waitForTimeout(100);
    await page.screenshot({ path: `${shots}/bungee-jeřáb-60m.png` });
    await page.evaluate(() => {
      const g = window.game, b = g.attractions.bungee;
      b.update = b.__shotUpdate; delete b.__shotUpdate;
      g.rig.setMode(9, 2, false); g.rig.yaw = -Math.PI / 2; g.rig.pitch = 0.42;
      g.rig.distance = g.rig.targetDistance = 9;
      g.rig.target.copy(g.player.pos); g.rig.snap(); g.rig.update(1 / 60);
    });
    await page.waitForTimeout(100);
    await page.screenshot({ path: `${shots}/bungee-platforma.png` });
  }

  await pressAction('KeyE');
  await page.waitForFunction(() => window.game.attractions.bungee.phase === 'jump', null, { timeout: 5000 * T });
  await page.evaluate(() => window.game.input.setVirtual('KeyD', 1));
  await advanceRide(2.5);
  await page.evaluate(() => window.game.input.setVirtual('KeyD', 0));
  await page.evaluate(() => { const g = window.game; g.rig.snap(); g.rig.update(1 / 60); g.camera.updateMatrixWorld(true); });
  await page.waitForTimeout(200);
  const visible = await page.evaluate(() => {
    const g = window.game;
    const rope = g.scene.getObjectByName('bungee-rope');
    const harness = g.player.avatar.root.getObjectByName('bungee-harness');
    return { rope: !!rope?.visible, harness: !!harness, gap: g.attractions.bungee.cordGap, draws: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles };
  });
  assert.equal(visible.rope, true);
  assert.equal(visible.harness, true);
  assert.ok(visible.gap < 0.005, `lano má končit na kroužku postroje, mezera ${visible.gap} m`);
  assert.ok(visible.draws <= 150 && visible.triangles <= 400_000, JSON.stringify(visible));
  console.log('Bungee swing main pass:', visible);
  if (shots) {
    await clearNotifications(page);
    await page.screenshot({ path: `${shots}/bungee-po.png` });
  }

  const lowestPoint = await page.evaluate(() => {
    const g = window.game, b = g.attractions.bungee;
    let minY = Infinity, at = null, steps = 0;
    for (; steps < 600 && b.phase === 'jump'; steps++) {
      g.offers.length = 0; b.update(1 / 60);
      if (g.player.pos.y < minY) { minY = g.player.pos.y; at = g.player.pos.clone(); }
      if (steps > 12 && b.session?.rope?.velocity.y > 0) break;
    }
    g.rig.target.copy(at ?? g.player.pos); g.rig.snap(); g.rig.update(1 / 60); g.camera.updateMatrixWorld(true);
    return { y: minY, playerY: g.player.pos.y, steps, phase: b.phase };
  });
  assert.ok(Number.isFinite(lowestPoint.y) && lowestPoint.phase === 'jump', JSON.stringify(lowestPoint));
  if (shots) {
    await page.waitForTimeout(100);
    await page.screenshot({ path: `${shots}/bungee-nejnizsi-bod.png` });
    await page.evaluate(() => {
      const g = window.game;
      g.rig.setMode(5, 1.5, false); g.rig.pitch = -0.02;
      g.rig.target.copy(g.player.pos); g.rig.snap(); g.rig.update(1 / 60); g.camera.updateMatrixWorld(true);
    });
    await page.waitForTimeout(100);
    await page.screenshot({ path: `${shots}/bungee-postroj.png` });
  }

  const english = await page.evaluate(() => {
    const g = window.game;
    g.setSettings({ ...g.settings, language: 'en' });
    return { lang: document.documentElement.lang, status: g.attractions.bungee.status() };
  });
  assert.equal(english.lang, 'en');
  assert.match(english.status, /Bungee/);
  await page.evaluate(() => window.game.setSettings({ ...window.game.settings, language: 'cs' }));

  await advanceRide(26);
  assert.equal(await page.evaluate(() => window.game.attractions.bungee.phase), 'lower');
  const swing = await page.evaluate(() => {
    const b = window.game.attractions.bungee;
    return { bounces: b.bounceCount, stretch: b.maxStretch, peakG: b.peakG };
  });
  assert.ok(swing.bounces >= 4, JSON.stringify(swing));
  assert.ok(swing.stretch > 15 && swing.stretch < 40, JSON.stringify(swing));
  assert.ok(swing.peakG > 2 && swing.peakG < 3.5, JSON.stringify(swing));

  await advanceRide(15);
  await page.waitForTimeout(200);
  await page.waitForFunction(() => !window.game.attractions.bungee.active && window.game.player.mode === 'foot', null, { timeout: 5000 * T });
  const landed = await page.evaluate(() => {
    const g = window.game, b = g.attractions.bungee;
    const floor = g.collision.groundAt(g.player.pos.x, g.player.pos.z, g.player.pos.y).y;
    return { phase: b.phase, y: g.player.pos.y, floor, harness: !!g.player.avatar.root.getObjectByName('bungee-harness') };
  });
  assert.equal(landed.phase, 'idle');
  assert.ok(Math.abs(landed.y - landed.floor) < 0.1, JSON.stringify(landed));
  assert.equal(landed.harness, false);

  // Cancelling before take-off must not leave a harness, cutscene, or hanging cord behind.
  await page.evaluate(([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z + 1.2, Math.PI / 2);
    g.rig.target.copy(g.player.pos); g.rig.snap();
  }, [control.x, control.z]);
  await page.waitForTimeout(500);
  await start();
  await pressAction('KeyF');
  await page.waitForFunction(() => !window.game.attractions.bungee.active, null, { timeout: 5000 * T });
  const cancelled = await page.evaluate(() => {
    const g = window.game;
    return { mode: g.player.mode, harness: !!g.player.avatar.root.getObjectByName('bungee-harness'), ropeVisible: !!g.scene.getObjectByName('bungee-rope')?.visible };
  });
  assert.deepEqual(cancelled, { mode: 'foot', harness: false, ropeVisible: false });
  assert.deepEqual(errors, []);
  console.log(`✓ Bungee: 50 m lift, ${swing.bounces} rebounds, ${swing.stretch.toFixed(1)} m max extension, controlled landing, cancel and CZ/EN without console errors`);
} finally {
  await browser.close();
}
