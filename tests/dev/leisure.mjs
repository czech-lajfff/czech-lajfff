// Atrakce IV (#1123): tržnice, výstavní sál, altán na Grébovce, Žluté lázně a let vrtulníkem.
// LEISURE_SHOTS=adresář uloží snímky z pevných kamer, LEISURE_QUALITY=ultra je pořídí v jiné kvalitě než střední.
import { checkQuality } from '../lib/fixed-scene.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, checkRenderer, T } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const shots = process.env.LEISURE_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', timezoneId: 'Europe/Prague' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const wait = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 120_000 * T });
  const sim = s => ev(s => game.waitSim(s), s);
  const key = async code => { await page.keyboard.down(code); await sim(0.13); await page.keyboard.up(code); };
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', process.env.LEISURE_QUALITY ?? 'medium');
  await page.goto(url.href);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page);
  await checkQuality(page, process.env.LEISURE_QUALITY ?? 'medium');
  await checkRenderer(page);
  const dialog = page.locator('#dialog:not(.hidden)');
  const primary = dialog.locator('.opts button:not(.secondary)').first();
  const setTime = (m, d, hour) => ev(([m, d, hour]) => {
    game.time.setDate(2026, m, d); game.time.seconds = hour * 3600; game.time.paused = true;
    game.city.weather.force('clear', 9999, true); game.city.weather.snowCover = 0; game.city.weather.wet = 0;
    game.economy.money = 20000;
  }, [m, d, hour]);
  const go = async (x, z) => {
    await ev(([x, z]) => { game.player.spawn(x, z, 0); game.rig.target.copy(game.player.pos); game.rig.snap(); }, [x, z]);
    await wait(() => { const p = game.player.pos; return game.world.isAreaLoaded(p.x, p.z, 250) && !game.world.pendingApply; });
    await ev(([x, z]) => game.player.spawn(x, z, 0), [x, z]);
    await sim(1);
  };
  const stats = () => ev(() => ({ calls: game.renderer.info.render.calls, triangles: game.renderer.info.render.triangles }));
  const shot = async (name, eye, aim) => {
    if (eye) await ev(({ eye, aim }) => {
      game.rig.update = () => { game.camera.position.set(...eye); game.camera.lookAt(...aim); };
    }, { eye, aim });
    await sim(1.5);
    console.log(name, await stats());
    if (shots) {
      await ev(() => document.querySelectorAll('#hud,#minimap').forEach(e => e.style.visibility = 'hidden'));
      await page.screenshot({ path: `${shots}/${name}.jpg`, type: 'jpeg', quality: 88 });
      await ev(() => document.querySelectorAll('#hud,#minimap').forEach(e => e.style.visibility = ''));
    }
    if (eye) await ev(() => { delete game.rig.update; });
  };
  const offer = async label => {
    await wait(label => game.offers.some(o => o.label.includes(label)), label);
  };
  const leave = async () => {
    await ev(() => game.interiors.exit());
    await wait(() => game.outdoors && !game.fading);
  };

  // ---------- tržnice a výstavní sál ----------
  // LEISURE_FROM=grebovka|lazne přeskočí předchozí úseky
  const part = process.env.LEISURE_FROM;
  await setTime(7, 15, 11);
  if (!part) for (const [id, venue, lat, lon, price] of [['market-hall', 'marketHall', 50.10014, 14.44556, 0], ['art-centre', 'artCentre', 50.10679, 14.44755, 360]]) {
    const [x, z] = toLocal(lat, lon);
    await go(x + 6, z + 6);
    await sim(1);
    const door = await ev(([x, z]) => {
      const all = game.attractions.doorMarkers.wanted.map(d => [d.x, d.z]);
      for (const d of game.places.doors) all.push([d.x, d.z]);
      return all.sort((p, q) => Math.hypot(p[0] - x, p[1] - z) - Math.hypot(q[0] - x, q[1] - z))[0];
    }, [x, z]);
    assert.ok(Math.hypot(door[0] - x, door[1] - z) < 40, id + ': chybějí dveře');
    await go(...door);
    const name = await ev(async venue => (await import('/src/attractions/calendar.ts')).VENUES[venue].name, venue);
    await offer(name);
    const money = await ev(() => game.economy.money);
    await key('KeyE');
    await dialog.waitFor();
    await primary.click();
    await wait(id => game.interiors.current?.type === id && !game.fading, id);
    assert.equal(await ev(() => game.economy.money), money - price);
    await sim(1);
    // Hráč stojí u vchodu přesně v místě kamery; bez posunu by na snímku zbyla odříznutá špička nosu.
    await ev(() => { game.player.pos.x = 3.5; game.player.sync(); });
    await shot(id, [0, 1.75, id === 'market-hall' ? 24 : 7], [0, 1.6, -4]);
    await leave();
    assert.ok(await ev(([x, z]) => Math.hypot(game.player.pos.x - x, game.player.pos.z - z) < 4, door), id + ': návrat ke dveřím');
    console.log(id, 'v pořádku');
  }

  // ---------- Grébovka ----------
  if (part !== 'lazne') {
  await go(1640, 2110);
  const floor = await ev(() => {
    const ground = game.terrain.heightAt(1648.42, 2095.75), y = game.collision.groundAt(1648.42, 2095.75, 1e3).y;
    return { ground, y };
  });
  assert.ok(floor.y > floor.ground + 0.3, 'altán má pochozí podlahu nad terénem: ' + JSON.stringify(floor));
  await shot('grebovka-altan', [1628, floor.ground + 1.5, 2116], [1648, floor.ground + 4, 2096]);
  await go(1590, 1966);
  const pool = await ev(() => game.terrain.heightAt(1590, 1966));
  await shot('grebovka-grotta', [1594, pool + 2.6, 1968], [1583, pool + 4, 1950]);
  const vineyard = async name => {
    await go(1640, 2110);
    await shot(name, [1628, floor.ground + 1.5, 2116], [1648, floor.ground + 4, 2096]);
    await shot(name + '-zdalky', [1600, floor.ground + 14, 2160], [1650, floor.ground - 2, 2085]);
  };
  await vineyard('vinice-leto');
  await setTime(1, 15, 12);
  await vineyard('vinice-zima');
  await ev(() => { game.city.weather.snowCover = 0.9; });
  await sim(1);
  assert.ok(await ev(() => game.city.weather.snowCover > 0.8), 'sníh vydrží do snímku');
  await vineyard('vinice-snih');
  }

  // ---------- Žluté lázně ----------
  await setTime(7, 15, 15);
  // teplotu počasí průběžně přepočítává, pro koupací den ji podržet
  await ev(() => Object.defineProperty(game.city.weather, 'temp', { configurable: true, get: () => 28, set: () => {} }));
  const [dx, dz] = await ev(async () => { const { DESK } = await import('/src/attractions/riverBeachLogic.ts'); return [DESK.x, DESK.z]; });
  await go(dx, dz);
  await offer('Žluté lázně');
  const before = await ev(() => game.economy.money);
  await key('KeyE');
  await dialog.waitFor();
  await primary.click();
  await sim(0.5);
  assert.equal(await ev(() => game.economy.money), before - 150);
  assert.equal(await ev(() => game.attractions.hasTicket('riverBeach')), true);
  await shot('zlute-lazne', [-500, 14, 4185], [-552, 3, 4245]);
  // Lidé na lehátkách vznikají až kolem hráče: volné místo se hledá na louce, ne už od pokladny.
  await go(-548, 4219);
  await sim(3);
  await shot('zlute-lazne-lehatka', [-556, 5.2, 4222], [-548, 3.8, 4214]);
  const free = await ev(async () => {
    const { LOUNGERS } = await import('/src/attractions/riverBeachLogic.ts');
    const p = game.player.pos, near = [...LOUNGERS].sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    const l = near.find(l => !game.riverBeach.loungers.some(q => q.x === l.x && q.z === l.z && game.seated.occupied(q.key)));
    return [l.x + Math.sin(l.h) * 1.2, l.z + Math.cos(l.h) * 1.2];
  });
  await ev(([x, z]) => game.player.spawn(x, z, 0), free);
  await offer('lehátko');
  await key('KeyE');
  await wait(() => game.riverBeach.resting);
  await shot('zlute-lazne-odpocinek');
  await offer('Vstát');
  await key('KeyE');
  await wait(() => !game.riverBeach.resting && game.player.mode === 'foot');
  // Schodiště: z břehu do vody a zpět.
  const walk = async (from, to, seconds) => {
    await ev(([x, z]) => { game.player.pos.set(x, game.collision.groundAt(x, z).y, z); game.player.sync(); }, from);
    await ev(([a, b]) => { game.rig.yaw = Math.atan2(b[0] - a[0], b[1] - a[1]); game.rig.follow = false; }, [from, to]);
    await page.keyboard.down('KeyW');
    await sim(seconds);
    await page.keyboard.up('KeyW');
    return ev(() => ({ x: game.player.pos.x, z: game.player.pos.z, y: game.player.pos.y, swimming: game.player.swimming }));
  };
  const top = [-578.6, 4301.4], far = [-606, 4294.5];
  const swum = await walk(top, far, 16);
  assert.equal(swum.swimming, true, 'ze schodů se dá vejít do vody: ' + JSON.stringify(swum));
  const back = await walk([-596, 4297], top, 24);
  assert.equal(back.swimming, false, 'z vody se dá vyjít po schodech: ' + JSON.stringify(back));
  assert.ok(back.y > 1.5, 'plavec vyšel až na břeh: ' + JSON.stringify(back));
  const beach = (u, v) => ev(async ([u, v]) => { const p = (await import('/src/attractions/riverBeachLogic.ts')).beachPoint(u, v); return [p.x, p.z]; }, [u, v]);
  // Molo: z trávy na plovoucí hlavu a zpátky na trávu, jen chůzí (mezerník se nemačká) a suchou nohou.
  const lawn = await beach(141, 1), head = await beach(141, -20.2);
  await go(...lawn);
  const stroll = async (from, to) => {
    await ev(([a, b]) => { game.rig.yaw = Math.atan2(b[0] - a[0], b[1] - a[1]); game.rig.follow = false; }, [from, to]);
    await ev(([x, z]) => {
      const log = window.__stroll = { air: 0, swam: false, done: false };
      const tick = () => {
        const p = game.player;
        log.swam ||= p.swimming; if (!p.onGround) log.air++;
        log.done = Math.hypot(p.pos.x - x, p.pos.z - z) < 0.8;
        if (!log.done && window.__stroll === log) requestAnimationFrame(tick);
      };
      tick();
    }, to);
    await page.keyboard.down('KeyW');
    try { await wait(() => window.__stroll.done); } finally { await page.keyboard.up('KeyW'); }
    return ev(() => ({ x: game.player.pos.x, y: game.player.pos.y, z: game.player.pos.z, ...window.__stroll }));
  };
  const level = await ev(([x, z]) => game.terrain.waterLevelAt(x, z), head);
  const out = await stroll(lawn, head);
  assert.ok(!out.swam && !out.air && Math.abs(out.y - level - 0.45) < 0.1, 'z trávy se dojde na hlavu mola: ' + JSON.stringify({ ...out, level }));
  const home = await stroll(head, lawn);
  const grass = await ev(([x, z]) => game.terrain.heightAt(x, z), [home.x, home.z]);
  assert.ok(!home.swam && !home.air && Math.abs(home.y - grass) < 0.1, 'z mola se dojde zpět na trávu: ' + JSON.stringify({ ...home, grass }));
  console.log('molo', JSON.stringify({ tam: out, zpet: home }));
  const view = async (name, [eu, ev1, up], [au, av]) => {
    const e = await beach(eu, ev1), a = await beach(au, av);
    await go(...e);
    const ground = await ev(([x, z]) => game.collision.groundAt(x, z).y, e);
    // hráč stojí za kamerou
    await ev(([x, z]) => { game.player.pos.x = x; game.player.pos.z = z; game.player.sync(); }, [e[0] - (a[0] - e[0]) * 0.1, e[1] - (a[1] - e[1]) * 0.1]);
    await shot(name, [e[0], ground + up, e[1]], [a[0], ground + 0.6, a[1]]);
  };
  await view('zlute-lazne-molo', [128, -2, 2.2], [141, -16]);
  await view('zlute-lazne-hriste', [200, 24, 4], [219, 9]);
  await view('zlute-lazne-obcerstveni', [98, 5, 2.2], [99, 27]);
  await view('zlute-lazne-prehled', [70, 32, 14], [150, 0]);
  // Občerstvení: nákup u pultu strhne peníze.
  const counter = await beach(92, 25.5);
  await go(...counter);
  await offer('Občerstvení');
  const cash = await ev(() => game.economy.money);
  await key('KeyE');
  await dialog.waitFor();
  await primary.click();
  await sim(0.5);
  assert.ok(await ev(() => game.economy.money) < cash, 'občerstvení se platí');
  await ev(() => { Object.defineProperty(game.city.weather, 'temp', { configurable: true, writable: true, enumerable: true, value: 0 }); });
  await setTime(12, 15, 13);
  assert.equal(await ev(() => game.attractions.isOpen('riverBeach')), false);
  await sim(1.5);
  await shot('zlute-lazne-zima', [-500, 14, 4185], [-552, 3, 4245]);

  // ---------- vrtulník ----------
  await setTime(7, 15, 11);
  await ev(() => { game.vehicles.wind.z = 3; });
  await go(5645, -3498);
  await offer('vrtulník');
  const fare = await ev(() => game.economy.money);
  await key('KeyE');
  await dialog.waitFor();
  await primary.click();
  await wait(() => game.attractions.helicopter.active && !game.fading);
  assert.equal(await ev(() => game.economy.money), fare - 4000);
  await sim(4);
  await shot('vrtulnik-start');
  // Posun po okruhu k Vyšehradu a na jih od Hradu; let sám běží simulovaným časem.
  for (const [name, at] of [['vrtulnik-vysehrad', 290], ['vrtulnik-hrad', 700], ['vrtulnik-stare-mesto', 830]]) {
    await ev(at => { game.attractions.helicopter.flight.elapsed = at; }, at);
    await wait(() => { const p = game.player.pos; return game.world.isAreaLoaded(p.x, p.z, 300) && !game.world.pendingApply; });
    await sim(2);
    const y = await ev(() => game.player.pos.y - game.terrain.heightAt(game.player.pos.x, game.player.pos.z));
    assert.ok(y > 300, 'výška nad terénem ' + y);
    await shot(name);
  }
  await ev(() => { game.attractions.helicopter.flight.elapsed = 1198; });
  await wait(() => !game.attractions.helicopter.active && game.player.mode === 'foot' && !game.fading);
  assert.ok(await ev(() => Math.hypot(game.player.pos.x - 5645, game.player.pos.z + 3498) < 15), 'návrat k metru Prosek');
  assert.equal(await ev(() => game.attractions.hasTicket('helicopter')), false);

  assert.deepEqual(errors, []);
  console.log('Atrakce IV: tržnice, výstavní sál, Grébovka, Žluté lázně a vrtulník bez chyb v konzoli.');
} finally { await browser.close(); }
