// #550 · návraty z Truhlářské (#706), bez zkušebních střech. Viz docs/TRUHLARSKA-NAVRAT.md.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const tile = '1,-1', slot = 'prague-life-save';
const sites = [
  { id: 11438155169, type: 'cafe', x: 556, z: -274 },
  { id: 11438155269, type: 'shop', x: 551, z: -266 },
  { id: 11438153069, type: 'shop', x: 606, z: -320 },
  { id: 4316654126, type: 'restaurant', x: 597, z: -315 },
];
const url = gameUrl();
url.searchParams.set('quality', 'medium');
const browser = await launchBrowser({ longRun: true });
const failures = [];
try {
  console.log(describe(browser));
  for (const site of sites) {
    // Každý chodník má vlastní čistý kontext. Jen první start dostane výchozí pozici.
    const value = JSON.stringify({ v: 1, pos: [site.x, site.z], heading: 0, money: 853 });
    const page = await browser.newPage({
      locale: 'cs-CZ', viewport: { width: 480, height: 270 },
      storageState: { cookies: [], origins: [{ origin: url.origin, localStorage: [{ name: slot, value }] }] },
    });
    page.on('pageerror', e => failures.push([site.id, e.message]));
    page.on('console', m => { if (m.type() === 'error') failures.push([site.id, m.text()]); });
    try {
      await run(page, site);
    } catch (error) {
      // Nezakrýt chybu dalším startem, ale změřit i zbývající dveře včetně kontroly.
      console.error(site.id, error);
      failures.push([site.id, error.message]);
    } finally {
      await page.close();
    }
  }
  assert.deepEqual(failures, [], 'Neúspěšné návraty nebo chyby stránky');
} finally {
  await browser.close();
}

function distance(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }

function checkFree(p) {
  assert.ok(p.freeSpot && !p.inside, 'Místo není volné: ' + JSON.stringify(p));
}

function checkReturn(p, from, turn) {
  checkFree(p);
  assert.ok(Math.hypot(distance(p, from), p.y - from.y) < .02, 'Jiná poloha či výška: ' + JSON.stringify(p));
  assert.equal(p.heading, from.heading + (turn ? Math.PI : 0), 'Jiný směr');
}

async function run(page, site) {
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 30_000 * T });
  const waitSim = async seconds => {
    const end = await page.evaluate(s => window.game.simTime + s, seconds);
    await until(end => window.game.simTime >= end, end);
  };
  const ready = () => until(({ x, z }) => {
    const g = window.game;
    return g.started && g.canTravel && g.player.onGround && g.world.measurementStatus(x, z, 300).ready;
  }, site);
  const position = () => page.evaluate(() => {
    const g = window.game;
    if (!g.canTravel || g.player.collision !== g.collision) throw Error('Chybí pěší režim s venkovní kolizí');
    return window.measure(g.player.pos, g.player.heading);
  });
  const save = () => page.evaluate(async slot => {
    const { SAVE_VERSION } = await import('/src/save/Save.ts');
    if (!window.game.save()) throw Error('Uložení selhalo');
    const s = JSON.parse(localStorage.getItem(slot));
    if (s?.v !== SAVE_VERSION) throw Error(`Očekáván zápis v${SAVE_VERSION}, načteno v${s?.v}`);
    return window.measure({ x: s.pos[0], y: s.height, z: s.pos[1] }, s.heading);
  }, slot);

  async function resume() {
    await startGame(page, { selector: '#start-btn[data-i18n="ui.continue"]:not(.hidden)', buttonTimeout: 60_000 * T });
    await ready();
    await clearWeather(page);
    await page.evaluate(() => {
      const g = window.game;
      g.time.seconds = 13 * 3600;
      g.time.paused = true;
      window.measure = ({ x, y, z }, heading) => ({
        x, y, z, heading, freeSpot: !!g.collision.freeSpot(x, z, .35, 0), inside: g.collision.inside(x, z, y + .5),
      });
      // Odečet při zpracování E, nikoli odhad podle značky, výzvy nebo předchozího snímku.
      const enter = g.interiors.enter.bind(g.interiors);
      g.interiors.enter = (...args) => {
        const [type, , x, z, seed] = args;
        window.confirmed = { from: window.measure(g.player.pos, g.player.heading), door: { type, x, z, seed } };
        return enter(...args);
      };
    });
    await waitSim(.3);
    return position();
  }

  async function findDoor() {
    return page.evaluate(async ({ tile, id, type }) => {
      const g = window.game, { hash01 } = await import('/src/core/util.ts');
      const seedOf = id => 1 + Math.floor(hash01(id) * 1e6);
      const seed = seedOf(id);
      const pois = g.world.tiles.get(tile).data.pois.filter(p => seedOf(p.id) === seed);
      const doors = g.places.doors.filter(d => d.tile === tile && d.seed === seed);
      if (pois.length !== 1 || pois[0].id !== id || doors.length !== 1 || doors[0].type !== type)
        throw Error('Chybí jednoznačná vazba POI na dveře ' + id);
      const { x, z } = doors[0];
      window.confirmed = null;
      return { x, z, type, seed };
    }, { tile, ...site });
  }

  async function walk(target, radius, blocked = false) {
    const steer = ({ x, z, radius }) => {
      const g = window.game, p = g.player.pos;
      g.rig.yaw = Math.atan2(x - p.x, z - p.z);
      return Math.hypot(x - p.x, z - p.z) < radius;
    };
    const goal = { ...target, radius };
    await page.evaluate(steer, goal);
    await page.keyboard.down('KeyW');
    try {
      if (blocked) await waitSim(2);
      else await until(steer, goal);
    } finally {
      await page.keyboard.up('KeyW');
    }
    await waitSim(.6);
    return position();
  }

  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  const start = await resume();
  checkFree(start);
  assert.ok(distance(start, site) < .01);
  const door = await findDoor();
  console.log('Chodník a dveře', site.id, start, door);

  for (const mode of ['přímo', 'obnova venku', 'obnova zevnitř']) {
    if (mode !== 'přímo') {
      // Uvolnit skutečnou dlaždici bez přemístění hráče. Znovu ji vyžádá hra.
      await page.evaluate(tile => {
        const g = window.game;
        g.world.unload(g.world.tiles.get(tile));
        if (g.world.tiles.has(tile) || g.buildings.tiles.has(tile) || g.places.doors.some(d => d.tile === tile))
          throw Error('Dlaždice, budovy nebo dveře zůstaly načtené');
      }, tile);
      await ready();
      assert.deepEqual(await findDoor(), door);
      const street = await position();
      checkFree(street);
      assert.ok(distance(street, start) < .45);
    }
    checkFree(await walk(door, 1.75));
    await until(() => document.querySelector('#hud-prompt.show')?.textContent.includes('Vstoupit'));
    await page.keyboard.press('KeyE');
    await until(type => {
      const g = window.game;
      return !g.fading && !g.outdoors && g.interiors.current?.type === type && g.player.collision !== g.collision;
    }, site.type);
    const confirmed = await page.evaluate(() => window.confirmed);
    assert.deepEqual(confirmed.door, door);
    const { from } = confirmed;
    checkFree(from);
    const gap = distance(from, door);
    assert.ok(gap > .5 && gap < 2.2 && distance(from, start) > 2, JSON.stringify(from));
    const insideSave = await save();
    console.log(site.id, mode, JSON.stringify({ from, gap, insideSave }));
    checkReturn(insideSave, from, false);

    const exit = mode !== 'obnova zevnitř';
    if (exit) {
      await until(() => document.querySelector('#hud-prompt.show')?.textContent.includes('Odejít ven'));
      await page.keyboard.press('KeyE');
      await ready();
      await waitSim(.2);
      const back = await position(), outsideSave = await save();
      console.log(site.id, 'E ven', JSON.stringify({ back, outsideSave }));
      if (back.inside || !back.freeSpot) {
        console.log(site.id, 'Po 2 s W k chodníku', JSON.stringify(await walk(site, .3, true)));
      }
      checkReturn(back, from, true);
      checkReturn(outsideSave, from, true);
    }
    if (mode !== 'přímo') {
      await page.reload();
      const restored = await resume();
      console.log(site.id, 'Pokračovat', JSON.stringify(restored));
      checkReturn(restored, from, exit);
    }
    const street = await walk(site, .3);
    checkFree(street);
    assert.ok(distance(street, start) < .45, JSON.stringify(street));
    console.log('✓', site.id, mode, 'W na chodník', JSON.stringify(street));
  }
}
