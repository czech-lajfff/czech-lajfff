import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { waitGameProgress } from '../lib/start-game.mjs';

const base = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
const shots = process.env.CAMERA_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const browser = await launchBrowser();
const errors = [];
const panel = '#god-camera-view[open]';
const cameraSlot = 'prague-life-free-camera-save';
const realSlot = 'prague-life-save';
const godSlot = 'prague-life-god-save';
const sentinel = '{"sentinel":"free-camera-does-not-write-this-slot"}';

async function open(mode, touch) {
  const page = await browser.newPage({
    viewport: touch ? { width: 640, height: 360 } : { width: 900, height: 540 },
    hasTouch: touch, isMobile: touch, locale: 'cs-CZ', reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(180_000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  await page.addInitScript(({ realSlot, sentinel }) => localStorage.setItem(realSlot, sentinel), { realSlot, sentinel });
  const url = new URL(base);
  url.searchParams.set('mode', mode);
  url.searchParams.set('quality', 'low');
  url.searchParams.set('lang', 'cs');
  await page.goto(url.href);
  await waitGameProgress(page, { timeout: 180_000 });
  await checkRenderer(page);
  return page;
}

const position = page => page.evaluate(() => ({
  position: game.player.pos.toArray(),
  camera: game.camera.position.toArray(),
  center: game.viewCenter?.toArray(),
  glError: game.renderer.getContext().getError(),
}));

async function moveTouch(page, selector, from, to) {
  const box = await page.locator(selector).boundingBox();
  assert.ok(box);
  const cdp = await page.context().newCDPSession(page);
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const start = { x: x + from[0], y: y + from[1] };
  await send('touchStart', [start]);
  if (from[0] !== to[0] || from[1] !== to[1])
    await send('touchMove', [{ x: x + to[0], y: y + to[1] }]);
  return async () => { await send('touchEnd', []); await cdp.detach(); };
}

const horizontal = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

async function flight(touch) {
  const page = await open('free-camera', touch);
  await page.waitForSelector(panel);
  const before = await position(page);
  const oldGround = await page.evaluate(() => game.terrain.heightAt(game.camera.position.x, game.camera.position.z));
  const climb = touch
    ? await moveTouch(page, panel + ' [data-key="KeyE"]', [0, 0], [0, 0])
    : (await page.keyboard.down('e'), () => page.keyboard.up('e'));
  await page.waitForFunction(y => game.camera.position.y > y + 100, oldGround);
  await climb();

  if (touch) {
    await page.locator(panel + ' input').tap();
    await page.locator(panel + ' input').fill('30');
    const beforeLook = await page.evaluate(() => game.camera.quaternion.toArray());
    const releaseLook = await moveTouch(page, panel + ' .fly-look', [0, 0], [18, 0]);
    await page.waitForFunction(q => Math.abs(game.camera.quaternion.toArray().reduce((dot, v, i) => dot + v * q[i], 0)) < 0.999, beforeLook);
    await releaseLook();
  } else {
    await page.locator(panel).click({ position: { x: 450, y: 270 } });
    await page.waitForFunction(() => document.pointerLockElement?.id === 'god-camera-view');
    await page.mouse.wheel(0, -100);
    await page.waitForFunction(() => document.querySelector('#god-camera-view input').valueAsNumber > 18);
    // Zpomalování kroků kolečka ověřil předchozí krok. Na dlouhý přelet stačí nejvyšší nastavení.
    await page.locator(panel + ' input').evaluate(el => {
      el.value = el.max;
      el.dispatchEvent(new Event('input'));
    });
    await page.keyboard.down('Shift');
  }

  const elevated = await position(page);
  const forward = touch
    ? await moveTouch(page, panel + ' .fly-move', [0, 0], [0, -45])
    : (await page.keyboard.down('w'), () => page.keyboard.up('w'));
  await page.waitForFunction(p => Math.hypot(game.camera.position.x - p[0], game.camera.position.z - p[2]) > 2000, elevated.camera);
  await forward();
  const far = await position(page);
  assert.deepEqual(far.position, before.position);
  assert.deepEqual(far.center, far.camera);
  assert.equal(far.glError, 0);
  if (shots) await page.screenshot({ path: `${shots}/prelet-${touch ? 'dotyk' : 'pocitac'}.png` });
  assert.equal(await page.evaluate(() => game.save()), true);
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), cameraSlot);
  assert.equal(saved.mode, 'free-camera');
  assert.ok(horizontal([saved.pos[0], 0, saved.pos[1]], before.position) < 1);

  const back = touch
    ? await moveTouch(page, panel + ' .fly-move', [0, 0], [0, 45])
    : (await page.keyboard.down('s'), () => page.keyboard.up('s'));
  await page.waitForFunction(p => Math.hypot(game.camera.position.x - p[0], game.camera.position.z - p[2]) < 160, elevated.camera);
  await back();
  if (!touch) await page.keyboard.up('Shift');
  const returned = await position(page);
  assert.deepEqual(returned.position, before.position);
  assert.equal(returned.glError, 0);
  assert.equal(await page.evaluate(k => localStorage.getItem(k), realSlot), sentinel);
  console.log(touch ? 'dotyk' : 'počítač', {
    tam: Math.round(horizontal(elevated.camera, far.camera)),
    zpet: Math.round(horizontal(far.camera, returned.camera)),
    player: returned.position,
  });
  await page.close();
}

const pauseButton = (page, action) => page.locator(`#pause [data-act="${action}"]`);
const parkedTitle = '#loading.title-parked';

async function park(page) {
  await pauseButton(page, 'title').click();
  await page.waitForSelector(parkedTitle);
  assert.equal(await page.evaluate(() => game.atTitle && game.city.weatherSuspended), true);
  assert.equal(await page.locator(panel).count(), 0);
}

async function resumeTitle(page) {
  await page.locator(parkedTitle + ' #start-btn').click();
  await page.locator(parkedTitle).waitFor({ state: 'detached' });
  await waitGameProgress(page, { timeout: 180_000 });
}

async function switchMode(page, mode) {
  await page.locator(`${parkedTitle} [data-mode="${mode}"]`).click();
  assert.equal(await page.locator('dialog.title-switch[open]').count(), 0);
  await page.locator(parkedTitle + ' #title-launch-selected').click();
  await Promise.all([
    page.waitForEvent('domcontentloaded'),
    page.locator('dialog.title-switch[open] .primary').click(),
  ]);
  await page.waitForURL(url => url.searchParams.get('mode') === mode);
  await waitGameProgress(page, { timeout: 180_000 });
}

async function parkedCamera(touch) {
  const page = await open('free-camera', touch);
  await page.waitForSelector(panel);
  const initial = await position(page);
  await page.evaluate(() => { window.__cameraSession = game; });
  const forward = () => touch
    ? moveTouch(page, panel + ' .fly-move', [0, 0], [0, -38])
    : page.keyboard.down('w').then(() => () => page.keyboard.up('w'));
  let release = await forward();
  await page.waitForFunction(p => Math.hypot(game.camera.position.x - p[0], game.camera.position.z - p[2]) > 25, initial.camera);
  await release();
  await page.locator(panel + ' .fly-pause').click();
  const stopped = await position(page);
  await park(page);
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), cameraSlot);
  assert.equal(saved.mode, 'free-camera');
  assert.ok(horizontal([saved.pos[0], 0, saved.pos[1]], initial.position) < 1);

  await resumeTitle(page);
  await page.waitForSelector(panel);
  assert.equal(await page.evaluate(() => window.__cameraSession === game && !game.city.weatherSuspended), true);
  assert.deepEqual((await position(page)).camera, stopped.camera);
  release = await forward();
  await page.waitForFunction(p => Math.hypot(game.camera.position.x - p[0], game.camera.position.z - p[2]) > 25, stopped.camera);
  await release();
  assert.deepEqual((await position(page)).position, initial.position);
  await page.locator(panel + ' .fly-pause').click();
  await pauseButton(page, 'help').click();
  await page.locator(panel + ' .fly-help').waitFor();
  console.log(touch ? 'Dotyk po návratu z nabídky funguje.' : 'Klávesnice po návratu z nabídky funguje.');

  if (!touch) {
    await page.locator(panel + ' .fly-pause').click();
    await park(page);
    const beforeSwitch = await page.evaluate(key => localStorage.getItem(key), cameraSlot);
    await switchMode(page, 'sports');
    assert.equal(await page.evaluate(() => game.gameMode), 'sports');
    assert.equal(await page.evaluate(() => game.save()), true);
    const sports = await page.evaluate(() => JSON.parse(localStorage.getItem('prague-life-sports-save')));
    assert.equal(sports.mode, 'sports');
    assert.equal(await page.evaluate(key => localStorage.getItem(key), cameraSlot), beforeSwitch);
    await page.keyboard.press('Escape');
    await park(page);
    await switchMode(page, 'free-camera');
    await page.waitForSelector(panel);
    assert.ok(horizontal((await position(page)).position, initial.position) < 1);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), cameraSlot), beforeSwitch);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), realSlot), sentinel);
    console.log('Přechod do Sportů a zpět načetl vlastní uložené postupy.');
  }
  await page.close();
}

async function godReturn() {
  const page = await open('god', false);
  await page.waitForFunction(() => game.canOpenGodCamera);
  const before = await position(page);
  await page.keyboard.press('F2');
  await page.locator('#god-camera').click();
  await page.waitForSelector(panel);
  await page.keyboard.down('e');
  await page.keyboard.down('w');
  await page.waitForFunction(p => Math.hypot(game.camera.position.x - p[0], game.camera.position.z - p[2]) > 450, before.camera);
  await page.keyboard.up('w');
  await page.keyboard.up('e');
  assert.deepEqual((await position(page)).position, before.position);
  assert.equal(await page.evaluate(() => game.save()), true);
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), godSlot);
  assert.ok(horizontal([saved.pos[0], 0, saved.pos[1]], before.position) < 1);
  await page.evaluate(() => {
    const g = game;
    const ready = g.world.travelReady.bind(g.world);
    const failed = g.world.travelFailed.bind(g.world);
    const update = g.world.update.bind(g.world);
    g.world.travelReady = (...args) => !window.__delayGodReturn && ready(...args);
    g.world.travelFailed = (...args) => window.__delayGodReturn || failed(...args);
    g.world.update = (...args) => {
      if (window.__godReturnFrames > 0 && --window.__godReturnFrames === 0) window.__delayGodReturn = false;
      return update(...args);
    };
    window.__delayGodReturn = true;
  });
  await page.locator(panel + ' .fly-close').click();
  await page.waitForFunction(() => game.spectatorReturn && game.waitingStreet);
  assert.deepEqual((await position(page)).position, before.position);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => game.pauseMenu.open && game.spectatorReturn);
  await page.locator('#pause [data-act="title"]').waitFor({ state: 'visible' });
  await page.locator('#pause [data-act="resume"]').click();
  await page.waitForFunction(() => game.spectatorReturn && game.waitingStreet && !game.pauseMenu.open);
  await page.evaluate(() => { game.spectatorReturn = performance.now() - 1; });
  await page.waitForFunction(() => game.pauseMenu.open && game.spectatorReturn);
  assert.deepEqual((await position(page)).position, before.position);
  await park(page);
  await page.evaluate(() => {
    window.__godReturnFrames = 3;
    window.__parkedGod = game;
  });
  await resumeTitle(page);
  await page.waitForFunction(() => window.__parkedGod === game && !game.spectatorReturn && !game.waitingStreet && !game.pauseMenu.open);
  assert.ok(horizontal((await position(page)).position, before.position) < 1);
  await page.reload();
  await waitGameProgress(page, { timeout: 180_000 });
  assert.ok(horizontal((await position(page)).position, before.position) < 1);
  console.log('Božský režim: postava stála, návrat čekal na kolize a uložení se obnovilo.');
  await page.close();
}

try {
  const scenario = process.env.CAMERA_CASE;
  if (!scenario || scenario === 'desktop') await flight(false);
  if (!scenario || scenario === 'touch') await flight(true);
  if (!scenario || scenario === 'god') await godReturn();
  if (!scenario || scenario === 'parked-desktop') await parkedCamera(false);
  if (!scenario || scenario === 'parked-touch') await parkedCamera(true);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
