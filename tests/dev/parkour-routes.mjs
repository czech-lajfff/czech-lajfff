// Playable time trials, one instanced gate batch, custom route codes, and personal-best persistence.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';

const shots = process.env.PARKOUR_SCREENSHOT_DIR ?? 'test-results/parkour';
if (shots) mkdirSync(shots, { recursive: true });
const url = gameUrl();
url.searchParams.set('quality', 'low');
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 }, locale: 'cs-CZ', reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
  await fixClock(page);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page, { input: 'mouse', buttonTimeout: 30_000, ready: false });
  await clearWeather(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 30_000 * T });
  const setup = await page.evaluate(async () => {
    const g = window.game;
    await g.roads.ready;
    const verifiedCourses = g.parkour.courses.map(course => {
      let previous = course.start;
      const legs = course.gates.map(gate => {
        const next = { x: (gate.a.x + gate.b.x) / 2, z: (gate.a.z + gate.b.z) / 2, y: (gate.minY + gate.maxY) / 2 };
        const ground = g.collision.groundAt(next.x, next.z, Infinity);
        const walk = g.roads.graph?.routeXZ(previous.x, previous.z, next.x, next.z, 'foot', 30)?.length ?? null;
        previous = next;
        return { walk, water: ground.water, x: next.x, z: next.z };
      });
      return { id: course.id, count: course.gates.length, legs };
    });
    const course = g.parkour.courses.find(item => item.id === 'letna-promenada');
    if (!course) throw new Error('Letenská trasa chybí');
    g.city.weather.force('clear', 24, true);
    g.time.setDate(2026, 6, 15); g.time.seconds = 12 * 3600;
    g.player.spawn(course.start.x, course.start.z, 0);
    g.rig.follow = false;
    g.rig.yaw = Math.atan2(-(course.gates[0].b.z - course.gates[0].a.z), course.gates[0].b.x - course.gates[0].a.x);
    g.rig.pitch = 0.16; g.rig.targetDistance = 11; g.rig.distance = 11;
    g.rig.target.copy(g.player.pos); g.rig.snap();
    return { start: { ...course.start }, id: course.id, gates: course.gates.length, yaw: g.rig.yaw, verifiedCourses };
  });
  assert.equal(setup.verifiedCourses.length, 4);
  for (const course of setup.verifiedCourses) {
    assert.ok(course.count >= 3, `${course.id} nemá dost bran`);
    assert.ok(course.legs.every(leg => leg.walk !== null && !leg.water), `${course.id}: pěší cesta chybí nebo vede vodou`);
  }
  await page.waitForFunction(({ start }) => window.game.world.isAreaLoaded(start.x, start.z, 110)
    && window.game.parkour.visibleGateCount >= 4, setup, { timeout: 90_000 * T, polling: 100 });
  assert.equal(await page.evaluate(() => window.game.parkour.gateBatch.isInstancedMesh), true);
  assert.equal(await page.evaluate(() => window.game.scene.children.filter(item => item.name === 'parkour-hologram-gates').length), 1,
    'všechny brány patří do jedné instancované sítě');
  // Dál od startu ani mimo běh brány město nezdobí.
  await page.evaluate(({ start }) => window.game.player.spawn(start.x + 40, start.z, 0), setup);
  await page.waitForFunction(() => window.game.parkour.visibleGateCount === 0, null,
    { timeout: 15_000 * T });
  await page.evaluate(({ start }) => {
    const g = window.game;
    g.player.spawn(start.x, start.z, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, setup);
  await page.waitForFunction(() => window.game.parkour.visibleGateCount >= 4, null,
    { timeout: 15_000 * T });

  const waitForRender = async () => {
    const frame = await page.evaluate(() => window.game.renderer.info.render.frame);
    await page.waitForFunction(previous => window.game.renderer.info.render.frame > previous, frame,
      { timeout: 15_000 * T });
  };
  if (shots) {
    await page.waitForFunction(({ start: { x, z } }) => {
      const g = window.game, rect = g.terrain.detail?.rect;
      return rect && x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ
        && !g.world.pendingApply && !g.detail.busy && !g.detail.dirty && !g.terrain.uploading;
    }, setup, { timeout: 15_000 * T });
    await page.evaluate(() => {
      window.game.parkour.gateBatch.visible = false;
      document.querySelector('#hud-notify')?.replaceChildren();
    });
    await waitForRender();
    await page.screenshot({ path: `${shots}/pred-letna.png` });
  }

  await page.waitForFunction(() => document.querySelector('#hud-prompt')?.textContent.includes('Zahájit trasu: Letenská promenáda'), null,
    { timeout: 15_000 * T });
  await page.keyboard.press('e');
  await page.waitForFunction(() => window.game.sport.current?.state === 'active', null, { timeout: 15_000 * T });
  await page.waitForFunction(() => !document.querySelector('#hud-sport')?.hidden, null, { timeout: 15_000 * T });
  assert.equal(await page.locator('#hud-sport').isVisible(), true, 'čas a příští brána jsou vidět v HUD');
  if (shots) {
    await page.waitForFunction(() => window.game.parkour.gateBatch.visible
      && window.game.parkour.visibleGateCount > 0, null, { timeout: 15_000 * T });
    await waitForRender();
    await page.screenshot({ path: `${shots}/po-letna.png` });
    const boxes = await page.evaluate(() => ['#hud-sport', '#hud-notify'].map(q => { const r = document.querySelector(q).getBoundingClientRect(); return [r.top, r.bottom, r.height]; }));
    assert.ok(!boxes[1][2] || boxes[1][0] >= boxes[0][1], `oznámení překrývá časomíru: ${JSON.stringify(boxes)}`);
  }
  const fixed = await page.evaluate(() => {
    const g = window.game, run = g.sport.current;
    g.paused = true;
    const move = (target) => {
      const from = g.player.pos.clone();
      const steps = Math.max(1, Math.ceil(from.distanceTo(target) / 0.35));
      for (let i = 1; i <= steps; i++) {
        g.player.pos.lerpVectors(from, target, i / steps);
        g.simTime += 0.05;
        const result = g.sport.update();
        if (result) return result;
      }
      return null;
    };
    let result = null;
    for (const gate of run.route.gates) {
      const target = { x: (gate.a.x + gate.b.x) / 2, y: (gate.minY + gate.maxY) / 2, z: (gate.a.z + gate.b.z) / 2 };
      result = move(target) ?? result;
      if (g.sport.current?.state !== 'active') break;
    }
    const records = g.sport.serialize();
    g.paused = false;
    return { result, run: g.sport.current, records };
  });
  assert.equal(fixed.run.state, 'done', JSON.stringify(fixed.run));
  assert.ok(fixed.result.seconds > 0 && fixed.result.seconds < 60);
  assert.equal(fixed.records.routeTimes['letna-promenada'], fixed.result.seconds);
  assert.equal(await page.evaluate(() => window.game.save()), true);

  // The editor stores the player's position and heading, checks the pedestrian network, and survives export/import.
  const openPhone = () => page.evaluate(() => { if (!window.game.phone.open) window.game.phone.toggle(true); });
  const closePhone = () => page.evaluate(() => { if (window.game.phone.open) window.game.phone.toggle(false); });
  const editor = await page.evaluate(() => {
    const course = window.game.parkour.courses.find(item => item.id === 'letna-promenada');
    const first = course.gates[0], dx = first.b.x - first.a.x, dz = first.b.z - first.a.z;
    const h = Math.atan2(-dz, dx);
    const forwardX = Math.sin(h), forwardZ = Math.cos(h);
    return { x: course.start.x, z: course.start.z, h, first: { x: course.start.x + forwardX * 5, z: course.start.z + forwardZ * 5 }, second: { x: course.start.x + forwardX * 10, z: course.start.z + forwardZ * 10 } };
  });
  await openPhone();
  await page.locator('#phone [data-a="parkour"]').click();
  await page.locator('#phone [data-a="parkour-mark"][data-v="letna-promenada"]').click();
  const waypoint = await page.evaluate(() => window.game.maps.waypoint);
  assert.ok(Math.hypot(waypoint.x - setup.start.x, waypoint.z - setup.start.z) < 0.1);
  await closePhone();
  await page.evaluate(({ x, z, h }) => window.game.player.spawn(x, z, h), editor);
  await openPhone();
  await page.locator('#phone [data-a="parkour"]').click();
  await page.locator('#phone [data-a="parkour-new"]').click();
  await closePhone();
  await page.evaluate(({ first, h }) => window.game.player.spawn(first.x, first.z, h), editor);
  await openPhone();
  await page.locator('#phone [data-a="parkour"]').click();
  await page.locator('#phone [data-a="parkour-add"]').click();
  await closePhone();
  await page.evaluate(({ second, h }) => window.game.player.spawn(second.x, second.z, h), editor);
  await openPhone();
  await page.locator('#phone [data-a="parkour"]').click();
  await page.locator('#phone [data-a="parkour-add"]').click();
  await page.locator('#phone [data-a="parkour-check"]').click();
  assert.equal(await page.locator('#parkour-export').count(), 1,
    `kód se nevytvořil: ${await page.locator('[data-parkour-status]').textContent()}`);
  const code = await page.locator('#parkour-export').inputValue();
  assert.match(code, /^PLR1\.[A-Za-z0-9_-]+\.[0-9A-F]{4}$/);
  assert.ok(code.length < 260, `kód má ${code.length} znaků`);
  const courseBeforeImport = await page.evaluate(() => window.game.parkour.currentCustom);
  assert.equal(courseBeforeImport.gates.length, 2);
  assert.ok(Math.hypot(courseBeforeImport.gates[0].a.x + courseBeforeImport.gates[0].b.x - editor.first.x * 2,
    courseBeforeImport.gates[0].a.z + courseBeforeImport.gates[0].b.z - editor.first.z * 2) < 0.2,
  'brána je přesně na místě, kde hráč stál');
  await page.locator('#parkour-import').fill(code);
  await page.locator('#phone [data-a="parkour-import"]').click();
  const imported = await page.evaluate(() => window.game.parkour.currentCustom);
  assert.equal(imported.id, courseBeforeImport.id);
  assert.equal(imported.validated, true);

  await page.locator('#parkour-import').fill('tohle-neni-kod');
  await page.locator('#phone [data-a="parkour-import"]').click();
  assert.match(await page.locator('[data-parkour-status]').textContent(), /Kód nemá platný formát/);
  await closePhone();
  await page.evaluate(({ x, z, h }) => window.game.player.spawn(x, z, h), { x: editor.x, z: editor.z, h: editor.h });
  await openPhone();
  await page.locator('#phone [data-a="parkour"]').click();
  await page.locator('#phone [data-a="parkour-play"]:not([disabled])').click();
  await page.waitForFunction(() => window.game.sport.current?.state === 'active'
    && window.game.sport.current.route.id.startsWith('custom-'), null, { timeout: 15_000 * T });
  const custom = await page.evaluate(() => {
    const g = window.game, run = g.sport.current;
    g.paused = true;
    let result = null;
    for (const gate of run.route.gates) {
      const target = { x: (gate.a.x + gate.b.x) / 2, y: (gate.minY + gate.maxY) / 2, z: (gate.a.z + gate.b.z) / 2 };
      const from = g.player.pos.clone(), steps = Math.max(1, Math.ceil(from.distanceTo(target) / 0.3));
      for (let i = 1; i <= steps; i++) {
        g.player.pos.lerpVectors(from, target, i / steps); g.simTime += 0.05;
        const done = g.sport.update(); if (done) result = done;
      }
    }
    const records = g.sport.serialize(); g.paused = false;
    return { result, records };
  });
  assert.ok(custom.result?.seconds > 0);
  assert.ok(Object.hasOwn(custom.records.routeTimes, imported.id));
  await page.locator('#phone [data-a="parkour-check"]').click();
  assert.match(await page.locator('#phone').textContent(), /rekord/, 'telefon po dokončení ukáže osobní rekord vlastní trasy');
  assert.equal(await page.evaluate(() => window.game.save()), true);
  assert.deepEqual(errors, [], `chyby v prohlížeči: ${errors.join('; ')}`);
  console.log(`✓ čtyři trasy, Letná ${fixed.result.seconds.toFixed(2)} s, vlastní kód ${code.length} znaků, import i místní rekord; bez chyb v konzoli`);
} finally {
  await browser.close();
}
