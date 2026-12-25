// Skutečný nákup kávy, časovaný průběh, uložení a vliv na usínání (#258).
// Spuštění proti dev serveru: PW_GL=mesa xvfb-run -a -s '-screen 0 1400x900x24' \
//   GAME_URL=http://localhost:5174/ node tests/dev/caffeine.mjs
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';

const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1000, height: 700 }, locale: 'cs-CZ' });
const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
page.on('console', m => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
page.on('response', r => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
await page.addInitScript(() => {
  const now = Date.now.bind(Date);
  Date.now = () => now() + Number(sessionStorage.skew || 0);
});

const url = new URL('?quality=low&mode=real-life&lang=cs', process.env.GAME_URL ?? 'http://localhost:5174/');
const boot = async () => {
  await page.waitForFunction(() => window.game?.started || document.querySelector('#start-btn:not(.hidden)'), null, { timeout: 240_000 });
  if (await page.evaluate(() => window.game?.started)) return;
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 60_000 });
};
const clickOrder = async () => page.evaluate(() => {
  const g = window.game;
  const counter = g.interiors.spots.find(s => s.label() === 'Objednat');
  if (!counter) throw new Error('V kavárně chybí objednávkový pult.');
  counter.action();
  if (!g.hud.dialogOpen) throw new Error('Nabídka kavárny se neotevřela.');
  g.hud.dialogKey('Digit1');
});

try {
  await page.goto(url.href);
  await checkRenderer(page);
  await boot();
  await page.evaluate(() => window.game.interiors.enter('cafe', 'Kavárna', 0, 0, 1));
  await page.waitForFunction(() => window.game.interiors.current?.type === 'cafe');

  await page.evaluate(() => {
    const g = window.game;
    g.time.setInstant(Date.now());
    g.player.godMode = false;
    g.economy.money = 50_000;
    g.energy = { ...g.energy, level: 50, at: Date.now() };
  });
  await clickOrder();
  const consumed = await page.evaluate(() => {
    const g = window.game;
    return {
      mode: g.gameMode,
      energy: g.energy.level,
      event: g.caffeine.events.at(-1),
      now: g.time.abs,
    };
  });
  assert.equal(consumed.mode, 'real-life');
  assert.ok(Math.abs(consumed.energy - 50) < 0.05, 'káva v Real life mode nepřidá energii');
  assert.ok(consumed.event && consumed.event.caffeineMg === 70, 'nákup espressa uloží interní referenční profil');
  assert.ok(Math.abs(consumed.event.at - consumed.now) < 3, 'čas události vychází z GameTime.abs');
  assert.equal(await page.locator('#hud-alertness').isHidden(), true, 'účinek nenastoupí okamžitě');

  await page.evaluate(() => {
    const g = window.game;
    g.time.setInstant((g.caffeine.events[0].at + 30 * 60) * 1000);
  });
  await page.waitForFunction(() => Number(document.querySelector('#hud-alertness-meter').value) >= 48);
  const liveValue = await page.locator('#hud-alertness-meter').evaluate(el => el.value);
  assert.ok(liveValue >= 48 && liveValue <= 52, `po 30 min má křivka dosáhnout zhruba poloviny (měřeno ${liveValue})`);
  const save = await page.evaluate(() => {
    const g = window.game;
    const saved = g.save();
    return { saved, caffeine: g.constructor.loadSave()?.caffeine };
  });
  assert.ok(save.saved, 'uložení proběhne');
  assert.equal(save.caffeine?.profile, 1);
  assert.equal(save.caffeine?.events.length, 1, 'událost kofeinu přežije uložení');

  // Ověříme přes skutečný vstup do druhého režimu, že uložená křivka nepůsobí mimo Real life mode.
  const sportsUrl = new URL(url.href);
  sportsUrl.searchParams.set('mode', 'sports');
  await page.goto(sportsUrl.href);
  await checkRenderer(page);
  await boot();
  const beforeSportsPurchase = await page.evaluate(() => {
    const g = window.game;
    return { mode: g.gameMode, events: g.caffeine.events.length };
  });
  assert.equal(beforeSportsPurchase.mode, 'sports');
  assert.equal(beforeSportsPurchase.events, 1, 'starý save se v jiném režimu nemaže ani znovu neaktivuje');
  assert.equal(await page.locator('#hud-alertness').isHidden(), true, 'v jiném režimu se bdělost nezobrazí');
  await page.evaluate(() => {
    const g = window.game;
    g.economy.money = 50_000;
    g.energy = { ...g.energy, level: 40, at: Date.now() };
    g.interiors.enter('cafe', 'Kavárna', 0, 0, 1);
  });
  await page.waitForFunction(() => window.game.interiors.current?.type === 'cafe');
  await clickOrder();
  const sportsPurchase = await page.evaluate(() => ({ energy: window.game.energy.level, events: window.game.caffeine.events.length }));
  assert.equal(sportsPurchase.energy, 40, 'mimo Real life mode káva energii nemění (#257)');
  assert.equal(sportsPurchase.events, 1, 'v jiném režimu nevznikne další kofeinová událost');

  // Návrat po 30 skutečných minutách ověří přetrvání časové události v save.
  await page.evaluate(() => { sessionStorage.skew = 30 * 60 * 1000; });
  await page.goto(url.href);
  await checkRenderer(page);
  await boot();
  await page.waitForFunction(() => {
    const meter = document.querySelector('#hud-alertness-meter');
    return meter && !document.querySelector('#hud-alertness').hidden && meter.value >= 48 && meter.value <= 52;
  }, null, { timeout: 10_000 });
  assert.equal(await page.evaluate(() => window.game.caffeine.events.length), 1);

  // Přepnutí jazyka za běhu ověřuje obě nové lokalizované texty přes t().
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLanguage('en'));
  assert.equal(await page.locator('#hud-alertness-label').innerText(), 'Alertness');
  await page.evaluate(async () => (await import('/src/i18n/index.ts')).setLanguage('cs'));
  assert.equal(await page.locator('#hud-alertness-label').innerText(), 'Bdělost');

  const shotDir = process.env.CAFFEINE_SHOTS ?? 'test-results/caffeine';
  mkdirSync(shotDir, { recursive: true });
  await page.screenshot({ path: `${shotDir}/kofein-hud-po.jpg`, clip: { x: 744, y: 0, width: 256, height: 96 } });

  // Při aktivním účinku se i interakce se skutečným lůžkem promítne do usínání.
  await page.evaluate(() => {
    const g = window.game;
    const eventAt = g.caffeine.events[0].at;
    g.time.setInstant((eventAt + 45 * 60) * 1000);
    g.lodging.load({ id: 1, paid: true, day: g.time.day, nights: 7 });
    g.interiors.enter('hotel', 'Hotel', 0, 0, 1);
  });
  await page.waitForFunction(() => window.game.interiors.current?.type === 'hotel');
  const sleep = await page.evaluate(() => {
    const g = window.game;
    const before = g.time.abs;
    g.interiors.spots.find(s => s.label() === 'Jít spát')?.action();
    const readyAt = g.sleepReadyAt;
    const saved = g.constructor.loadSave();
    return { delay: readyAt - before, savedRest: saved?.energy.rest, savedAt: saved?.energy.at, readyAt };
  });
  assert.ok(Math.abs(sleep.delay - 9 * 60) <= 1, `zpoždění usnutí vychází z průměru metaanalýzy (${sleep.delay} s)`);
  assert.equal(sleep.savedRest, 'sleep');
  assert.ok(sleep.savedAt >= sleep.readyAt * 1000, 'uložený spánek začne až po latenci');
  assert.deepEqual(errors, [], errors.join('\n'));
  console.log('Kofein: skutečný nákup, křivka bdělosti, save, režimy a usínání prošly bez chyb v konzoli.');
} finally {
  await context.close();
  await browser.close();
}
