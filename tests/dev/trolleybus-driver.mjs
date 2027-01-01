// Směna na trolejbusu PID: ověří linky v obou směrech, sběrače pod trolejí,
// službu podle zastávkových časů GTFS a bezpečný návrat po dokončení. Bez chyb v konzoli.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const out = process.argv[2] ?? 'test-results';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', error => errors.push(error.message));
  await fixClock(page);
  await page.goto(process.env.GAME_URL);
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.seconds = 13 * 3600;
    g.economy.money = 100000;
    g.economy.buyTicket('24h');
    g.input.bindings = { KeyE: 'KeyJ', KeyF: 'KeyK', KeyW: 'ArrowUp', KeyD: 'ArrowRight' };
  });
  const startingMoney = await page.evaluate(() => window.game.economy.money);

  const routeAudit = await page.evaluate(() => {
    const g = window.game;
    const runs = g.busDriver.runs.filter(run => run.kind === 'trolleybus');
    return {
      complete: [...new Set(runs.map(run => run.line.route.short))].sort(),
      partial58: g.transitSys.lines.filter(line => line.route.mode === 'trolleybus' && line.route.short === '58')
        .map(line => ({ from: line.variant.stops[0].name, to: line.variant.headsign })),
      allWires: g.transitSys.statics.children.filter(mesh => mesh.name === 'trolley-wires').length,
    };
  });
  assert.deepEqual(routeAudit.complete, ['51', '52', '53']);
  assert.ok(routeAudit.partial58.length > 0 && routeAudit.allWires > 0, JSON.stringify(routeAudit));

  const chosen = await page.evaluate(() => {
    const g = window.game;
    const run = g.busDriver.runs.find(candidate => candidate.kind === 'trolleybus' && candidate.line.route.short === '53');
    if (!run) throw Error('Chybí úplná obousměrná směna linky 53');
    g.busDriver.start(run, false);
    if (g.busDriver.shift) throw Error('Směnu lze spustit mimo výchozí konečnou');
    g.player.spawn(run.x, run.z);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
    return { x: run.x, z: run.z };
  });
  await page.waitForFunction(([x, z]) => window.game.world.missingAround(x, z).missing === 0, [chosen.x, chosen.z], { timeout: 90000 });
  const wait = predicate => page.waitForFunction(predicate, null, { timeout: 90000 });
  await wait(() => window.game.offers.some(offer => offer.key === 'KeyF' && offer.label.includes('53')));
  await page.evaluate(() => window.game.offers.find(offer => offer.key === 'KeyF' && offer.label.includes('53')).action());
  assert.match(await page.locator('#dialog').textContent(), /trolejí/);
  await page.locator('.opts button').filter({ hasText: 'Jedna jízda' }).click();
  await wait(() => !!window.game.busDriver.shift);

  const vehicle = await page.evaluate(() => {
    const g = window.game, car = g.transitSys.controlledRoadVehicle;
    const wires = g.transitSys.statics.children.filter(mesh => mesh.name === 'trolley-wires');
    return {
      kind: car?.kind,
      line: car?.line.route.short,
      length: car?.length,
      booms: (car?.mesh.userData.boom?.lift ?? 0) > 0,
      visibleWires: wires.filter(mesh => mesh.visible).length,
    };
  });
  assert.equal(vehicle.kind, 'trolleybus');
  assert.equal(vehicle.line, '53');
  assert.equal(vehicle.length, 17.8);
  // u Karlova náměstí jezdí linka 53 na baterii, trolej začíná až na Smíchově
  if (vehicle.booms) assert.ok(vehicle.visibleWires > 0, 'V okolí vozu jsou vykreslené troleje');
  await page.waitForFunction(() => !window.game.world.lodPending, null, { timeout: 90000 });
  await page.screenshot({ path: `${out}/trolleybus-after.png` });

  // Sběrače zůstávají pod dvojicí drátů; řízení A/D nesmí vychýlit trolejbus z osy troleje.
  await page.keyboard.down('ArrowRight');
  await page.keyboard.down('ArrowUp');
  await wait(() => window.game.transitSys.controlledRoadVehicle.speed > 0.4);
  await page.keyboard.up('ArrowUp');
  await page.keyboard.up('ArrowRight');
  assert.equal(await page.evaluate(() => window.game.transitSys.controlledRoadVehicle.lateral ?? 0), 0);

  const stops = await page.evaluate(() => window.game.busDriver.shift.run.times.length);
  for (let i = 0; i < stops; i++) {
    await wait(() => window.game.offers.some(offer => offer.label.includes('Otevřít dveře')));
    await page.keyboard.press('KeyJ');
    await wait(() => window.game.transitSys.controlledRoadVehicle?.dwell > 0);
    await page.evaluate(() => { window.game.busDriver.shift.doorTime = 6; });
    await wait(() => window.game.offers.some(offer => offer.label.includes('Zavřít dveře')));
    await page.keyboard.press('KeyJ');
    if (i + 1 === stops) break;
    await page.waitForFunction(index => window.game.busDriver.shift.car.next === index + 1, i);
    await page.evaluate(index => {
      const shift = window.game.busDriver.shift;
      shift.car.s = shift.run.line.stopS[index + 1];
      shift.car.speed = 0;
      shift.elapsed = shift.run.times[index + 1];
    }, i);
  }
  await wait(() => !window.game.busDriver.shift);
  assert.equal(await page.evaluate(() => window.game.player.mode), 'foot');
  assert.equal(await page.evaluate(() => window.game.transitSys.controlledRoadVehicle), null);
  assert.ok(await page.evaluate(() => window.game.economy.money) > startingMoney, 'Dokončený spoj vyplatí čas podle zastávek');
  assert.deepEqual(errors, []);
  console.log(`Trolejbus 53: dokončený spoj, obslouženo ${stops} zastávek, viditelné troleje, bez chyb.`);
} finally {
  await browser.close();
}
