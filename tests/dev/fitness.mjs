// Po tréninku ulož hru a vrať se po devíti skutečných týdnech.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    const clock = Date.now;
    Date.now = () => clock() + Number(sessionStorage.fitnessOffset || 0);
  });
  const start = async () => {
    await startGame(page, { buttonTimeout: 240000 });
    await page.waitForFunction(() => window.game.started);
  };
  await page.goto(new URL('?quality=low', process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await checkRenderer(page);
  await start();
  const trained = await page.evaluate(() => {
    const g = window.game;
    g.player.train('run', 20000);
    g.save();
    return g.constructor.loadSave().skills;
  });
  assert.equal(trained.fitness, 10000);
  assert.ok(trained.decayAt > 0);
  await page.reload();
  await page.evaluate(() => { sessionStorage.fitnessOffset = 63 * 86_400_000; });
  await start();
  assert.equal(await page.evaluate(() => window.game.player.skills.fitness), 5000);
  await page.evaluate(() => window.game.phone.toggle(true));
  await page.locator('#phone [data-a=skills]').click();
  assert.match(await page.locator('#phone').innerText(), /Po týdnu bez tréninku/);
  assert.deepEqual(errors, []);
  console.log('Trénink, návrat po pauze a vysvětlení v telefonu: v pořádku.');
} finally { await browser.close(); }
