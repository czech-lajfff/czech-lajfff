// Od přístupu k Čertovce až k Sovovým mlýnům po pěší navigaci, s běžnými kolizemi hráče.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.env.KAMPA_WALK_SHOTS;
if (out) mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const timeout = 60_000 * T;
  const wait = (fn, arg) => page.waitForFunction(fn, arg, { timeout });
  const button = action => page.locator(`#phone button[data-a="${action}"]`);
  const guide = async () => {
    await page.evaluate(() => window.game.phone.toggle(true));
    await button('guide').click({ timeout });
  };
  await fixClock(page, [2026, 6, 15]);
  await page.goto(new URL('?quality=medium&lang=cs', process.env.GAME_URL ?? 'http://127.0.0.1:5196/').href);
  await startGame(page, { timeout });
  await checkRenderer(page);
  await wait(() => window.game.started && window.game.roads.graph && window.game.canTravel);
  console.log('✓ hra spustila pěší režim a načetla silniční graf');
  await page.evaluate(([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z);
    g.time.paused = true;
    g.time.seconds = 13 * 3600;
    g.city.weather.force('clear', 999, true);
    g.roads.nav.voice = false;
  }, toLocal(50.086002, 14.407919));
  await wait(() => {
    const g = window.game;
    return g.world.isAreaLoaded(-965, 275, 210) && g.world.pendingApply === 0;
  });
  console.log('✓ dlaždice Kampy načteny');
  const stops = await page.evaluate(async () => (await import('/src/missions/culturalWalkLogic.ts')).KAMPA_WALK_STOPS);

  await guide();
  console.log('✓ otevřen Průvodce');
  const section = page.locator('#phone section').filter({ hasText: 'Vycházka po Kampě' });
  assert.equal(await section.locator('summary').count(), 3);
  assert.deepEqual(await section.locator('a').evaluateAll(anchors => anchors.map(a => a.href)), stops.map(s => s.source));
  await section.locator('summary').first().click();
  assert.match(await section.innerText(), /umělý náhon/);
  await button('guide-kampa-go').click();
  await wait(() => window.game.maps.waypoint?.walk && !window.game.phone.open);

  // Pozastavení uvolní pouze cíl vycházky. Další spuštění pokračuje od prvního bodu.
  await guide();
  await button('guide-kampa-pause').click();
  await wait(() => !window.game.maps.waypoint);
  await button('guide-kampa-go').click();

  const look = [[50.08623, 14.40742], [50.08394, 14.40784], [50.08357, 14.40912]].map(ll => toLocal(...ll));
  for (const [i, stop] of stops.entries()) {
    await page.waitForFunction(stop => {
      const g = window.game, wp = g.maps.waypoint, nav = g.roads.nav, p = nav.route?.points;
      return wp?.walk && wp.x === stop.x && wp.z === stop.z && nav.target === wp && nav.mode === 'foot'
        && p && Math.hypot(p.at(-2) - stop.x, p.at(-1) - stop.z) < .3;
    }, stop, { timeout: 15_000 * T }).catch(async error => {
      const state = await page.evaluate(() => {
        const g = window.game, nav = g.roads.nav;
        return { wp: g.maps.waypoint, target: nav.target, mode: nav.mode, failedFor: nav.failedFor, point: nav.route?.points.slice(-2),
          pos: g.player.pos.toArray(), movement: g.player.mode, swimming: g.player.swimming };
      });
      throw new Error(stop.id + ' ' + JSON.stringify(state), { cause: error });
    });
    const walked = await page.evaluate(stop => {
      const g = window.game, p = g.player, { points: axis, length } = g.roads.nav.route;
      const points = [...axis];
      // Pěší cesta je širší než její osa v grafu. Sloupek uprostřed míjíme zprava.
      for (let i = 2; i + 2 < axis.length; i += 2) {
        let bollard = false;
        g.furniture.forEachNear(axis[i], axis[i + 1], .45, kind => { bollard ||= kind === 'bollard'; });
        if (!bollard) continue;
        const dx = axis[i + 2] - axis[i - 2], dz = axis[i + 3] - axis[i - 1];
        const step = Math.hypot(dx, dz);
        if (step < .1) continue;
        points[i] -= .85 * dz / step;
        points[i + 1] += .85 * dx / step;
      }
      let next = 2, travelled = 0, swam = false;
      g.input.setVirtual('KeyW', 1);
      try {
        for (let k = 0; k < 9000 && next < points.length; k++) {
          const dx = points[next] - p.pos.x, dz = points[next + 1] - p.pos.z;
          if (Math.hypot(dx, dz) < .44) { next += 2; continue; }
          const { x, z } = p.pos;
          p.update(.045, Math.atan2(dx, dz));
          swam ||= p.swimming;
          travelled += Math.hypot(x - p.pos.x, z - p.pos.z);
        }
      } finally { g.input.setVirtual('KeyW', 0); }
      return { distance: Math.hypot(p.pos.x - stop.x, p.pos.z - stop.z), travelled, length, next,
        vertices: points.length, swam, x: p.pos.x, z: p.pos.z };
    }, stop);
    assert.ok(!walked.swam && walked.next >= walked.vertices && walked.distance < .75 && walked.travelled >= walked.length * .9, JSON.stringify({ stop, walked }));
    const expected = stops[i + 1];
    await wait(next => {
      const wp = window.game.maps.waypoint;
      return next ? wp?.x === next.x && wp.z === next.z : wp === null;
    }, expected ?? null);
    console.log(`✓ ${stop.id}: ${walked.travelled.toFixed(1)} m pěšky, zbývá ${walked.distance.toFixed(2)} m k bodu`);

    if (i === 0) {
      const photo = await page.evaluate(async () => {
        const g = window.game;
        const { LANDMARKS } = await import('/src/data/landmarks.ts');
        const { toLocal } = await import('/src/geo/proj.ts');
        const lm = LANDMARKS.find(l => l.id === 'kampa'), [x, z] = toLocal(lm.lat, lm.lon);
        const camera = g.camera, p = g.player.pos;
        const oldPosition = camera.position.clone(), oldRotation = camera.quaternion.clone();
        camera.position.set(p.x, p.y + 1.65, p.z);
        camera.lookAt(x, g.collision.groundAt(x, z).y + (lm.photoHeight ?? 12), z);
        try { g.photo.shoot(); } finally { camera.position.copy(oldPosition); camera.quaternion.copy(oldRotation); }
        return g.photo.taken.has('kampa');
      });
      assert.equal(photo, true, 'Existující cíl fotopasu musí být z první zastávky dosažitelný');
    }

    if (out) {
      await page.evaluate(([x, z]) => {
        const g = window.game, p = g.player.pos;
        g.rig.update = () => {
          g.camera.position.set(p.x, p.y + 1.65, p.z);
          g.camera.lookAt(x, g.terrain.heightAt(x, z) + 1.9, z);
        };
        g.player.setVisible(false);
        document.getElementById('hud').style.visibility = 'hidden';
        document.getElementById('nav-panel').style.visibility = 'hidden';
      }, look[i]);
      await waitForSim(page, .35, Math.max(30_000, (.35) * 6000));
      await page.screenshot({ path: `${out}/${stop.id}.jpg`, type: 'jpeg', quality: 88 });
      await page.evaluate(() => {
        const g = window.game;
        delete g.rig.update;
        g.player.setVisible(true);
        document.getElementById('hud').style.visibility = '';
        document.getElementById('nav-panel').style.visibility = '';
      });
    }
  }

  await guide();
  assert.match(await section.innerText(), /Vycházka dokončena/);
  assert.ok(await button('guide-meet').isVisible(), 'V aplikaci zůstává k dispozici práce průvodce');
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLanguage('en'));
  const english = page.locator('#phone section').filter({ hasText: 'Kampa heritage walk' });
  await english.locator('summary').last().click();
  assert.match(await english.innerText(), /Walk complete/);
  assert.match(await english.innerText(), /A museum of modern art opened/);
  assert.equal(await english.getByRole('link', { name: /Source.*Sova Mills/ }).getAttribute('href'), stops.at(-1).source);
  await button('guide-kampa-go').click();
  await wait(() => window.game.maps.waypoint?.label === 'Čertovka by the Grand Priory Mill');
  assert.deepEqual(errors, [], errors.join('\n'));
  console.log('✓ fotopas, zdroje, čeština a angličtina, pauza, dokončení a nová vycházka');
} finally { await browser.close(); }
