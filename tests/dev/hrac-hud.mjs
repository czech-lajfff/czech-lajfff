// Regrese #217: v jedné relaci hry ověřit, kdo vlastní vstup, viditelnost a stav HUD.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 640 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 240000 });
  await checkRenderer(page);
  await page.click('#look-btn');
  const renderer = await page.evaluateHandle(() => window.game.lookMenu.preview.renderer);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.game.lookMenu.preview.raf), 0);
  await page.click('#look-btn');
  assert.ok(await page.evaluate(r => window.game.lookMenu.preview.renderer === r && window.game.lookMenu.preview.raf !== 0, renderer));
  await page.keyboard.press('Escape');
  await startGame(page);
  await page.waitForFunction(() => window.game.started);
  await page.waitForFunction(() => window.game.physics.ready, null, { timeout: 60000 });

  const hud = await page.evaluate(() => {
    const g = window.game, label = () => document.querySelector('#hud-ticket').textContent;
    g.time.seconds = 36007;
    g.time.setDate(2026, 12, 4);
    g.updateHud();
    const none = label(), date = document.querySelector('#hud-date').textContent;
    g.economy.buyTicket('30');
    g.time.setDate(2026, 12, 5);
    g.updateHud();
    const dateChanged = document.querySelector('#hud-date').textContent !== date;
    const bought = label() !== none && label() === g.economy.ticketLabel();
    g.time.seconds += 1800 - 1;
    g.updateHud();
    const last = label() !== none;
    g.time.seconds += 1;
    g.updateHud();
    return bought && last && label() === none && dateChanged;
  });
  assert.ok(hud, 'nákup, konec jízdenky a změna data');

  assert.ok(await page.evaluate(() => {
    const g = window.game, wall = g.attractions.lennon;
    wall.open();
    g.input.press('KeyM'); g.handleGlobalKeys(); g.input.endFrame();
    const guarded = g.input.uiOpen && !g.maps.bigOpen;
    g.toggleMap(true); wall.close();
    const mapOwnsInput = g.input.uiOpen;
    g.toggleMap(false);
    return guarded && mapOwnsInput && !g.input.uiOpen;
  }), 'mapa a kreslení sdílejí stav vstupu');

  await page.evaluate(() => {
    const g = window.game;
    window.lockCalls = 0;
    const lock = g.input.lock.bind(g.input);
    g.input.lock = () => { window.lockCalls++; lock(); };
    g.setPaused(true);
  });
  await page.waitForTimeout(400);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.game.paused);
  assert.equal(await page.evaluate(() => window.lockCalls), 0, 'Esc nežádá zámek');
  await page.evaluate(() => window.game.setPaused(true));
  await page.click('#pause [data-act="resume"]');
  assert.equal(await page.evaluate(() => window.lockCalls), 1, 'tlačítko žádá zámek');

  assert.ok(await page.evaluate(async () => {
    const g = window.game, ph = g.physics;
    const q = ph.props[0];
    ph.simulate(0, q.x, q.z, null);
    q.body.setTranslation({ x: q.x + 50, y: q.pos.y + 100, z: q.z }, true);
    ph.simulate(0, q.x, q.z, null);
    return q.body.isSleeping() && Math.abs(q.pos.y - q.body.translation().y) < 0.0001;
  }), 'uspaná rekvizita se kreslí na opravené výšce');

  await page.evaluate(() => {
    const g = window.game;
    g.attractions.tickets.set('zoo', 20261205);
    g.player.spawn(-762, -3172, 0);
  });
  await page.waitForFunction(() => window.game.attractions.zoo.built, null, { timeout: 150000 });
  assert.ok(await page.evaluate(() => {
    const g = window.game, z = g.attractions.zoo, an = z.animals.find(a => a.sp === 'sealion');
    const y = g.collision.groundAt(an.x, an.z).y + 1, cam = g.camera.clone();
    cam.position.set(an.x, y, an.z + 3); cam.lookAt(an.x, y, an.z);
    g.time.setDate(2026, 12, 4); z.animate(0);
    z.photograph(cam);
    const closed = !z.pass.has('sealion');
    g.time.setDate(2026, 12, 5); z.animate(0); z.photograph(cam);
    z.startRide(true); g.toggleMap(true); g.toggleMap(false);
    return closed && z.pass.has('sealion') && z.riding && g.player.avatar.root.visible;
  }), 'fotopas jen pro viditelné lachtany; mapa neskryje cestujícího');
  assert.deepEqual(errors, []);
  console.log('Všechny kontroly #217 prošly, konzole bez chyb.');
} finally {
  await browser.close();
}
