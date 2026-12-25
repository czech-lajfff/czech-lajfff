// Dokončení skutečné směny na přívozu v prohlížeči. Dlouhou plavbu integrujeme stejným dt jako Game.frame,
// s virtuálním kormidlem (bez přesunu lodi ani přeskočení zastávek). Převzetí, odjezd i mola přes skutečné E/F.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
const browser = await launchBrowser({ longRun: true });
const page = await browser.newPage({ viewport: { width: 1000, height: 680 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('lang', 'en');
url.searchParams.set('quality', 'low');
const prompt = page.locator('#hud-prompt.show');
const open = () => page.keyboard.press('KeyF');
try {
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 60000 * T });
  const result = () => page.locator('#dialog-heading').textContent();
  const ev = (fn, v) => page.evaluate(fn, v);
  const pier = async (short, dir, date, seconds) => {
    await ev(({ short, dir, date, seconds }) => {
      const g = window.game, p = g.ferryDriver.routes.find(r => r.line.route.short === short && r.line.variant.dir === dir).piers[0];
      g.time.setDate(...date); g.time.seconds = seconds; g.time.paused = true;
      g.city.weather.force('clear', 999, true);
      const shore = g.collision.freeSpot(p.x, p.z, 0.5, 28);
      if (!shore) throw Error(`Břeh nenalezen: ${p.name}`);
      g.player.spawn(shore.x, shore.z);
      g.rig.target.copy(g.player.pos); g.rig.snap();
      window.__ferrySpeech ??= [];
      g.audio.say = (str, lang = 'cs-CZ') => window.__ferrySpeech.push([str, lang]);
    }, { short, dir, date, seconds });
    await prompt.filter({ hasText: `Take charge of ferry ${short}` }).waitFor({ timeout: 15000 * T });
  };

  // Sezónní P5 v prosinci nepřijme směnu.
  await pier('P5', 0, [2026, 12, 10], 8 * 3600);
  await open();
  await page.getByText(/doesn’t run out of season/).first().waitFor({ timeout: 3000 * T });
  assert.equal(await ev(() => window.game.ferryDriver.active || window.game.hud.dialogOpen), false);

  // Dialog může přežít změnu režimu: ověř guard znovu až při volbě spoje.
  await pier('P2', 0, [2026, 12, 10], 11 * 3600);
  await open();
  const p2 = page.getByRole('button', { name: /P2 → Podhoří.*11:13/ });
  await p2.waitFor();
  await ev(() => { window.game.fading = true; });
  await p2.click();
  assert.equal(await ev(() => {
    const g = window.game;
    g.fading = false;
    return g.ferryDriver.active || g.transitSys.workingFerry !== null;
  }), false);

  // P1: nelze vyplout před odjezdem; ukončení nepřidá peníze ani statistiky.
  await pier('P1', 1, [2026, 6, 15], 11 * 3600);
  let cash = await ev(() => window.game.economy.money);
  await open();
  await page.getByRole('button', { name: /P1 → Sedlec/ }).click({ timeout: 5000 * T });
  assert.equal(await ev(() => window.game.ferryDriver.shift.phase), 'moored');
  await page.keyboard.press('KeyE');
  assert.equal(await ev(() => window.game.ferryDriver.shift.phase), 'moored');
  await open();
  await page.getByRole('button', { name: /End duty/ }).click();
  assert.equal(await ev(() => window.game.economy.money), cash);
  assert.equal(await ev(() => window.game.transitSys.workingFerry), null);
  await ev(() => window.game.waitSim(0.25));

  // P5: přes Kotevní, s palubou sledovanou pomocí sdílených instancí lidí.
  await pier('P5', 0, [2026, 6, 15], 8 * 3600);
  // Osa automatického přívozu v obou směrech musí vést kolem pilířů. Ověř celý trup,
  // ne pouze střed a ne pouze absenci penalizací při jedné jízdě kapitána.
  const crossings = await ev(async () => {
    const { FERRY_CLEARANCE, ferryHullBlocked } = await import('/src/transit/ferryDuty.ts');
    const g = window.game;
    return g.transitSys.lines.filter(l => l.route.short === 'P5').map(({ track }) => {
      let samples = 0;
      for (let s = 2; s < track.length - 2; s += 0.25) {
        const [x, z] = track.sample(s);
        if (z < 2257 || z > 2295) continue;
        const [fx, fz] = track.sample(s + 2), [bx, bz] = track.sample(s - 2);
        const h = Math.atan2(fx - bx, fz - bz), y = g.terrain.waterLevelAt(x, z);
        assertInPage(g.terrain.isWater(x, z) && !ferryHullBlocked(x, z, h,
          (px, pz, r) => g.collision.resolve(px, pz, r, y - 0.35, 1.4).hit ||
            g.collision.hitsBridgeNavigation(px, pz, r, y, FERRY_CLEARANCE)), { x, z, h });
        samples++;
      }
      return samples;
    });
    function assertInPage(ok, pos) { if (!ok) throw Error(`Osa přívozu zasáhla překážku: ${JSON.stringify(pos)}`); }
  });
  assert.equal(crossings.length, 2);
  assert.ok(crossings.every(n => n > 100), JSON.stringify(crossings));
  const ferry = await page.evaluateHandle(() => window.game.transitSys.cars.find(c => c.line.route.short === 'P5'));
  cash = await ev(() => window.game.economy.money);
  await open();
  await page.getByRole('button', { name: /P5 → Výtoň.*8:00/ }).click({ timeout: 5000 * T });
  assert.equal(await ev(car => {
    const g = window.game;
    return !!car && car === g.ferryDriver.shift.car && car === g.transitSys.workingFerry;
  }, ferry), true, 'Kapitán převzal původní loď P5');
  assert.equal(await ev(() => window.game.ferryDriver.passengers.group.people === window.game.people), true);
  await ev(() => window.game.waitSim(6.2));
  assert.equal(await ev(() => window.game.ferryDriver.passengers.aboard), 3);
  assert.equal(await ev(() => {
    const g = window.game;
    g.save();
    const s = JSON.parse(localStorage.getItem('prague-life-save'));
    return s.ferry.trips === 0 && !g.terrain.isWater(...s.pos) && s.pos[0] !== g.player.pos.x;
  }), true, 'Rozjetý spoj se neukládá na vodě');

  const sail = async (name, top) => {
    await prompt.filter({ hasText: 'Cast off and depart' }).waitFor({ timeout: 5000 * T });
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => window.game.ferryDriver.shift?.phase === 'sailing', null, { timeout: 5000 * T });
    const trace = await ev((top) => {
      const g = window.game, driver = g.ferryDriver, sh = driver.shift, mesh = sh.car.mesh, input = g.input;
      const berth = sh.route.piers[sh.next].berth, dt = 0.05, route = sh.route;
      g.vehicles.wind.set(1, 0, 0);
      let maxV = 0;
      const samples = [];
      const run = () => {
        for (let i = 0; i < 4800; i++) {
          const p = mesh.position, d = Math.hypot(p.x - berth.x, p.z - berth.z);
          if (d < 5 && sh.speedOverGround < 0.6 && g.time.abs >= sh.earliestArrival) return { d, maxV, rough: sh.rough, seconds: g.time.abs - sh.earliestArrival + sh.depart[sh.next] - sh.depart[sh.docked] };
          const dest = route.via[sh.next - 1][sh.waypoint] ?? berth;
          const bearing = Math.atan2(dest.x - p.x, dest.z - p.z) - mesh.rotation.y;
          const turn = Math.atan2(Math.sin(bearing), Math.cos(bearing));
          const desired = (d < 2.5 ? 0 : Math.min(top, Math.sqrt(0.9 * Math.max(0, d - 2.5)))) * Math.max(0, Math.cos(turn));
          const throttle = d < 3.5 ? 0 : Math.max(-1, Math.min(1, (Math.max(0.18, desired) - sh.car.speed) * 2));
          if (i % 200 === 0) samples.push([i, Math.round(d), +mesh.rotation.y.toFixed(2), +turn.toFixed(2), +sh.car.speed.toFixed(2)]);
          input.setVirtual('KeyW', Math.max(0, throttle));
          input.setVirtual('KeyS', Math.max(0, -throttle));
          input.setVirtual('KeyD', Math.max(0, -turn * 2));
          input.setVirtual('KeyA', Math.max(0, turn * 2));
          g.offers = [];
          g.time.advance(dt);
          driver.update(dt);
          maxV = Math.max(maxV, sh.speedOverGround);
        }
        throw Error(`Plavba bez přistání: ${JSON.stringify({ x: mesh.position.x, z: mesh.position.z, berth, speed: sh.car.speed, heading: mesh.rotation.y, rough: sh.rough, samples })}`);
      };
      try { return run(); }
      finally { for (const k of ['KeyW', 'KeyS', 'KeyA', 'KeyD']) input.setVirtual(k, 0); }
    }, top);
    console.log(`Přiblížení k molu ${name}:`, trace);
    assert.ok(trace.maxV > 1.5 && trace.rough === 0);
    await prompt.filter({ hasText: `Dock: ${name}` }).waitFor({ timeout: 5000 * T });
    await page.keyboard.press('KeyE');
  };
  await sail('Kotevní', 2.4);
  await page.waitForFunction(() => window.game.ferryDriver.shift?.phase === 'moored', null, { timeout: 15000 * T });
  assert.equal(await ev(() => window.game.ferryDriver.shift.alighted), 1);
  assert.equal(await ev(() => {
    const g = window.game, sh = g.ferryDriver.shift, shore = sh.lastShore;
    g.save();
    const s = JSON.parse(localStorage.getItem('prague-life-save'));
    return s.pos[0] === shore.x && s.pos[1] === shore.z && s.height === shore.y
      && s.ferry.trips === 0 && !g.terrain.isWater(...s.pos) && !('shift' in s);
  }), true, 'Uložení po zastávce použije Kotevní a neuschová rozjetý spoj');

  assert.equal(await ev(() => window.game.ferryDriver.passengers.aboard), 4);
  await ev(() => { const g = window.game; g.time.advance(5); });
  await sail('Výtoň', 3.4);
  await page.locator('#dialog-heading').waitFor({ timeout: 15000 * T });
  assert.equal(await result(), 'Ferry captain');
  const end = await ev(() => {
    const g = window.game;
    g.save();
    return { stats: g.ferryDriver.stats, money: g.economy.money, position: g.player.mode,
      free: !g.terrain.isWater(g.player.pos.x, g.player.pos.z), lease: g.transitSys.workingFerry,
      saved: JSON.parse(localStorage.getItem('prague-life-save')).ferry, speech: window.__ferrySpeech };
  });
  assert.equal(end.stats.trips, 1);
  assert.equal(end.stats.passengers, 5);
  assert.ok(end.stats.best >= 70 && end.stats.earned >= 1 && end.stats.earned <= 10, JSON.stringify(end.stats));
  assert.equal(end.money, cash + end.stats.earned);
  assert.equal(end.position, 'foot');
  assert.equal(end.free, true);
  assert.equal(end.lease, null);
  assert.deepEqual(end.saved, end.stats);
  assert.equal(await ev(car => {
    const boats = window.game.transitSys.cars.filter(c => c.line.route.short === 'P5');
    return boats.length === 1 && boats[0] === car;
  }, ferry), true, 'Po směně zůstává jediná původní loď');
  await ferry.dispose();
  assert.deepEqual(end.speech.map(([str, lang]) => [str, lang]), [
    ['Příští přístaviště: Kotevní.', 'cs-CZ'], ['Přístaviště: Kotevní.', 'cs-CZ'],
    ['Příští přístaviště: Výtoň.', 'cs-CZ'], ['Přístaviště: Výtoň.', 'cs-CZ'],
  ]);
  await page.reload();
  await startGame(page, { buttonTimeout: 60000 * T });
  await ev(() => window.game.waitSim(0.25));
  assert.deepEqual(await ev(() => {
    const g = window.game;
    return { stats: g.ferryDriver.stats, money: g.economy.money, active: g.ferryDriver.active, lease: g.transitSys.workingFerry };
  }), { stats: end.stats, money: end.money, active: false, lease: null }, 'Obnova nezopakuje výplatu ani směnu');
  assert.deepEqual(errors, []);
  console.log('✓ Směna přes Kotevní, nástup a výstup, česky mluvená hlášení, jednorázová mzda a uložení; bez chyb v konzoli.');
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
}
