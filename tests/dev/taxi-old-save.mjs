// Staré uložení uprostřed jízdy taxi (#198): po načtení jízda skončí bez platby a srážky, průkaz a vysvětlení přijdou jednou.
// GAME_URL=… PW_GL=mesa xvfb-run -a node tests/dev/taxi-old-save.mjs
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { setBlind } from '../lib/blind-run.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const KEY = 'prague-life-save';
const browser = await launchBrowser({ longRun: true }), errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const open = async (save) => {
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    // uložení vznikne dřív než stránka: odchod z předchozí ho už nepřepíše
    if (save) await page.addInitScript(([key, raw]) => { if (!sessionStorage.old) { sessionStorage.old = '1'; localStorage.setItem(key, raw); } }, [KEY, save]);
    // hlášení zmizí po pár vteřinách, proto se zapisují už od načtení
    await page.addInitScript(() => {
      window.__notices = [];
      new MutationObserver(list => { for (const m of list) for (const n of m.addedNodes) if (n.textContent) window.__notices.push(n.textContent); })
        .observe(document, { childList: true, subtree: true });
    });
    await page.goto(new URL('?quality=' + (process.env.TEST_QUALITY ?? 'low'), process.env.GAME_URL ?? 'http://localhost:5173/').href);
    await start(page);
    return page;
  };
  const start = async (page) => {
    await startGame(page, { buttonTimeout: 240_000 });
    await page.waitForFunction(() => window.game.roads.graph && window.game.places.doors.length > 10, null, { timeout: 180_000 });
    await setBlind(page, true);
    await waitForSim(page, 2, Math.max(30_000, (2) * 6000));
  };
  const state = (page) => page.evaluate(() => {
    const g = window.game, count = s => window.__notices.filter(n => n.includes(s)).length;
    return { money: g.economy.money, mission: g.missions.current?.kind ?? null, permitted: g.taxi.duty.permitted, shift: g.taxi.duty.shift, bill: g.taxi.duty.bill,
      stats: { ...g.missions.taxiStats }, changed: count('Ve služebním taxi teď dostáváš'), interrupted: count('Uložená směna byla přerušena') };
  });

  // 1. skutečná jízda s cestujícím; z uložení se odebere jen to, co stará verze neznala
  const first = await open();
  await checkRenderer(first);
  const old = await first.evaluate(async (key) => {
    const g = window.game;
    g.economy.money = 4321;
    g.taxi.duty.permitUntil = g.time.abs + 1e6;
    const taxi = g.vehicles.vehicles.filter(v => v.kind === 'taxi' && !v.occupied && !v.queueOnly).sort((a, b) => a.pos.lengthSq() - b.pos.lengthSq())[0];
    g.vehicles.enter(taxi); await g.waitSim(0.5);
    g.taxi.rnd = () => 0.1;
    const offer = g.taxi.makeOffer(taxi, { x: taxi.pos.x, z: taxi.pos.z });
    if (!offer) throw Error('Zakázka se nenašla');
    g.taxi.accept(offer, taxi);
    for (let i = 0; i < 400 && !g.taxi.dest; i++) await g.waitSim(0.05);
    if (!g.taxi.dest) throw Error('Cestující nenastoupil');
    if (!g.save()) throw Error('Uložení selhalo');
    const save = JSON.parse(localStorage.getItem(key));
    delete save.jobs.taxiRide;
    delete save.jobs.taxi;
    return save;
  }, KEY);
  assert.equal(old.jobs.interrupted?.kind, 'taxi', 'uložení nese stopu rozdělané jízdy');
  assert.equal(old.jobs.stats.taxi.completed, 0);
  await first.close();

  // 2. načtení
  const page = await open(JSON.stringify(old)), loaded = await state(page);
  console.log('po načtení', JSON.stringify(loaded));
  assert.equal(loaded.money, old.money, 'bez platby a bez srážky');
  assert.equal(loaded.mission, null); assert.equal(loaded.shift, null); assert.equal(loaded.bill, null);
  assert.equal(loaded.permitted, true, 'kdo už jezdil, průkaz dostane');
  assert.ok(loaded.changed > 0 && loaded.interrupted > 0, 'obě hlášení se ukázala');

  // 3. další uložení a načtení: peníze i průkaz zůstanou, vysvětlení se neopakuje
  assert.ok(await page.evaluate(() => window.game.save()));
  await page.reload(); await start(page);
  const again = await state(page);
  console.log('podruhé', JSON.stringify(again));
  assert.equal(again.money, old.money); assert.equal(again.permitted, true);
  assert.equal(again.changed, 0); assert.equal(again.interrupted, 0);
  assert.deepEqual(errors, []);
  console.log('✓ staré uložení uprostřed jízdy taxi');
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
}
