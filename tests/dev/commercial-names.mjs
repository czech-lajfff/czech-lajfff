// Skutečné dveře muzea s komerčním názvem ve staré dlaždici u Staroměstského náměstí.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(new URL('?quality=low', process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 240000 });
  await page.evaluate(async () => {
    const { hash01 } = await import('/src/core/util.ts');
    const g = window.game, seed = 1 + Math.floor(hash01(3620539876) * 1e6);
    const d = g.places.doors.find(d => d.seed === seed);
    if (!d || d.type !== 'museum' || d.name !== null) throw Error('Neanonymizované nebo chybějící dveře');
    if (!g.places.doors.some(d => d.name === 'Národní galerie v Praze - Palác Kinských')) throw Error('Chybí jméno galerie');
    g.player.spawn(d.x, d.z);
  });
  for (const [lang, label] of [['cs', 'Vstoupit: Muzeum'], ['en', 'Enter: Museum']]) {
    await page.evaluate(async l => (await import('/src/i18n/index.ts')).setLanguage(l), lang);
    await page.waitForFunction(label => window.game.offers.some(o => o.label === label), label);
  }
  await page.evaluate(() => window.game.offers.find(o => o.label === 'Enter: Museum').action());
  await page.waitForFunction(() => window.game.interiors.current?.name === 'Museum');
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
