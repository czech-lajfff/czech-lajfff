// Představení Péráka v úvodní nabídce: původní skica, doložené skutečnosti, místní noční okno a přepínání jazyka.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/hero-briefing.mjs [outDir]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, gameUrl, checkRenderer, engine } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const url = gameUrl({ title: true });
  url.searchParams.set('lang', 'cs');
  url.searchParams.set('quality', 'medium');
  await fixClock(page);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.locator('#start-btn').waitFor({ timeout: 180000 });
  await clearWeather(page);

  await page.locator('[aria-controls="title-more-actions"]').click();
  await page.locator('#title-planned-button').click();
  const card = page.locator('#title-planned [data-mode="hero"]');
  assert.match(await card.locator('.title-card-name').innerText(), /Pérák/);
  assert.match(await card.locator('.title-card-detail').innerText(), /Pražská pověst/);
  await card.click();
  const dialog = page.locator('#hero-briefing');
  await dialog.waitFor({ state: 'visible' });
  assert.equal(await dialog.getAttribute('aria-labelledby'), 'hero-briefing-title');
  assert.match(await dialog.locator('h2').innerText(), /Pérák: Noční hlídka/);
  assert.match(await dialog.innerText(), /listopadu 1943/);
  assert.match(await dialog.innerText(), /1357.*1402/s);
  assert.match(await dialog.locator('.hero-briefing-schedule p').innerText(), /\d{1,2}:\d{2}–\d{1,2}:\d{2}/);
  assert.equal(await dialog.locator('a').count(), 2);
  assert.match(await dialog.locator('[data-act="try"]').innerText(), /Zkusit skok/);
  assert.equal(await dialog.locator('a').nth(0).getAttribute('href'), 'https://www.ff.cuni.cz/2022/12/vychazi-nova-kniha-doc-petra-janecka-ustavu-etnologie-ff-uk-mytickem-perakovi/');
  assert.equal(await dialog.locator('a').nth(1).getAttribute('href'), 'https://prague.eu/en/objevujte/charles-bridge-karluv-most');
  const artwork = await dialog.locator('img').evaluate(async img => {
    await img.decode();
    return { complete: img.complete, width: img.naturalWidth, alt: img.alt };
  });
  assert.equal(artwork.complete, true);
  assert.ok(artwork.width > 0);
  assert.match(artwork.alt, /Původní skica/);

  const out = process.argv.slice(2).find(arg => !/^https?:/.test(arg)) ?? 'test-results/hero-briefing';
  mkdirSync(out, { recursive: true });
  await page.screenshot({ path: `${out}/briefing-${engine}.png` });

  await page.evaluate(() => document.querySelector('#lang-switch [data-lang="en"]')?.click());
  assert.match(await dialog.locator('h2').innerText(), /Pérák: Night Watch/);
  assert.match(await dialog.innerText(), /November 1943/);
  assert.match(await dialog.innerText(), /1357.*1402/s);
  assert.match(await dialog.locator('.hero-briefing-status').innerText(), /starts on a rooftop at night/i);
  assert.match(await dialog.locator('[data-act="try"]').innerText(), /Try jump and glide/i);
  assert.match(await dialog.locator('img').getAttribute('alt'), /Original sketches/);
  await page.keyboard.press('Escape');
  assert.equal(await dialog.isVisible(), false);
  assert.equal(await card.evaluate(el => document.activeElement === el), true, 'zavření vrátí fokus na kartu Péráka');

  await page.setViewportSize({ width: 390, height: 844 });
  await card.click();
  assert.ok(await dialog.evaluate(el => el.getBoundingClientRect().width <= innerWidth));
  assert.ok(await dialog.evaluate(el => {
    const status = el.querySelector('.hero-briefing-status').getBoundingClientRect();
    const actions = el.querySelector('.hero-briefing-actions').getBoundingClientRect();
    return status.bottom <= actions.top && status.width > 200 && el.scrollWidth <= el.clientWidth;
  }), 'stav je nad tlačítky bez vodorovného přetečení');
  await page.screenshot({ path: `${out}/briefing-mobile-en-${engine}.png` });
  await dialog.locator('[data-act="close"]').click();
  assert.equal(await dialog.isVisible(), false);
  assert.deepEqual(errors, []);
  console.log(`✓ Pérákův přehled, zdroje, pražské časy, jazyk cs/en a mobilní zavření (${engine})`);
} finally {
  await browser.close();
}
