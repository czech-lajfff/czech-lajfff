// Po výpadku modulu nesmí zmizet peníze ani vstupenka. Ověření i proti produkčnímu buildu:
// GAME_URL=http://127.0.0.1:4173/ PW_GL=mesa xvfb-run -a node tests/dev/late-interior-payments.mjs
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser, soft } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('mode', 'sports');
if (soft) url.searchParams.set('quality', 'low');
const browser = await launchBrowser();

try {
  const page = await browser.newPage({ locale: 'cs-CZ', viewport: { width: 900, height: 540 } });
  await fixClock(page, [2026, 7, 14]);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let attempts = 0;
  let offline = true;
  await page.route(/\/(?:assets\/interiorsExtra-[^/?]+\.js|src\/attractions\/interiorsExtra\.ts)(?:\?|$)/, route => {
    attempts++;
    return offline ? route.abort('failed') : route.continue();
  });
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 180_000 });

  const snapshot = () => page.evaluate(() => {
    const { economy, attractions, interiors } = window.game;
    return { money: economy.money, entries: economy.log.length, tickets: [...attractions.tickets], interior: interiors.current?.type ?? null };
  });
  const door = async (venue, ticket, seeded = false) => {
    await page.evaluate(({ venue, ticket, seeded }) => {
      const g = window.game;
      g.time.setDate(2026, 7, 14);
      g.time.seconds = 12 * 3600;
      g.time.paused = true;
      const door = g.attractions.doors.find(d => d.venue === venue);
      g.player.spawn(door.x, door.z);
      g.economy.money = 1000;
      g.attractions.tickets.clear();
      if (seeded) g.attractions.tickets.set(ticket, g.attractions.today);
      g.attractions.openDoor(door);
    }, { venue, ticket, seeded });
  };
  const enter = () => page.locator('#dialog .opts button:not(.secondary)').click();
  const failure = page.locator('.notify.bad').filter({ hasText: 'Obsah se nepodařilo načíst' });

  for (const [venue, ticket, seeded] of [
    ['planetarium', 'planetarium', false],
    ['planetarium', 'planetarium', true],
    ['southTower', 'southTower', false],
    ['fatamorgana', 'botanic', false],
    ['ntm', 'ntm', false],
    ['zlata', 'hrad', false],
  ]) {
    await door(venue, ticket, seeded);
    const before = await snapshot();
    if (seeded) assert.equal(before.tickets.length, 1);
    await enter();
    await failure.waitFor({ timeout: 10_000 });
    await page.waitForFunction(() => !window.game.fading);
    assert.deepEqual(await snapshot(), before, venue);
    await page.evaluate(() => {
      for (const toast of document.querySelectorAll('.notify.bad')) {
        if (toast.textContent.includes('Obsah se nepodařilo načíst')) toast.remove();
      }
    });
    console.log(`✓ ${venue}${seeded ? ' s lístkem' : ''}: výpadek zachová peníze i lístek`);
  }
  assert.ok(attempts > 0, 'musí proběhnout přerušený síťový požadavek');

  offline = false;
  // Vývojový server dokáže držet neúspěšný import v mapě modulů; nová relace s dostupným modulem ověří platbu.
  await page.reload();
  await page.waitForFunction(() => window.game?.started, null, { timeout: 180_000 });
  await door('planetarium', 'planetarium', true);
  const before = await snapshot();
  await enter();
  await page.waitForFunction(() => window.game.interiors.current?.type === 'planetarium');
  assert.deepEqual(await snapshot(), { ...before, tickets: [], interior: 'planetarium' });
  assert.deepEqual(errors, []);
  console.log('✓ dostupný modul: předem zakoupený lístek se spotřebuje právě jednou');
} finally {
  await browser.close();
}
