// Nabídka telefonu, skutečně zaúčtovaná částka a kalendář v jedné relaci hry.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ locale: 'cs-CZ' }), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 240000 });
  await checkRenderer(page);
  await startGame(page);
  await page.waitForFunction(() => window.game.started);
  await page.evaluate(() => game.phone.toggle(true));
  await page.click('#phone [data-a="tickets"]');
  for (const [kind, price] of [['30', 36], ['90', 46], ['24h', 140]]) {
    const buy = page.locator(`#phone button[data-a="buy"][data-v="${kind}"]`);
    assert.equal(parseInt(await buy.textContent(), 10), price);
    await buy.click();
    assert.equal(await page.evaluate(() => game.economy.log.find(e => e.amount < 0)?.amount), -price);
  }
  // Krátká jízdenka po denní: oprávnění k jízdě lanovkou i oba konce platnosti přežijí načtení.
  await page.click('#phone button[data-a="buy"][data-v="30"]');
  assert.equal(await page.evaluate(() => game.economy.hasValidTicket('funicular')), true);
  const bought = await page.evaluate(() => {
    game.save(true);
    return game.economy.tickets;
  });
  assert.deepEqual(bought.map(tk => tk.kind), ['30', '90', '24h', '30']);
  await page.reload();
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 240000 });
  await startGame(page);
  await page.waitForFunction(() => window.game.started);
  assert.deepEqual(await page.evaluate(() => game.economy.tickets), bought);
  assert.equal(await page.evaluate(() => game.economy.hasValidTicket('funicular')), true);
  assert.deepEqual(await page.evaluate(() => [24, 25, 28, 31].map(d => {
    game.time.setDate(2026, 12, d);
    game.time.seconds = 10 * 3600;
    return game.attractions.isOpen('ntm');
  })), [false, false, true, true]);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
