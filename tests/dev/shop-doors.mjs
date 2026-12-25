// Dveře obchodů a restaurací: skutečné hodiny z OSM („otevřeno do“) a odhad tam, kde údaj chybí („obvykle“), svátky, česky a anglicky.
// GAME_URL=http://localhost:5173/ node tests/dev/shop-doors.mjs [složka snímků]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';

const out = process.argv[2] ?? 'test-results/shop-doors';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ locale: 'cs-CZ', viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 12, 21]); // pondělí
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 120_000 * T });
  await clearWeather(page);
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 60_000 * T });
  await until(() => window.game.places.doors.filter(d => d.type === 'shop').length > 10 && !window.game.world.pendingApply);
  await page.evaluate(() => { window.game.time.paused = true; window.game.time.seconds = 14 * 3600; });
  /** nejbližší dveře druhu `type` se skutečnými hodinami bez údaje PH, nebo bez hodin, před kterými nejsou jiné dveře */
  const stand = (real, type = 'shop') => page.evaluate(async ([real, type]) => {
    const g = window.game, p = g.player.pos, all = g.places.doors, load = async f => (await fetch(f)).json();
    const { readShopOpenings } = await import('/src/data/shopOpenings.ts');
    const known = readShopOpenings(await load('/data/shop-openings.json')), food = new Set((await load('/data/groceries.json')).shops.map(s => s[0]));
    const near = all.filter(d => d.type === type && !food.has(d.poi) && known.has(d.poi) === real && !/PH|24\/7/.test(known.get(d.poi)?.hours ?? '') && all.every(o => o === d || Math.hypot(o.x - d.x, o.z - d.z) > 5))
      .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    for (const d of near) {
      const spot = g.collision.freeSpot(d.x, d.z, 0.4, 2);
      if (!spot) continue;
      g.player.spawn(spot.x, spot.z, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
      return { poi: d.poi, hours: known.get(d.poi)?.hours ?? null };
    }
    return null;
  }, [real, type]);
  const read = async (name, hour, want) => {
    await page.evaluate(h => { window.game.time.seconds = h * 3600; }, hour);
    await until(w => new RegExp(w).test(document.querySelector('#hud-prompt').textContent), want.source);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 90 });
    console.log(name, '→', await page.locator('#hud-prompt').textContent());
  };
  const language = lang => page.evaluate(async l => (await import('/src/i18n/index.ts')).setLanguage(l), lang);
  const real = await stand(true);
  console.log('skutečné hodiny', JSON.stringify(real));
  assert.ok(real);
  await read('skutecne-cs', 14, /otevřeno|zavřeno/);
  assert.doesNotMatch(await page.locator('#hud-prompt').textContent(), /obvykle/);
  await read('skutecne-zavreno-cs', 3, /zavřeno/);
  assert.doesNotMatch(await page.locator('#hud-prompt').textContent(), /obvykle/);
  const guess = await stand(false);
  console.log('odhad', JSON.stringify(guess));
  assert.ok(guess);
  await read('odhad-cs', 14, /obvykle otevřeno do 22:00/);
  await language('en');
  await read('odhad-en', 14, /usually/i);
  await language('cs');
  const date = (...at) => page.evaluate(([y, m, d]) => window.game.time.setDate(y, m, d), at);
  const place = await stand(true, 'restaurant');
  console.log('restaurace', JSON.stringify(place));
  assert.ok(place);
  await read('restaurace-cs', 18, /: .*(otevřeno|zavřeno)/);
  assert.doesNotMatch(await page.locator('#hud-prompt').textContent(), /obvykle|svátek/);
  for (const [name, at] of [['24-12', [2026, 12, 24]], ['25-12', [2026, 12, 25]], ['26-12', [2026, 12, 26]], ['1-1', [2027, 1, 1]]]) {
    await date(...at);
    await read(`restaurace-${name}`, 15, /svátek|zavřeno/);
  }
  assert.ok(await stand(false));
  await date(2026, 12, 25);
  await read('odhad-svatek-cs', 14, /Vstoupit: .*, ve svátek může být zavřeno/);
  await language('en');
  await read('odhad-svatek-en', 14, /Enter: .*, may be closed for the public holiday/);
  assert.deepEqual(errors, []);
  console.log('✓ Dveře obchodů: v pořádku.');
} finally { await browser.close(); }
