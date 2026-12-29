// #550 · --pred vyžaduje reprodukci vady na main; bez přepínače je každý návrat povinně volný.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const before = process.argv.includes('--pred');
const tile = '0,-2', key = 'prague-life-save';
const sites = [
  { id: 3926969670, type: before ? 'museum' : 'anezsky', start: [194.3, -524.5], approach: [193.65, -526.65], close: 18 },
  { id: 13061039813, type: 'cafe', start: [193, -518.5], approach: [190.9, -517.9], close: 20 },
  { id: 354686108, type: 'pharmacy', start: [44, -597.2], approach: [43.65, -594.95], close: 18 },
];
const browser = await launchBrowser({ longRun: true });
try {
  console.log(describe(browser));
  const page = await browser.newPage({ viewport: { width: 800, height: 480 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 20_000 * T }).catch(async error => {
    console.error('Čekání:', String(fn), arg, await page.evaluate(() => {
      const g = window.game;
      return { pos: g.player.pos.toArray(), scene: g.interiors.current, offers: g.offers.map(o => o.label), mode: g.player.mode };
    }), errors);
    throw error;
  });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await fixClock(page, [2026, 6, 16]);
  // První start ze staré pozice bez výšky a bez jakékoli informace o návštěvě.
  await page.addInitScript(({ key, pos }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ v: 1, pos, heading: .7, money: 853 }));
  }, { key, pos: sites[0].start });
  await page.goto(url.href);
  await checkRenderer(page);

  async function start() {
    await startGame(page, { buttonTimeout: 60_000 * T });
    await until(() => window.game?.started && window.game.canTravel && window.game.player.onGround);
    await clearWeather(page);
    await page.evaluate(async () => {
      const g = window.game;
      g.time.paused = true;
      const { hash01 } = await import('/src/core/util.ts');
      const enter = g.interiors.enter.bind(g.interiors);
      // Jen odečet v okamžiku skutečného E, nikoli výměna akce dveří.
      g.interiors.enter = (...args) => {
        const { pos: { x, y, z }, heading } = g.player;
        const seed = args[0] === 'anezsky' ? 1 + Math.floor(hash01(3926969670) * 1e6) : args[4];
        if (args[0] === 'anezsky' && args[4] !== 1) throw Error('Neplatný seed kláštera');
        const door = g.places.doors.filter(d => d.tile === '0,-2' && d.seed === seed);
        if (door.length !== 1 || Math.hypot(x - door[0].x, z - door[0].z) >= 2.2 ||
            g.collision.inside(x, z, y) || !g.collision.freeSpot(x, z, .35, 0)) throw Error('Neplatné místo E');
        window.confirmed = { x, y, z, heading, marker: [door[0].x, door[0].z],
          ids: g.world.tiles.get(door[0].tile).data.pois.filter(p => 1 + Math.floor(hash01(p.id) * 1e6) === seed).map(p => p.id) };
        enter(...args);
      };
    });
  }

  const ready = () => until(() => window.game.world.measurementStatus(140, -550, 500).ready);
  const spawn = pos => page.evaluate(([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, pos);
  const outside = () => page.evaluate(() => {
    const g = window.game, { pos: { x, y, z }, heading } = g.player;
    if (!g.canTravel || g.player.collision !== g.collision) throw Error('Chybí pěší režim s venkovní kolizí');
    return { x, y, z, heading, inside: g.collision.inside(x, z, y), free: !!g.collision.freeSpot(x, z, .35, 0) };
  });
  const distance = (p, [x, z]) => Math.hypot(p.x - x, p.z - z);
  const checkFree = p => assert.ok(!p.inside && p.free, JSON.stringify(p));
  async function walk(target, blocked = false) {
    const steer = ([x, z]) => {
      const g = window.game, p = g.player.pos;
      g.rig.yaw = Math.atan2(x - p.x, z - p.z);
      return Math.hypot(x - p.x, z - p.z) < .27;
    };
    await page.evaluate(steer, target);
    await page.keyboard.down('KeyW');
    try {
      if (blocked) await waitForSim(page, .8, Math.max(30_000, (.8) * 6000));
      else await until(steer, target);
    } finally {
      await page.keyboard.up('KeyW');
    }
    await waitForSim(page, .8, Math.max(30_000, (.8) * 6000));
    const at = await outside();
    if (blocked) assert.ok(at.inside && distance(at, target) > 1, JSON.stringify(at));
    else {
      checkFree(at);
      assert.ok(distance(at, target) < .4, JSON.stringify(at));
    }
    return at;
  }

  await start();
  await ready();
  const old = await outside();
  checkFree(old);
  assert.ok(distance(old, sites[0].start) < .01 && old.heading === .7);
  console.log('✓ Uložení v1', old);

  for (const mode of ['E', 'zavření', 'obnovení']) {
    if (mode === 'zavření') {
      await spawn([2400, 800]);
      await until(tile => {
        const g = window.game;
        return !g.world.tiles.has(tile) && !g.places.doors.some(d => d.tile === tile);
      }, tile);
    }
    for (const site of sites) {
      await spawn(site.start);
      await ready();
      await page.evaluate(() => { window.game.time.seconds = 13 * 3600; window.confirmed = null; });
      checkFree(await outside());
      console.log('Příchod', site.id, await walk(site.approach));
      const paid = site.type === 'anezsky' && !before;
      await until(paid => {
        const offer = window.game.offers.filter(o => o.key === 'KeyE').sort((a, b) => a.dist - b.dist)[0];
        return offer?.label.startsWith('Vstoupit');
      }, paid);
      const balance = await page.evaluate(() => window.game.economy.money);
      await page.keyboard.press('KeyE');
      if (paid) {
        const buy = page.locator('#dialog').getByRole('button', { name: /koupit vstupenku a vstoupit/i });
        await buy.click({ timeout: 20_000 * T });
        const spent = await page.evaluate(async () => {
          const { GALLERY_PRICE } = await import('/src/activities/purchaseLogic.ts');
          return { money: window.game.economy.money, price: GALLERY_PRICE };
        });
        assert.equal(spent.money, balance - spent.price);
      }
      await until(type => window.game.interiors.current?.type === type && !window.game.fading, site.type);
      const from = await page.evaluate(async key => {
        const { SAVE_VERSION } = await import('/src/save/Save.ts');
        const g = window.game, p = window.confirmed;
        if (!g.save()) throw Error('Uložení uvnitř selhalo');
        const s = JSON.parse(localStorage.getItem(key));
        if (s.v !== SAVE_VERSION || Math.hypot(s.pos[0] - p.x, s.pos[1] - p.z, s.height - p.y) > .02 || s.heading !== p.heading)
          throw Error('Uložení uvnitř nezachovalo venkovní polohu');
        return p;
      }, key);
      console.log('Vstup', site.id);
      assert.deepEqual(from.ids, [site.id]);
      if (mode === 'obnovení') {
        await page.reload();
        await start();
        await ready();
      } else if (mode === 'zavření') {
        await page.evaluate(h => { window.game.time.seconds = h * 3600; }, site.close);
      } else {
        await page.evaluate(() => { window.game.rig.yaw = 0; });
        await page.keyboard.down('KeyW');
        try {
          await until(() => window.game.offers.some(o => o.label === 'Odejít ven' && o.dist < .35));
        } finally {
          await page.keyboard.up('KeyW');
        }
        await waitForSim(page, .5, Math.max(30_000, (.5) * 6000));
        await page.keyboard.press('KeyE');
      }
      await until(() => window.game.canTravel && window.game.player.onGround);
      await waitForSim(page, .2, Math.max(30_000, (.2) * 6000));
      const at = await outside(), blocked = before && mode === 'E';
      console.log(site.id, mode, { from, at });
      if (blocked) assert.ok(at.inside && !at.free && distance(at, from.marker) < .02);
      else {
        checkFree(at);
        assert.ok(Math.hypot(at.x - from.x, at.y - from.y, at.z - from.z) < .02);
        assert.equal(at.heading, mode === 'obnovení' ? from.heading : from.heading + Math.PI);
      }
      if (mode === 'zavření') {
        const saved = await page.evaluate(key => {
          const s = JSON.parse(localStorage.getItem(key));
          return { pos: s.pos, y: s.height, heading: s.heading, time: s.time.seconds };
        }, key);
        assert.ok(distance(at, saved.pos) < .02 && Math.abs(saved.y - at.y) < .06);
        assert.equal(saved.heading, at.heading);
        assert.equal(saved.time, site.close * 3600);
      }
      console.log('Po W', await walk(site.start, blocked));
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
