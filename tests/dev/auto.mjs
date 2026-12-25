// Samostatný život #259: zapnutí v telefonu, noc a snídaně za nepřítomnost, souhrn po návratu, sledování naživo a převzetí řízení.
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, gameUrl, T } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/auto';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'cs-CZ', timezoneId: 'Europe/Prague' });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });

const startAt = Date.UTC(2026, 11, 17, 20, 0); // 21:00 in Prague
const returnAt = Date.UTC(2026, 11, 18, 7, 0); // 08:00 in Prague
await page.addInitScript((initial) => {
  const RealDate = Date;
  window.__autoRealNow = () => RealDate.now();
  const offset = () => {
    let value = sessionStorage.getItem('auto.clockOffset');
    if (value === null) {
      value = String(initial - RealDate.now());
      sessionStorage.setItem('auto.clockOffset', value);
    }
    return Number(value);
  };
  window.Date = class extends RealDate {
    constructor(...args) { if (args.length) super(...args); else super(RealDate.now() + offset()); }
    static now() { return RealDate.now() + offset(); }
  };
}, startAt);

try {
  const url = gameUrl();
  url.searchParams.set('quality', 'low');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180_000 * T });
  await waitGameProgress(page, { timeout: 120_000 * T });
  await page.evaluate(() => { window.game.city.realWeather = false; window.game.city.weather.force('clear', 48, true); });

  const room = await page.evaluate(() => {
    const g = window.game;
    const d = g.places.doors.find(item => item.lodging?.kind === 'guest_house');
    if (!d) throw new Error('Na načtených dlaždicích není dostupný penzion pro auto-mode fixture.');
    g.economy.money = 30_000;
    g.player.spawn(d.x, d.z);
    g.safeSpot = { x: d.x, y: g.player.pos.y, z: d.z, heading: g.player.heading };
    const stay = { v: 2, id: d.lodging.id, kind: 'guest_house', day: g.time.day, nights: 1,
      paid: true, inside: false, entrance: { x: d.x, z: d.z } };
    g.lodging.load(stay);
    g.lodging.receive(d);
    return { id: d.lodging.id, x: d.x, z: d.z, day: g.time.day };
  });
  await page.waitForFunction(() => window.game.lodging.inRoom && !window.game.fading, null, { timeout: 30_000 * T });
  await page.evaluate(() => window.game.phone.toggle(true));
  await page.locator('#phone [data-a="auto-life"]').click();
  assert.match(await page.locator('#phone').innerText(), /Zapnout samostatný život/);
  await page.screenshot({ path: `${out}/auto-before.png` });
  await page.locator('#phone [data-a="auto-toggle"]').click();
  assert.equal(await page.evaluate(() => window.game.autoState?.enabled), true);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('prague-life-save')).auto.enabled), true);

  // Simulate the last confirmed save at bedtime. Stop pagehide's normal write before installing this old-save fixture.
  await page.evaluate(({ id, x, z, day, startAt, returnAt }) => {
    const g = window.game, key = 'prague-life-save';
    g.autoSaveOff = true;
    const save = JSON.parse(localStorage.getItem(key));
    save.pos = [x, z];
    save.height = g.player.pos.y;
    save.heading = g.player.heading;
    save.money = 30_000;
    save.energy = { level: 60, at: startAt, rest: 'awake' };
    save.lodging = { v: 2, id, kind: 'guest_house', day, nights: 1, paid: true,
      breakfastDay: undefined, entrance: { x, z }, inside: true };
    save.auto.cursorMs = startAt;
    save.auto.decision = 0;
    save.auto.spentCents = 0;
    save.auto.usedOpportunityIds = [];
    save.auto.active = null;
    save.auto.diary = [];
    delete save.auto.unreadSummaryId;
    save.savedAt = new Date(startAt).toISOString();
    localStorage.setItem(key, JSON.stringify(save));
    sessionStorage.setItem('auto.clockOffset', String(returnAt - window.__autoRealNow()));
  }, { ...room, startAt, returnAt });
  await page.reload();
  await startGame(page, { buttonTimeout: 180_000 * T });
  await waitGameProgress(page, { timeout: 120_000 * T });
  await page.waitForFunction(() => document.querySelector('#dialog:not(.hidden)')?.textContent?.includes('Během tvé nepřítomnosti'), null, { timeout: 30_000 * T });
  const summary = await page.evaluate(() => {
    const g = window.game, saved = JSON.parse(localStorage.getItem('prague-life-save')), entry = g.autoState.diary.at(-1);
    return { enabled: g.autoState.enabled, cursor: g.autoState.cursorMs, entry, money: saved.money, diary: saved.auto.diary.length, lodging: saved.lodging };
  });
  assert.equal(summary.enabled, true);
  assert.ok(Math.abs(summary.cursor - returnAt) < 5 * 60_000, 'dopočet končí časem návratu');
  assert.equal(summary.diary, 1);
  assert.equal(summary.entry.sleepMs, 8 * 60 * 60_000);
  assert.ok(summary.entry.events.some(e => e.what === 'breakfast'), 'snídaně v ceně penzionu');
  assert.ok(Math.abs(30_000 - summary.entry.spentCents / 100 + summary.entry.earnedCents / 100 - summary.money) < 0.01, 'peníze odpovídají souhrnu');
  assert.equal(summary.lodging.breakfastDay, room.day + 1);
  await page.screenshot({ path: `${out}/auto-after.png` });

  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#dialog')?.classList.contains('hidden'));
  await page.evaluate(() => {
    const g = window.game;
    g.setSettings({ ...g.settings, language: 'en' });
    g.phone.toggle(true);
  });
  await page.locator('#phone [data-a="auto-life"]').click();
  assert.match(await page.locator('#phone').innerText(), /Turn off life on its own/);
  assert.match(await page.locator('#phone').innerText(), /Breakfast at the guest house/);
  await page.screenshot({ path: `${out}/auto-diary-en.png` });

  // Reload shortly after a saved cursor: energy/cursor still advance, but no empty diary report appears.
  const diaryBeforeShortReload = await page.evaluate(({ returnAt, room }) => {
    const g = window.game, key = 'prague-life-save';
    g.autoSaveOff = true;
    const save = JSON.parse(localStorage.getItem(key));
    save.auto.cursorMs = returnAt;
    save.auto.unreadSummaryId = undefined;
    save.energy = { level: 60, at: returnAt, rest: 'awake' };
    save.lodging = { v: 2, id: room.id, kind: 'guest_house', day: room.day, nights: 1,
      paid: true, breakfastDay: room.day + 1, entrance: { x: room.x, z: room.z }, inside: true };
    save.savedAt = new Date(returnAt).toISOString();
    localStorage.setItem(key, JSON.stringify(save));
    sessionStorage.setItem('auto.clockOffset', String(returnAt + 30_000 - window.__autoRealNow()));
    return save.auto.diary.length;
  }, { returnAt, room });
  await page.reload();
  await startGame(page, { buttonTimeout: 180_000 * T });
  await waitGameProgress(page, { timeout: 120_000 * T });
  const shortReload = await page.evaluate(() => ({
    dialogVisible: !document.querySelector('#dialog')?.classList.contains('hidden'),
    diary: window.game.autoState.diary.length,
    cursor: window.game.autoState.cursorMs,
    enabled: window.game.autoState.enabled,
  }));
  assert.equal(shortReload.dialogVisible, false, 'a page restore after a short gap must not open an empty summary');
  assert.equal(shortReload.diary, diaryBeforeShortReload, 'short gap must not add an empty diary entry');
  assert.ok(shortReload.cursor >= returnAt + 30_000, 'short gap still advances the saved cursor');
  assert.equal(shortReload.enabled, true);

  // Sledování: k obědu si postava vyjde sama. Hodiny skočí na 11:29:50, krok světa zůstává skutečný.
  await page.evaluate((noon) => {
    sessionStorage.setItem('auto.clockOffset', String(noon - window.__autoRealNow()));
    window.game.phone.toggle(true);
  }, Date.UTC(2026, 11, 18, 10, 29, 50));
  await page.locator('#phone [data-a="auto-life"]').click();
  await page.locator('#phone [data-a="auto-watch"]').click();
  await page.waitForFunction(() => window.game.autoWatch.active && document.querySelector('#hud-auto'), null, { timeout: 60_000 * T });
  await page.waitForFunction(() => window.game.outdoors && window.game.autoWatch.start?.run.plan?.trip && window.game.player.mode === 'foot', null, { timeout: 120_000 * T });
  const from = await page.evaluate(() => ({ x: window.game.player.pos.x, z: window.game.player.pos.z }));
  await page.waitForFunction(({ x, z }) => Math.hypot(window.game.player.pos.x - x, window.game.player.pos.z - z) > 15, from, { timeout: 180_000 * T });
  await page.keyboard.down('KeyS');
  await page.waitForTimeout(500);
  const watched = await page.evaluate(() => {
    const g = window.game, w = g.autoWatch;
    return { text: document.querySelector('#hud-auto').textContent, pilot: g.input.pilot, back: g.input.value('KeyS'), saved: g.save(), money: g.economy.money, plan: w.start.run.plan.what };
  });
  await page.keyboard.up('KeyS');
  assert.equal(watched.pilot, true);
  assert.equal(watched.back, 0, 'pohybové klávesy při sledování neplatí');
  assert.equal(watched.saved, true);
  assert.match(watched.text, /until .*Take control/);
  await page.screenshot({ path: `${out}/auto-watch.png` });
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !window.game.autoWatch.active && !window.game.input.pilot && !document.querySelector('#hud-auto'), null, { timeout: 30_000 * T });
  const mine = await page.evaluate(() => ({ lead: window.game.player.lead, visible: window.game.player.avatar.root.visible }));
  assert.deepEqual(mine, { lead: null, visible: true });

  assert.deepEqual(errors, [], `Console errors: ${errors.join(' | ')}`);
  console.log('✓ samostatný život: souhlas v telefonu, noc a snídaně za nepřítomnost, souhrn s penězi');
  console.log('✓ krátký návrat bez okna; sledování vyvede postavu z pokoje na oběd a Enter vrátí řízení');
  console.log('✓ čeština i angličtina, konzole bez chyb');
} catch (error) {
  // výjimka na stránce bývá příčinou vypršení čekání
  if (errors.length) console.error(`Chyby stránky: ${errors.join(' | ')}`);
  await page.screenshot({ path: `${out}/auto-fail.png` }).catch(() => {});
  throw error;
} finally {
  await browser.close();
}
