// Revizor (#199): směna z telefonu, kontrola lidí ve třech tramvajích, přirážka, vyúčtování a obnovení po načtení.
// Snímky do SHOT_DIR; QUALITY=ultra zkontroluje podrobné vozy.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { fullShot, setBlind } from '../lib/blind-run.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.env.SHOT_DIR ?? 'test-results/inspector', quality = process.env.QUALITY ?? 'medium', blind = quality === 'ultra';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await fixClock(page, [2026, 6, 15, 6]);
  const url = new URL(`?quality=${quality}`, process.env.GAME_URL ?? 'http://localhost:5174/').href;
  await page.goto(url);
  await startGame(page, { buttonTimeout: 240000 });
  await checkRenderer(page);
  if (blind) await setBlind(page, true);
  const wait = (fn, arg) => page.waitForFunction(fn, arg, { timeout: blind ? 600000 : 120000 });
  const phoneButton = async () => {
    await page.evaluate(() => window.game.phone.toggle(true));
    await page.locator('#phone [data-a=mission-work]').click();
    await page.locator('#phone [data-a="jobs:inspector"]').click();
  };
  await page.evaluate(() => { window.game.city.weather.force('clear', 999, true); });
  await phoneButton();
  await wait(() => window.game.inspector.active && !window.game.phone.open);

  // nástup: vůz stojí uprostřed trasy v zastávce, hráč je u něj
  const ride = (n) => page.evaluate((n) => {
    const g = window.game, sys = g.transitSys;
    if (sys.riding) { sys.riding.dwell = 1; sys.exit(sys.riding); }
    if (sys.riding) throw Error('Nejde vystoupit');
    const lines = ['9', '22', '17', '1'];
    const car = sys.cars.filter(c => c.kind === 'tram' && !c.historic && lines.includes(c.line.route.short))[n];
    const i = Math.floor(car.line.stopS.length * (0.25 + 0.1 * n)); // každý vůz jinde, ať se nepřekrývají
    Object.assign(car, { s: car.line.stopS[i], speed: 0, stoppedAt: i, next: i + 1, dwell: 9999 });
    const [x, z] = car.line.track.sample(car.s - car.partLen / 2);
    g.player.spawn(x, z);
    sys.place(car, g.player.pos);
    sys.board(car);
    return car.line.route.short;
  }, n);
  const press = async (key, fn) => { 
    await page.keyboard.press(key);
    await wait(fn).catch(async () => { throw Error(`Klávesa ${key} nezabrala: ${await page.evaluate(() => {
      const g = window.game, { check, left, shift } = g.inspector;
      return JSON.stringify({ state: check?.state, valid: check?.valid, left: left.length, shift, offers: g.offers.map(o => [o.key, o.label]), ui: g.input.uiOpen, riding: !!g.transitSys.riding });
    })}`); });
  };

  await wait(() => /služební průkaz/.test(document.getElementById('hud-ticket').textContent));
  let shots = 0, people = 0;
  for (let n = 0; n < 6; n++) {
    const line = await ride(n);
    await wait(() => window.game.inspector.left.length > 0 || window.game.inspector.check).catch(() => { throw Error(`Linka ${line}: ve voze nikdo není`); });
    const count = await page.evaluate(() => window.game.inspector.left.length);
    console.log(`Linka ${line}: ${count} cestujících`);
    for (let i = 0; i < Math.min(count, 12); i++) {
      // nabídka je z čerstvého snímku po předchozí kontrole; cestující mohli mezitím vystoupit
      await waitForSim(page, 0.6, Math.max(30_000, (0.6) * 6000));
      if (!await page.evaluate(() => window.game.inspector.left.length)) break;
      await press('KeyF', () => window.game.inspector.check?.state === 'show');
      if (people === 1) await page.evaluate(() => { const c = window.game.inspector.check; Object.assign(c, { doc: { kind: 'none' }, valid: false, pays: true }); });
      const seen = await page.evaluate(async () => {
        const g = window.game;
        await g.waitSim(0.6);
        const c = g.inspector.check, s = g.people.slots, id = c.who.id, cam = g.camera;
        const head = cam.position.clone().set(s.x[id], s.y[id] + (c.who.standing ? 1.5 : 1.1), s.z[id]);
        const distance = Math.hypot(head.x - cam.position.x, head.z - cam.position.z), at = head.project(cam);
        return { valid: c.valid, kind: c.doc.kind, group: c.group, distance, x: at.x, y: at.y, z: at.z, hidden: s.y[id] < cam.position.y - 10 };
      });
      assert.ok(!seen.hidden && seen.distance > 0.7 && seen.distance < 1.9 && seen.z < 1, `cestující před revizorem: ${JSON.stringify(seen)}`);
      assert.ok(Math.abs(seen.x) < 0.6 && Math.abs(seen.y) < 0.9, `cestující v záběru: ${JSON.stringify(seen)}`);
      if (shots < 6 && (i < 2 || seen.group !== 'adult')) await fullShot(page, `${out}/${quality}-${++shots}-${seen.kind}.jpg`, blind);
      assert.ok(await page.evaluate(() => document.querySelector('#hud-prompt.show .prompt-note')?.textContent === window.game.inspector.note
        && document.getElementById('first-start').hidden), 'doklad stojí nad volbami a nápověda prvního spuštění je skrytá');
      if (seen.valid) await press('KeyE', () => window.game.inspector.check?.state === 'done');
      else {
        await press('KeyF', () => window.game.inspector.check?.state === 'surcharge');
        await page.waitForTimeout(200);
        await press('KeyE', () => window.game.inspector.check?.state === 'done');
      }
      people++;
    }
    const s = await page.evaluate(() => ({ ...window.game.inspector.shift }));
    if (s.checked >= 20 && s.vehicles >= 3) break;
  }
  const before = await page.evaluate(() => {
    const g = window.game;
    g.inspector.shift.paid = 1800; // půlhodina práce
    g.save();
    return { money: g.economy.money, shift: { ...g.inspector.shift } };
  });
  console.log('Směna', before.shift);
  assert.equal(before.shift.checked, people);
  assert.ok(before.shift.fined >= 1 && before.shift.missed === 0 && before.shift.wronged === 0);
  assert.ok(before.shift.checked >= 20 && before.shift.vehicles >= 3, 'směna splní podmínky kariéry');

  // rozdělaná směna přežije načtení
  await page.reload();
  await startGame(page, { buttonTimeout: 240000 });
  await wait(() => window.game.started && window.game.inspector.active);
  assert.equal(await page.evaluate(() => window.game.inspector.shift.checked), people);
  await phoneButton();
  await wait(() => !window.game.inspector.active);
  const after = await page.evaluate(() => ({ money: window.game.economy.money, row: window.game.missions.ratings.inspector }));
  assert.ok(Math.abs(after.money - before.money - 128) <= 2, `mzda za půl hodiny: ${after.money - before.money}`);
  assert.equal(after.row.completed, 1);
  assert.equal(after.row.career.bestStars, 5);
  assert.deepEqual(errors, []);
  console.log(`Revizor: ${people} lidí, mzda ${after.money - before.money} Kč, hodnocení ${after.row.career.bestStars}/5.`);
} finally { await browser.close(); }
