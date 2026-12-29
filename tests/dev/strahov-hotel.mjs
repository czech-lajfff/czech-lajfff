// #550 · Recepce na Strahově: značka leží ve zdi, návrat musí vést na místo potvrzení.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const id = 3393811968, pos = [-2276.468, 40.788];
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 480 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.setDefaultTimeout(20000 * T);
  await fixClock(page);
  await page.addInitScript(pos => {
    const key = 'prague-life-save';
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ v: 1, pos, heading: 2.1, money: 20000 }));
  }, pos);
  await page.goto(gameUrl().href);
  await checkRenderer(page);
  const start = () => startGame(page, { buttonTimeout: 60000 * T });
  const outside = () => page.evaluate(() => {
    const g = window.game, { pos: { x, y, z }, heading } = g.player;
    return { x, y, z, heading, inside: g.collision.inside(x, z, y), free: !!g.collision.freeSpot(x, z, .35, 0) };
  });
  const reception = () => page.waitForFunction(() => {
    const g = window.game;
    return g.canTravel && g.player.onGround && g.offers.filter(o => o.key === 'KeyE').sort((a, b) => a.dist - b.dist)[0]?.label === 'Recepce';
  });
  await start();
  await clearWeather(page);
  await page.evaluate(() => { window.game.time.seconds = 16 * 3600; });
  await reception();
  const { marker, price } = await page.evaluate(async id => {
    const { quote, calendarDay } = await import('/src/activities/lodgingLogic.ts');
    const d = window.game.places.doors.find(d => d.lodging?.id === id);
    return { marker: { x: d.x, z: d.z }, price: quote(d.lodging, calendarDay(2026, 12, 10), 1).total };
  }, id);
  const room = async () => {
    await page.waitForFunction(() => {
      const g = window.game;
      return !g.fading && g.interiors.current?.type === 'hotel' && g.offers.some(o => o.label === 'Odejít ven');
    });
    const { money, stay } = await page.evaluate(() => ({ money: window.game.economy.money, stay: window.game.lodging.serialize() }));
    assert.equal(money, 20000 - price);
    assert.ok(stay.id === id && stay.paid && stay.inside);
    assert.deepEqual(stay.entrance, marker);
  };
  for (const reload of [false, true]) {
    if (reload) {
      // Zpět do dosahu recepce, tentokrát s klíčem a z trochu jiného místa.
      await page.evaluate(() => { window.game.rig.yaw = 2.1; });
      await page.keyboard.down('KeyW');
      await page.waitForFunction(([x, z]) => {
        const p = window.game.player.pos;
        return Math.hypot(p.x - x, p.z - z) < .55;
      }, pos);
      await page.keyboard.up('KeyW');
      await waitForSim(page, .6, Math.max(30_000, (.6) * 6000));
      await reception();
    }
    const from = await outside();
    assert.ok(!from.inside && from.free);
    await page.keyboard.press('KeyE');
    if (!reload) await page.locator('#dialog button').first().click();
    await room();
    if (reload) {
      assert.ok(await page.evaluate(() => window.game.save()));
      await page.reload();
      await start();
      await room();
    }
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => window.game.canTravel && window.game.player.onGround);
    const at = await outside();
    console.log({ reload, marker, from, at });
    assert.ok(!at.inside && at.free);
    assert.ok(Math.hypot(at.x - from.x, at.y - from.y, at.z - from.z) < .02);
    assert.equal(at.heading, from.heading + Math.PI);

    await page.evaluate(() => { window.game.rig.yaw = 2.1 + Math.PI; });
    await page.keyboard.down('KeyW');
    await waitForSim(page, 1.5, Math.max(30_000, (1.5) * 6000));
    await page.keyboard.up('KeyW');
    const end = await outside();
    console.log('Po chůzi', end);
    assert.ok(!end.inside && end.free && Math.hypot(end.x - at.x, end.z - at.z) > 2);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
