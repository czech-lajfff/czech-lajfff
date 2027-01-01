import assert from 'node:assert/strict';
import { launchBrowser, gameUrl } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { SPAWN } from '../../src/data/startPlace.mjs';

const browser = await launchBrowser({ longRun: true });
try {
  const context = await browser.newContext({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const writer = await context.newPage();
  const url = gameUrl({ title: true });
  url.searchParams.set('place', 'prasna');
  url.searchParams.set('quality', 'low');
  url.searchParams.set('touch', '1');
  url.searchParams.set('lang', 'cs');
  const writerUrl = new URL('/library-place-race-writer', url);
  await writer.route(writerUrl.href, route => route.fulfill({ contentType: 'text/html', body: '<title>Save writer</title>' }));
  await writer.goto(writerUrl.href);
  const raw = await writer.evaluate(async () => {
    const { SAVE_VERSION } = await import('/src/save/Save.ts');
    return JSON.stringify({ v: SAVE_VERSION, pos: [8, 14], money: 1937, savedAt: Date.now() });
  });

  const tileUrl = /\/data\/world\/t_-?\d+_-?\d+\.bin/;
  let releaseTile;
  const tileReleased = new Promise(resolve => { releaseTile = resolve; });
  let firstTile = true;
  await page.route(tileUrl, async route => {
    if (firstTile) {
      firstTile = false;
      await tileReleased;
    }
    await route.continue();
  });
  try {
    await Promise.all([
      page.waitForRequest(tileUrl, { timeout: 180_000 }),
      page.goto(url.href, { waitUntil: 'domcontentloaded' }),
    ]);
    await writer.evaluate(raw => localStorage.setItem('prague-life-save', raw), raw);
  } finally { releaseTile(); }
  await page.bringToFront();
  const start = page.locator('#start-btn:not(.hidden):enabled');
  await start.waitFor({ timeout: 180_000 });
  assert.equal(await start.getAttribute('data-i18n'), 'ui.playUnsaved');
  await startGame(page, { input: 'touch', timeout: 180_000 });
  const actual = await page.evaluate(() => {
    const p = window.game.player.pos;
    return { position: [p.x, p.z], slot: localStorage.getItem('prague-life-save') };
  });
  const standard = toLocal(SPAWN.lat, SPAWN.lon);
  assert.ok(Math.hypot(actual.position[0] - standard[0], actual.position[1] - standard[1]) < 0.6);
  assert.equal(actual.slot, raw);
  assert.equal(new URL(page.url()).searchParams.has('place'), false);
  assert.equal(new URL(page.url()).searchParams.get('lang'), 'cs');
  console.log('Concurrent write during the linked preload preserved the save and started at the Astronomical Clock.');
} finally { await browser.close(); }
