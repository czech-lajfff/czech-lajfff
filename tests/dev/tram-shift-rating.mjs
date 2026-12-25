// Regrese: dveře na výchozí zastávce a 51 metrů jízdy stačí jen na dílčí výplatu.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 }, locale: 'cs-CZ', reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(new URL('?quality=low', process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => window.game.started && window.game.tramDriver.lines().length > 0);
  const start = async () => {
    await page.waitForFunction(() => window.game.canTravel);
    await page.evaluate(() => {
      const d = window.game.tramDriver, line = d.lines()[0];
      d.start(line, line.stopS.length - 3);
    });
    await page.waitForFunction(() => window.game.tramDriver.active && !window.game.fading);
  };
  // Čtyři dřívější směny: právě pátá dokončená odemyká další dvě linky.
  await page.evaluate(() => {
    for (let i = 0; i < 4; i++) window.game.missions.record('tram', { stars: 4, pay: 100, tip: 0 });
  });
  const lines = () => page.evaluate(() => window.game.tramDriver.lines().length);
  assert.equal(await lines(), 2);
  await start();
  const partial = await page.evaluate(() => {
    const g = window.game, d = g.tramDriver, sh = d.shift, before = g.economy.money;
    d.openDoors(sh); d.closeDoors(sh); sh.s += 51;
    sh.penalties += 20;
    g.offers = []; d.update(0);
    g.offers.find(o => o.key === 'KeyF').action();
    g.hud.closeDialog();
    return { paid: g.economy.money - before, completed: g.missions.ratings.tram?.completed ?? 0 };
  });
  assert.equal(partial.paid, 80, 'za první včasnou zastávku náleží 100 Kč, po pokutě 80 Kč');
  assert.equal(partial.completed, 4);
  await page.evaluate(() => window.game.save());
  await page.reload();
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => window.game.started);
  await page.evaluate(() => window.game.phone.toggle(true));
  await page.locator('#phone [data-a=career]').click();
  const tram = await page.locator('[data-career=tram]').innerText();
  assert.match(tram, /Stupeň I\b/);
  assert.match(tram, /Směny: 4 · Průměr: 4\/5/);
  await page.evaluate(() => window.game.phone.toggle(false));
  assert.equal(await lines(), 2);
  await start();
  await page.evaluate(() => {
    const d = window.game.tramDriver, sh = d.shift;
    while (d.active) {
      sh.s = sh.line.stopS[sh.next]; d.openDoors(sh);
      d.closeDoors(sh);
    }
  });
  await page.waitForFunction(() => !window.game.tramDriver.active);
  assert.equal(await page.evaluate(() => window.game.missions.ratings.tram.completed), 5);
  assert.equal(await lines(), 4);
  assert.deepEqual(errors, []);
  console.log('Dílčí jízda dostala výplatu bez dokončení; služba až na konečnou se zapsala jednou.');
} finally { await browser.close(); }
