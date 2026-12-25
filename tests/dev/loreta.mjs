// Posun ručních hodin používá skutečný GameTime.onHour a WebAudio po kliknutí na start.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser } from '../lib/browser.mjs';
const browser = await launchBrowser();
try {
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174');
  await startGame(page, { buttonTimeout: 180000 });
  assert.equal(await page.evaluate(() => window.game.landmarks.farProxies.has('loreta')), true,
    'V dálce nahrazuje celý areál včetně ambitu zástupce modelu');
  const distant = await page.evaluate(() => {
    const g = window.game;
    g.player.spawn(0, 0, 0);
    g.time.seconds = 9 * 3600 + 3599;
    g.time.advance(0); g.time.advance(1);
    return g.loretaBells.playing;
  });
  assert.equal(distant, false, 'Na Staroměstské náměstí Loreta nedolehne');
  await page.evaluate(() => window.game.player.spawn(-2160, -190, 0));
  await page.waitForFunction(() => window.game.landmarks.towerOrigin('loreta') !== undefined, null, { timeout: 120000 });
  const hits = await page.evaluate(() => {
    const g = window.game;
    g.time.seconds = 9 * 3600 + 59 * 60;
    g.time.advance(59);
    const before = g.loretaBells.playing;
    g.time.advance(1);
    return [before, g.time.format(), g.loretaBells.playing];
  });
  assert.deepEqual(hits, [false, '10:00', true]);
  assert.deepEqual(errors, []);
  console.log('✓ Loreta: v 9:59 ticho, v 10:00 hraje zvonkohra.');
} finally { await browser.close(); }
