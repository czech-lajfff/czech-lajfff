// Energy is depleted only in Real life mode; alcohol remains active in other modes.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    const now = Date.now.bind(Date);
    Date.now = () => now() + Number(sessionStorage.skew || 0);
  });

  const start = async mode => {
    const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
    url.searchParams.set('mode', mode);
    url.searchParams.set('quality', 'low');
    await page.goto(url.href);
    await checkRenderer(page);
    await page.waitForFunction(() => window.game?.started, null, { timeout: 240000 });
  };

  await start('sports');
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600;
    g.city.weather.force('clear', 999, true);
    g.energy.level = 22; g.energy.at = Date.now(); g.energy.rest = 'awake';
    const energyAt = g.energy.at;
    window.initialEnergyAt = energyAt;
    sessionStorage.skew = String(17 * 3600000);
    g.tickEnergy();
    // Isolate the energy callback from the unrelated one-off Trip reward.
    g.trip.complete = () => {};
    g.interiors.onBuy?.('item.svickova');
    g.interiors.onExercise?.('weights', 60);
  });
  await page.waitForFunction(() => document.querySelector('#hud-energy').value === 100 &&
    !document.querySelector('#app').classList.contains('fatigue-edges'));
  const sports = await page.evaluate(() => ({
    mode: window.game.gameMode,
    energy: window.game.energy.level,
    energyAt: window.game.energy.at,
    meter: document.querySelector('#hud-energy').value,
    fov: window.game.camera.fov,
    baseFov: window.game.settings.fov,
    warning: document.querySelector('#hud-notify').textContent.includes('Dochází ti energie'),
  }));
  assert.equal(sports.mode, 'sports');
  assert.equal(sports.energy, 22);
  assert.equal(sports.energyAt, await page.evaluate(() => window.initialEnergyAt));
  assert.equal(sports.meter, 100);
  assert.equal(sports.fov, sports.baseFov);
  assert.equal(sports.warning, false);
  mkdirSync('test-results/condition', { recursive: true });
  await page.screenshot({ path: 'test-results/condition/sports-hud.png', clip: { x: 744, y: 0, width: 256, height: 96 } });

  // God mode is another no-energy context even when the selected game mode is Real life.
  await page.evaluate(() => { sessionStorage.skew = '0'; localStorage.clear(); });
  await start('real-life');
  const god = await page.evaluate(() => {
    const g = window.game;
    g.energy.level = 44; g.energy.at = Date.now(); g.energy.rest = 'awake';
    g.player.godMode = true;
    sessionStorage.skew = String(17 * 3600000);
    g.tickEnergy();
    return g.energy.level;
  });
  assert.equal(god, 44);

  // The same elapsed real time still depletes energy in Real life mode.
  await page.evaluate(() => {
    const g = window.game;
    g.player.godMode = false;
    g.energy.level = 100; g.energy.at = Date.now(); g.energy.rest = 'awake';
    sessionStorage.skew = String(34 * 3600000);
    g.tickEnergy();
  });
  await page.waitForFunction(() => document.querySelector('#hud-energy').value === 0 &&
    document.querySelector('#app').classList.contains('fatigue-edges'));
  assert.ok(await page.evaluate(() => window.game.camera.fov < window.game.settings.fov));
  assert.ok((await page.locator('#hud-notify').innerText()).includes('Dochází ti energie'));

  // Únava nabídne lavičku, spánek na ní obnovuje polovičním tempem a probuzení vrátí postavu na nohy.
  // Obsazené místo hra nenabídne a chodci si sedají až v dosahu, proto se zkouší nejbližší lavičky popořadě.
  const benches = await page.evaluate(() => {
    const g = window.game, p = g.player.pos, all = [];
    g.furniture.forEachNear(p.x, p.z, 400, (kind, x, z, h) => { if (kind === 'bench') all.push({ x, z, h, d: Math.hypot(x - p.x, z - p.z) }); });
    return all.sort((a, b) => a.d - b.d).slice(0, 8);
  });
  assert.ok(benches.length, 'V okolí startu není lavička');
  let offered = false;
  for (const bench of benches) {
    await page.evaluate(b => {
      const g = window.game;
      g.energy = { level: 20, at: Date.now(), rest: 'awake' };
      g.player.spawn(b.x + Math.sin(b.h), b.z + Math.cos(b.h));
    }, bench);
    offered = await page.waitForFunction(() => window.game.offers.some(o => /lavičce/.test(o.label)), null, { timeout: 4000 }).then(() => true, () => false);
    if (offered) break;
  }
  assert.ok(offered, 'žádná z osmi laviček nenabídla zdřímnutí');
  await page.evaluate(() => window.game.offers.find(o => /lavičce/.test(o.label)).action());
  await page.waitForFunction(() => window.game.rest.napping && window.game.player.mode === 'cutscene');
  await page.screenshot({ path: 'test-results/condition/lavicka.png' });
  const nap = await page.evaluate(() => {
    const g = window.game, before = g.energy.level;
    sessionStorage.skew = String(Number(sessionStorage.skew) + 2 * 3600000);
    g.tickEnergy();
    const gained = g.energy.level - before;
    g.hud.closeDialog();
    return { gained, mode: g.player.mode, napping: g.rest.napping };
  });
  assert.ok(Math.abs(nap.gained - 12.5) < .1, 'spánek na lavičce: ' + nap.gained);
  assert.equal(nap.mode, 'foot');
  assert.equal(nap.napping, false);
  assert.deepEqual(errors, []);
  console.log('Energy modes: depletion runs in Real life only; Sports and God mode preserve energy.');
} finally {
  await browser.close();
}
