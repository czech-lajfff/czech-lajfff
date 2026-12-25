import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';

async function run(browser) {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(new URL('?quality=low', process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => window.game.started);
  const openPhone = () => page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600;
    g.city.weather.force('clear', 999, true);
    g.phone.toggle(true);
  });
  const shot = async () => {
    await page.locator('#phone').evaluate(el => { el.scrollTop = 0; });
    if (process.env.CAREER_SHOT) await page.locator('#phone').screenshot({ path: process.env.CAREER_SHOT });
  };
  if (process.env.CAREER_MAIN) {
    await openPhone();
    await shot();
    assert.deepEqual(errors, []);
    return;
  }
  await page.evaluate(() => {
    const g = window.game;
    for (let i = 0; i < 5; i++) g.missions.record('courier', { stars: 4, pay: 100, tip: 10 });
    g.save();
  });
  await page.reload();
  await startGame(page, { buttonTimeout: 240000 });
  await page.waitForFunction(() => window.game.started);
  await openPhone();
  await page.locator('#phone [data-a=career]').click();
  await shot();
  const courier = page.locator('[data-career=courier]');
  assert.match(await courier.innerText(), /Stupeň II/);
  assert.match(await courier.innerText(), /Směny: 5 · Průměr: 4\/5/);
  assert.match(await courier.innerText(), /110\sKč/);
  assert.match(await page.locator('[data-career=taxi]').innerText(), /Stupeň I\b/);
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLanguage('en'));
  assert.match(await courier.innerText(), /Rank II/);
  assert.match(await courier.innerText(), /Recent ratings: 4 · 4 · 4 · 4 · 4/);
  assert.deepEqual(errors, []);
  console.log('Telefon: po načtení ukazuje správnou profesi, stupeň, rekord a překlad.');
}

const browser = await launchBrowser();
try { await run(browser); } finally { await browser.close(); }
