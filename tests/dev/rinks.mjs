// Sezóna, pokladny, fyzika a lidé na obou veřejných kluzištích.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser({ longRun: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const ev = (fn, arg) => page.evaluate(fn, arg);
const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 60_000 * T });
const place = (i, where) => ev(([i, where]) => {
  const g = window.game, rink = g.attractions.rinks[i];
  const { x, z } = rink[where];
  g.player.spawn(x, z);
  g.rig.target.copy(g.player.pos);
  g.rig.snap();
}, [i, where]);
const settle = (s) => ev((s) => window.game.waitSim(s), s);

try {
  await fixClock(page, [2026, 12, 10]);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 180_000 });
  await ev(() => {
    const g = window.game;
    g.economy.money = 2000;
    // Pokladny ověř v režimu skutečného času, jen se stálým zdrojem hodin (17:00 v Praze).
    g.time.clock = () => Date.UTC(2026, 11, 10, 16);
    g.time.update(0);
    g.city.weather.force('clear', 999, true);
    window.testTemp = -3;
    Object.defineProperty(g.city.weather, 'temp', { get: () => window.testTemp, set: () => {} });
  });

  for (const [i, price] of [350, 280].entries()) {
    await place(i, 'booth');
    await until((i) => {
      const g = window.game, r = g.attractions.rinks[i];
      return r.built && r.skaterN === [18, 26][i] && r.spectatorN >= 6 && r.frameN >= 3 && r.ice.mesh.visible && g.offers.some((o) => o.label.includes(r.title));
    }, i);
    // Dočasná plocha je bez lamp, mobiliáře a chodců; bruslaři se drží na ledě a navzájem se neprotnou.
    await settle(3);
    const area = await ev((i) => {
      const g = window.game, r = g.attractions.rinks[i], { x, z } = r.center, on = (p) => r.inside(p.x, p.z);
      const xz = (id) => ({ x: g.people.slots.x[id], z: g.people.slots.z[id] }), ice = r.skaters.map((k) => xz(k.id));
      // dvojice za ruce jede blíž u sebe než ostatní, měří se zvlášť
      let gap = Infinity, pair = Infinity;
      for (const [a, p] of ice.entries()) for (const [b, q] of ice.entries()) {
        if (b <= a) continue;
        const d = Math.hypot(p.x - q.x, p.z - q.z);
        if (b === a + 1 && r.skaters[b].pair) pair = Math.min(pair, d); else gap = Math.min(gap, d);
      }
      const furniture = [];
      g.furniture.forEachNear(x, z, 30, (kind, fx, fz) => { if (on({ x: fx, z: fz })) furniture.push(kind); });
      return {
        // reflektory visí nad ledem na sloupcích za mantinelem, stožár na ledě stát nesmí
        lamps: g.city.lamps.index.query(x, z, 40).filter((l) => on(l) && l.head === undefined).length, lights: g.city.lamps.index.query(x, z, 40).filter((l) => on(l) && l.head !== undefined).length, furniture, gap, pair,
        off: ice.filter((p) => !on(p)).length, watching: r.spectators.filter((s) => on(xz(s.id))).length,
        walkers: g.peds.peds.filter(on).length,
      };
    }, i);
    assert.deepEqual({ ...area, gap: area.gap > 0.55, pair: area.pair > 0.45 && area.pair < 0.8 }, { lamps: 0, lights: 8, furniture: [], gap: true, pair: true, off: 0, watching: 0, walkers: 0 }, JSON.stringify(area));
    console.log(JSON.stringify(area));
    const before = await ev(() => ({ money: window.game.economy.money, time: window.game.time.abs }));
    await page.keyboard.press('KeyE');
    await until(() => window.game.hud.dialogOpen);
    await page.keyboard.press('Digit1');
    await until((i) => window.game.attractions.rinks[i].hasEntry, i);
    assert.deepEqual(await ev((i) => {
      const g = window.game;
      return { money: g.economy.money, time: g.time.abs, live: g.time.live, expires: g.attractions.rinks[i].until };
    }, i), { money: before.money - price, time: before.time, live: true, expires: before.time + 7200 });
    if (i === 0) assert.equal(await ev(() => window.game.attractions.rinks[1].hasEntry), false);

    await settle(0.15);
    const entered = await ev((i) => {
      const g = window.game, r = g.attractions.rinks[i], p = g.player;
      const gate = r.world(-r.w - 3.2, 0);
      p.spawn(gate.x, gate.z);
      g.input.setVirtual('KeyW', 1);
      const yaw = Math.atan2(r.c, -r.s);
      for (let k = 0; k < 40; k++) p.update(0.05, yaw);
      g.input.setVirtual('KeyW', 0);
      return r.inside(p.pos.x, p.pos.z);
    }, i);
    assert.ok(entered, 'na led lze dojít mezerou v mantinelu přes nájezd');
    await place(i, 'center');
    await until(() => window.game.player.skating);
    const ground = await ev((i) => {
      const g = window.game, r = g.attractions.rinks[i], p = g.player.pos;
      return Math.abs(p.y - r.floorAt(p.x, p.z));
    }, i);
    assert.ok(ground < 0.08, 'hráč stojí na povrchu ledu');
    await page.keyboard.down('KeyW');
    await settle(0.7);
    await page.keyboard.up('KeyW');
    const speed = () => ev(() => window.game.player.vel.length());
    const pushed = await speed();
    assert.ok(pushed > 2, `rychlost po odrazu: ${pushed}`);
    await settle(0.35);
    const glide = await speed();
    assert.ok(glide > pushed * 0.7, `skluz po puštění směru: ${pushed} → ${glide}`);
    await page.keyboard.down('Space');
    await settle(0.5);
    await page.keyboard.up('Space');
    assert.ok(await speed() < glide * 0.3, 'mezerník na ledě brzdí');

    // Dotykový skok posílá jen press, bez virtuální držené klávesy.
    const tapped = await ev((i) => {
      const g = window.game, r = g.attractions.rinks[i], p = g.player;
      p.spawn(r.center.x, r.center.z);
      p.vel.set(0, 0, 3);
      g.input.press('Space');
      p.update(0.05, 0);
      g.input.endFrame();
      p.update(0.05, 0);
      return p.vel.length();
    }, i);
    assert.ok(tapped < 1.8, 'dotykový stisk brzdí i po prvním snímku');

    // Vyjet proti dlouhému mantinelu. Vnější normála zde míří do plochy.
    const impact = await ev((i) => {
      const g = window.game, r = g.attractions.rinks[i], p = g.player;
      const { x, z } = r.world(r.w - 0.55, 0);
      p.spawn(x, z); p.vel.set(r.c * 7, 0, -r.s * 7);
      p.update(0.05, 0);
      return { recovery: p.iceRecovery, onIce: r.inside(p.pos.x, p.pos.z) };
    }, i);
    assert.ok(impact.recovery > 0 && impact.onIce, JSON.stringify(impact));
    console.log(`✓ ${i === 0 ? 'Václavské náměstí' : 'Letná'}: vstup a půjčovné ${price} Kč, lidé, skluz, brzda, pád u mantinelu`);
  }

  await ev(() => { window.game.time.paused = true; window.game.time.seconds = 18 * 3600; });
  await until(() => {
    const g = window.game;
    const { center } = g.attractions.rinks[1], dark = !g.city.lamps.index.query(center.x, center.z, 40).some((l) => l.head !== undefined);
    return dark && !g.player.skating && !g.attractions.rinks[1].open && g.attractions.rinks[1].skaterN === 0 && g.attractions.rinks[1].spectatorN === 0;
  });
  await ev(() => { window.game.time.seconds = 18.5 * 3600; });
  await until(() => window.game.player.skating);
  await ev(() => { window.testTemp = 2; });
  await until(() => {
    const g = window.game, r = g.attractions.rinks[1];
    return r.built && !r.open && r.skaterN === 0 && !g.player.skating;
  });
  await ev(() => { window.testTemp = -3; window.game.time.seconds = 19 * 3600; });
  await until(() => !window.game.player.skating && !window.game.attractions.rinks[1].hasEntry);
  const wall = await ev(() => {
    const r = window.game.attractions.rinks[1];
    return { ...r.world(r.w - 0.2, 0), y: r.floorAt(r.center.x, r.center.z) };
  });
  const hitsWall = () => ev(({ x, z, y }) => window.game.collision.resolve(x, z, 0.35, y).hit, wall);
  assert.ok(await hitsWall(), 'mantinel stojí i po vypršení vstupu');
  await ev(() => { window.game.time.setDate(2027, 3, 8); });
  await until(() => {
    const g = window.game, r = g.attractions.rinks[1];
    return !r.built && !r.ice.mesh.visible && g.collision.rinkFloorAt(r.center.x, r.center.z) === undefined;
  });
  assert.equal(await hitsWall(), false, 'mimo sezónu nezůstane neviditelný mantinel');
  assert.deepEqual(errors, []);
  console.log('✓ údržba, znovuotevření, obleva, vypršení vstupu a úklid ledu; bez chyb v konzoli');
} finally { await browser.close(); }
