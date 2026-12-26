// Telefon → směna → skutečný rozjezd → save/reload → dojetí (deterministické vzorky polohy) → výplata.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
url.searchParams.set('quality', 'medium');
const b = await launchBrowser({ longRun: true });
const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await fixClock(page, [2026, 6, 15]);
const run = (fn, a) => page.evaluate(fn, a);
const start = async () => {
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 240_000 });
  await startGame(page);
  await page.waitForFunction(() => !!window.game.roads.graph, null, { timeout: 45_000 * T });
};
const press = async key => {
  await page.keyboard.down(key);
  await run(() => window.game.waitSim(0.08));
  await page.keyboard.up(key);
};
const click = action => page.locator(`[data-a="${action}"]`).click({ timeout: 10_000 * T });
const place = async () => {
  await run(([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z, 0);
    g.time.setDate(2026, 6, 15); g.time.seconds = 8 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 48, true);
    g.city.weather.wet = 0.4;
    // Do pracovního vozu při zkoušce rozjezdu nenajíždí náhodná AI.
    g.roads.traffic.maxCars = 0;
  }, toLocal(50.07824, 14.41452));
  await page.waitForFunction(() => {
    const { world, player } = window.game;
    return world.isAreaLoaded(player.pos.x, player.pos.z, 80) && world.pendingApply === 0;
  }, null, { timeout: 45_000 * T });
};
const phone = async () => {
  await run(() => window.game.togglePhone(true));
  await click('maintenance');
};
const board = async () => {
  await run(() => {
    const g = window.game, v = g.roads.maintenance.work.truck;
    const h = v.heading + Math.PI / 2;
    g.player.spawn(v.pos.x + Math.sin(h) * 2.2, v.pos.z + Math.cos(h) * 2.2, h, v.pos.y);
  });
  await press('f');
  assert.equal(await run(() => window.game.roads.maintenance.driving), true);
};
try {
  await page.goto(url.href);
  await checkRenderer(page);
  await start();
  await place();
  await phone();
  await click('ap:maintenance:accept');
  assert.equal(await run(() => window.game.roads.maintenance.work?.truck.maintenance), 'sweep');
  await run(() => window.game.togglePhone(false));
  await board();
  await page.waitForFunction(() => window.game.player.avatar.duty === 'municipal');
  assert.equal(await run(() => window.game.maps.missionPoint), null);
  assert(await run(() => window.game.missions.panel()), 'údržba používá společný panel');
  const { count, drawn } = await run(() => {
    const g = window.game, batch = g.vehicles.parkedCars;
    return { count: batch.count, drawn: Array.from({ length: batch.count }, (_, i) => batch.bodyAt(i)?.body).includes('sweep') };
  });
  assert(count && drawn, 'jedoucí vůz je v dávce aut');
  await page.keyboard.down('w');
  await run(() => window.game.waitSim(1.7));
  await page.keyboard.up('w');
  const before = await run(() => {
    const g = window.game, w = g.roads.maintenance.work;
    const batch = g.vehicles.parkedCars;
    const i = Array.from({ length: batch.count }, (_, i) => i).find(i => batch.bodyAt(i)?.body === 'sweep');
    if (i === undefined || Math.abs(batch.wheelData.image.data[4 * i]) < 0.001)
      throw Error('V dávce se při rozjezdu neotáčí kolo údržby');
    const lamps = w.truck.model.lights?.[0];
    if (!lamps?.visible || lamps.name !== 'car-lights' || !w.truck.model.updateLamps)
      throw Error('Jedoucímu vozu údržby chybí světla');
    if (w.covered < 2) throw Error(`Rozjezd nic nepokryl: ${w.covered}`);
    if (!g.save()) throw Error('Uložení selhalo');
    const save = JSON.parse(localStorage.getItem('prague-life-save'));
    const { maintenance } = save.jobs;
    // Simulace přesného formátu původní větve: obě pole byla nahoře, bez obálky jobs.
    const courier = { deliveries: 3, earned: 120, ratingSum: 13, last: { stars: 4, reward: 38 } };
    delete save.jobs;
    return { stored: maintenance.shift, courier, money: g.economy.money, covered: w.covered, legacy: { ...save, maintenance, courier } };
  });
  // Při odchodu by pagehide přepsal ručně vložený save; vložit až v novém dokumentu.
  await page.addInitScript(s => localStorage.setItem('prague-life-save', JSON.stringify(s)), before.legacy);
  await page.reload();
  await start();
  await page.waitForFunction(() => !!window.game.roads.maintenance.work);
  await page.waitForFunction(() => window.game.player.avatar.duty === 'municipal');
  const restored = await run(() => {
    const g = window.game, m = g.roads.maintenance;
    // Compare the save-file representation: JSON omits optional undefined fields such as tunnelId.
    const shift = m.serialize().shift;
    return {
      shift: JSON.parse(JSON.stringify(shift)), covered: m.work.covered,
      driving: m.driving, courier: g.roads.courier.stats,
    };
  });
  assert.deepEqual(restored.shift, before.stored);
  assert.deepEqual(restored.courier, before.courier);
  assert(Math.abs(restored.covered - before.covered) < 1e-6);
  assert.equal(restored.driving, false);
  await board();
  const result = await run(() => {
    // Smyčka fyziky byla ověřena rozjezdem výše. Na zbytek jízdy posíláme skutečné body grafu
    // se stejnou roztečí jako fyzika, aby Mesa nemusela vykreslovat tisíce snímků.
    const g = window.game, m = g.roads.maintenance, w = m.work, v = w.truck;
    const start = w.route.segments[0];
    v.pos.x = start.x; v.pos.z = start.z; v.speed = 0; m.update(0.05);
    for (const s of w.route.segments) {
      const n = Math.ceil(s.length / 0.25);
      v.speed = 5;
      for (let i = 1; i <= n; i++) {
        const d = s.length * i / n;
        v.pos.x = s.x + s.dx * d; v.pos.z = s.z + s.dz * d;
        m.update(0.05);
      }
    }
    v.speed = 0;
    return { fraction: m.coverage, clock: w.mission.clock, limit: w.mission.limit };
  });
  assert(result.fraction > 0.95 && result.clock < result.limit * 0.8, JSON.stringify(result));
  await press('e');
  const done = await run(() => {
    const g = window.game, m = g.roads.maintenance;
    return { pay: m.serialize()?.last?.pay, rating: m.serialize()?.last?.stars, shift: m.serialize()?.shift, money: g.economy.money };
  });
  assert.equal(done.rating, 5);
  assert.equal(done.shift, undefined);
  await page.waitForFunction(() => window.game.player.avatar.duty === null);
  assert(done.pay > 0);
  assert.equal(done.money, before.money + done.pay);
  await press('e');
  assert.equal(await run(() => window.game.economy.money), done.money);
  const saved = await run(() => {
    const g = window.game, v = g.vehicles.current;
    if (!v?.maintenance || !g.save()) throw Error('Uložení po odevzdání směny ve voze selhalo');
    const save = JSON.parse(localStorage.getItem('prague-life-save'));
    return { distance: Math.hypot(save.pos[0] - v.pos.x, save.pos[1] - v.pos.z), pos: save.pos, height: save.height,
      v: save.v, money: save.money, maintenance: save.jobs.maintenance };
  });
  assert.equal(saved.v, await run(async () => (await import('/src/save/Save.ts')).SAVE_VERSION));
  assert.equal(saved.money, done.money);
  assert.equal(saved.maintenance.shift, undefined);
  assert.equal(saved.maintenance.last.pay, done.pay);
  assert(saved.distance <= 11, `Po odevzdání se hráč neuložil u vozu: ${saved.distance} m`);
  await press('f');
  assert.equal(await run(() => window.game.vehicles.vehicles.some(v => v.maintenance)), false);
  const exit = await run(() => {
    const g = window.game, { x, y, z } = g.player.pos;
    return { x, y, z, money: g.economy.money, mode: g.player.mode };
  });
  assert.equal(exit.mode, 'foot');
  assert.equal(exit.money, done.money);
  assert(Math.hypot(exit.x - saved.pos[0], exit.z - saved.pos[1], exit.y - saved.height) < 0.1,
    'Uložená poloha před vystoupením musí odpovídat bezpečnému výstupu z vozu');

  await place();
  await run(() => {
    const g = window.game;
    g.time.setDate(2026, 12, 10); g.city.weather.force('snow', 48, true);
  });
  await phone();
  await click('ap:maintenance:accept');
  assert.equal(await run(() => window.game.roads.maintenance.work?.truck.maintenance), 'plough');
  await page.waitForFunction(() => window.game.player.avatar.duty === 'municipal');
  await click('ap:maintenance:cancel');
  assert.equal(await run(() => window.game.vehicles.vehicles.some(v => v.maintenance)), false);
  await page.waitForFunction(() => window.game.player.avatar.duty === null);
  assert.deepEqual(errors, []);
  console.log(`✓ směna, rozjezd, save/reload, výplata ${done.pay} Kč právě jednou, zimní pluh a zrušení; bez chyb v konzoli`);
} finally {
  if (errors.length) console.error(errors);
  await b.close();
}
