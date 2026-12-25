// Odznaky a denní výzvy v telefonu: skutečný start směny dokončí úkol, nic navíc nevyplatí a save jej zachová.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';

const shots = process.env.G45_SHOTS ?? 'test-results/milestones';
await mkdir(shots, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 12, 18, 12]);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/?title=0');
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180000, ready: false });
  await page.waitForFunction(() => window.game?.canTravel && window.game.started);

  await page.evaluate(() => window.game.phone.toggle(true));
  assert.equal(await page.locator('#phone [data-a="milestones"]').count(), 1, 'odznaky jsou dostupné na domovské obrazovce telefonu');
  await page.locator('#phone [data-a="milestones"]').click();
  assert.equal(await page.locator('#phone .milestone-task').count(), 3, 'telefon zobrazuje přesně tři denní úkoly');
  await page.evaluate(() => document.getElementById('hud-notify')?.replaceChildren());
  await page.screenshot({ path: `${shots}/phone-po.png` });
  const initial = await page.evaluate(() => ({
    board: window.game.milestones.serialize().daily,
    money: window.game.economy.money,
  }));
  assert.equal(initial.board.date, '2026-12-18');
  const shift = initial.board.challenges.find(c => c.kind === 'shift');
  assert.ok(shift && ['leaflets', 'upkeep'].includes(shift.target), 'denní směna je dostupná celý den');

  await page.evaluate(() => window.game.phone.toggle(false));
  await page.evaluate(() => window.game.phone.toggle(true));
  await page.locator('#phone [data-a="jobs"]').click();
  await page.locator(`#phone [data-a="jobs-start"][data-v="${shift.target}"]`).click();
  await page.waitForFunction(target => window.game.milestones.serialize().daily.challenges.some(c => c.kind === 'shift' && c.target === target && c.done), shift.target);
  assert.equal(await page.evaluate(() => window.game.economy.money), initial.money, 'splnění denní výzvy nepřidá peníze');
  assert.equal(await page.evaluate(() => window.game.milestones.serialize().shifts.length), 0, 'odznak za práci čeká na skutečné dokončení směny');

  await page.evaluate(() => { if (!window.game.save()) throw Error('uložení selhalo'); });
  const saved = await page.evaluate(() => window.game.milestones.serialize().daily);
  await page.reload();
  await startGame(page, { buttonTimeout: 180000, ready: false });
  await page.waitForFunction(() => window.game?.canTravel && window.game.started);
  const restored = await page.evaluate(() => window.game.milestones.serialize().daily);
  assert.deepEqual(restored, saved, 'denní seed, cíle i splnění přežijí načtení');

  await page.evaluate(() => {
    window.game.setSettings({ ...window.game.settings, language: 'en' });
    window.game.phone.toggle(true);
  });
  await page.locator('#phone [data-a="milestones"]').click();
  await page.waitForFunction(() => document.querySelector('#phone')?.textContent?.includes('Today’s challenges'));
  assert.equal(await page.locator('#phone .milestone-task').count(), 3, 'obrazovka se přeloží do angličtiny');
  await page.evaluate(() => document.getElementById('hud-notify')?.replaceChildren());
  await page.screenshot({ path: `${shots}/phone-po-en.png` });

  const godUrl = new URL(page.url());
  godUrl.searchParams.set('mode', 'god');
  await page.goto(godUrl.href);
  await page.waitForFunction(() => window.game?.canTravel && window.game.started, undefined, { timeout: 180000 });
  await page.evaluate(() => window.game.phone.toggle(true));
  assert.equal(await page.locator('#phone [data-a="milestones"]').count(), 0, 'božský režim výzvy v telefonu nezobrazuje');
  assert.deepEqual(errors, [], `chyby v prohlížeči: ${errors.join('; ')}`);
  console.log('Odznaky a tři denní výzvy jsou v telefonu, správně reagují na směnu, jazyk a uložení; konzole bez chyb.');
} finally {
  await browser.close();
}
