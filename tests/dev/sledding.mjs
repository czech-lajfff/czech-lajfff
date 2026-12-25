// Skutečný terén, hráčův vstup a streamované kolize. Čekání nezávislé na FPS.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 }, locale: 'cs-CZ', hasTouch: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const weatherRequests = [];
  await page.route(/api\.open-meteo\.com/, route => {
    weatherRequests.push(route.request().url());
    return route.abort();
  });
  await fixClock(page, [2026, 1, 16]);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  url.searchParams.set('touch', '1');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180_000 });
  await page.waitForFunction(() => window.game.started, null, { timeout: 30_000 * T });
  const ev = (fn, a) => page.evaluate(fn, a);
  const settle = (n = 0.1) => ev(n => window.game.waitSim(n), n);
  const sites = await ev(async () => (await import('/src/player/sledSites.ts')).SLED_SITES);
  const weather = async (type, cover, hour = 12) => {
    await ev(({ type, cover, hour }) => {
      const g = window.game;
      g.time.setDate(2026, 1, 16);
      g.time.seconds = hour * 3600;
      g.time.paused = true;
      g.city.weather.force(type, 48, true);
      if (cover !== undefined) g.city.weather.snowCover = cover;
      g.city.weather.wet = 0;
    }, { type, cover, hour });
    await settle(0.25);
  };
  const atStart = async ({ x, z, yaw }) => {
    await ev(({ x, z, yaw }) => {
      const g = window.game;
      g.player.spawn(x, z, yaw);
      g.rig.yaw = yaw;
      g.rig.target.copy(g.player.pos);
      g.rig.snap();
    }, { x, z, yaw });
    await page.waitForFunction(({ x, z }) => {
      const w = window.game.world;
      return w.isAreaLoaded(x, z, 120) && w.pendingApply === 0;
    }, { x, z }, { timeout: 45_000 * T });
    await settle();
  };
  const prompt = () => page.locator('#hud-prompt.show').allTextContents();
  await ev(() => {
    const g = window.game;
    g.setSettings({ ...g.settings, bindings: { ...g.settings.bindings, KeyE: 'KeyJ' } });
  });
  const pressE = () => page.keyboard.press('KeyJ');
  const touchE = () => page.locator('#touch [data-touch=e]').tap();
  const readRide = () => ev(() => {
    const m = window.game.sledding.motion;
    return m && { x: m.x, y: m.y, z: m.z, speed: m.speed, phase: m.phase, reason: m.reason };
  });
  const ride = () => ev(async () => {
    const g = window.game, m = g.sledding.motion;
    if (!m) throw Error('Nástup se nezdařil');
    const { x, y, z } = m;
    let peak = 0;
    for (let n = 0; n < 100 && m.phase === 'sliding'; n++) {
      await g.waitSim(0.25);
      peak = Math.max(peak, m.speed);
    }
    return { d: Math.hypot(m.x - x, m.z - z), drop: y - m.y, peak: 3.6 * peak, phase: m.phase, reason: m.reason };
  });

  await atStart(sites[0]);
  await weather('clear', 0);
  assert.doesNotMatch((await prompt()).join(), /Nasednout na sáně/);
  assert.equal(await readRide(), null);
  await weather('snow'); // force() nastaví i pokrývku, není třeba čekat na sněžení.
  await weather('clear'); // naopak jasno samo o sobě ležící sníh nemaže.
  assert.match((await prompt()).join(), /Nasednout na sáně.*Petřín/);

  for (const [site, minD, minDrop] of [[sites[0], 82, 13], [sites[1], 35, 9]]) {
    await atStart(site);
    await weather('snow', 0.5);
    assert.match((await prompt()).join(), /Nasednout na sáně/);
    await pressE();
    await settle();
    const result = await ride();
    console.log(site.id, result);
    assert.equal(result.phase, 'stopped');
    assert.ok(result.d >= minD && result.drop >= minDrop, JSON.stringify(result));
    assert.ok(result.peak >= 20 && result.peak <= 29);
    assert.match((await prompt()).join(), /Vstát a táhnout sáně/);
    await touchE();
    await settle();
    assert.equal(await readRide(), null);
    const pulled = await ev(async yaw => {
      const g = window.game, p = g.player, oldY = p.pos.y;
      g.rig.yaw = yaw + Math.PI;
      g.input.setVirtual('KeyW', 1);
      await g.waitSim(2.5);
      g.input.setVirtual('KeyW', 0);
      const m = g.scene.getObjectByName('sled');
      return { visible: m.visible, y: p.pos.y - oldY, dist: m.position.distanceTo(p.pos) };
    }, site.yaw);
    assert.ok(pulled.visible && pulled.y > 0.15 && pulled.dist > 1, JSON.stringify(pulled));
  }

  // Po setmění zůstává varování. Překážku vložíme přes skutečný index lamp,
  // nikoli podvržením výsledku kolize či rychlosti.
  const site = sites[1];
  await atStart(site);
  await weather('snow', 0.5, 23);
  assert.match((await prompt()).join(), /za tmy/);
  await ev(({ x, z, yaw }) => {
    const g = window.game, lx = x + Math.sin(yaw) * 11, lz = z + Math.cos(yaw) * 11;
    g.city.lamps.addFixed('test:sled-pole', [{ x: lx, z: lz, y: g.terrain.heightAt(lx, lz) }]);
  }, site);
  await pressE();
  await settle();
  const impact = await ride();
  console.log('náraz do lampy', impact);
  assert.equal(impact.phase, 'fallen');
  assert.equal(impact.reason, 'impact');
  assert.ok(impact.d > 9.5 && impact.d < 11);
  await settle(1.0);
  assert.equal(await readRide(), null);
  await ev(() => window.game.city.lamps.removeChunk('test:sled-pole'));
  await atStart(site);
  await weather('snow', 0.5);

  // Prkno má přednost před nabídkou sání, přechod venku během fade nepovolí nástup.
  await page.keyboard.press('KeyB');
  await settle();
  assert.ok(await ev(() => !!window.game.skateboard.motion));
  await pressE();
  await settle();
  assert.equal(await readRide(), null);
  await page.keyboard.press('KeyB');
  await atStart(site);
  await ev(() => { window.game.fading = true; });
  await pressE();
  await settle();
  assert.equal(await readRide(), null);
  await ev(() => { window.game.fading = false; });
  await settle();

  // Standardní gamepad: X/čtverec pouze pro vybranou nabídku sání, levá páčka řídí a brzdí.
  await ev(() => {
    const pad = window.testPad = { index: 0, mapping: 'standard', buttons: [{}, {}, { pressed: true }], axes: [0, 0] };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
    const connected = new Event('gamepadconnected');
    Object.defineProperty(connected, 'gamepad', { value: pad });
    window.dispatchEvent(connected);
  });
  await settle(0.5);
  const controlled = await ev(async () => {
    const g = window.game, m = g.sledding.motion;
    const at = { yaw: m.yaw, speed: m.speed };
    let boarded = false;
    const talk = g.talk.update.bind(g.talk);
    g.talk.update = () => {
      talk();
      g.offerInteraction({ key: 'KeyF', dist: 0, label: 'Kolo', action: () => { boarded = true; } });
    };
    g.input.press('KeyF');
    window.testPad.axes = [0.8, 1];
    await g.waitSim(0.35);
    g.talk.update = talk;
    return { steer: m.yaw - at.yaw, before: at.speed, after: m.speed, boarded };
  });
  assert.equal(controlled.boarded, false);
  assert.ok(controlled.steer > 0.08 && controlled.after < controlled.before, JSON.stringify(controlled));
  assert.equal((await ride()).phase, 'stopped');
  assert.match((await prompt()).join(), /Vstát a táhnout sáně/); // držené X nevystoupí samo
  await ev(() => { window.testPad.buttons[2].pressed = false; });
  await settle();
  await ev(() => { window.testPad.buttons[2].pressed = true; });
  await settle();
  assert.equal(await readRide(), null);
  await ev(() => {
    window.testPad.buttons[2].pressed = false;
    window.testPad.axes = [0, 0];
  });

  await atStart(site);
  await touchE();
  await settle(0.35);
  assert.equal((await readRide())?.phase, 'sliding');
  await ev(() => { window.game.city.weather.snowCover = 0; });
  await settle();
  assert.equal(await readRide(), null);
  assert.equal(await ev(() => window.game.scene.getObjectByName('sled').visible), false);

  // Save skutečně přes localStorage a reload. Za jízdy se zapisuje poloha, ne rozjeté sáně.
  await atStart(site);
  await weather('snow', 0.5);
  await touchE();
  await settle(0.6);
  const saved = await ev(() => {
    const g = window.game;
    if (g.sledding.motion?.phase !== 'sliding') throw Error('Sáně před uložením nejedou');
    if (!g.save()) throw Error('Nepodařilo se uložit hru');
    g.setPaused(true); // beforeunload může uložit znovu; poloha už se nesmí změnit.
    return [g.player.pos.x, g.player.pos.z];
  });
  await page.reload();
  await startGame(page, { buttonTimeout: 180_000 });
  await page.waitForFunction(() => window.game.started, null, { timeout: 30_000 * T });
  await settle();
  const restored = await ev(() => {
    const { player: p, scene } = window.game;
    return { mode: p.mode, pos: [p.pos.x, p.pos.z], speed: p.speed, sled: !!scene.getObjectByName('sled') };
  });
  assert.equal(restored.mode, 'foot');
  assert.equal(restored.speed, 0);
  assert.equal(restored.sled, false);
  assert.ok(Math.hypot(restored.pos[0] - saved[0], restored.pos[1] - saved[1]) < 0.2, JSON.stringify({ saved, restored }));
  assert.deepEqual(weatherRequests, []);
  assert.deepEqual(errors, []);
  console.log('✓ sníh a zbytková pokrývka, dvě jízdy, tažení, varování za tmy, náraz, prkno, fade, gamepad, dotyk a save; bez sítě počasí a chyb v konzoli');
} finally {
  await browser.close();
}
