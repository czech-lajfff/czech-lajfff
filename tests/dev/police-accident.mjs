// Policie: lehká nehoda od výzvy přes kužely, výpovědi a fotografie po odjezd vozů a sběr kuželů, pevná semínka.
// GAME_URL=http://localhost:5174/ node tests/dev/police-accident.mjs [složka snímků]; přejezdy zkracujeme přemístěním.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const dir = process.argv[2] ?? 'test-results/nehoda-policie';
mkdirSync(dir, { recursive: true });
const b = await launchBrowser({ longRun: true });
try {
  const page = await b.newPage({ viewport: { width: 960, height: 540 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174');
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await clearWeather(page);
  await page.waitForFunction(() => window.game.roads.graph && window.game.canTravel, null, { timeout: 180000 });
  await page.evaluate(async () => {
    const g = window.game, { toWorld } = await import('/src/missions/accidentLogic.ts'), { t } = await import('/src/i18n/index.ts');
    if (g.paused) g.setPaused(false);
    g.time.paused = true; g.time.seconds = 13 * 3600;
    g.police.beginDuty();
    if (!g.police.isActive) throw Error('Služba nezačala');
    const acc = window.acc = g.police.accident;
    window.until = async (test, what, s = 60) => {
      for (let i = 0; i < s * 5 && !test(); i++) await g.waitSim(0.2);
      if (!test()) throw Error(what + ' ' + JSON.stringify({ step: acc.state?.step, cones: acc.state?.cones }));
    };
    window.at = p => toWorld(p, acc.state.site);
    /** Dojde k místu a použije nabídku daného názvu. */
    window.use = async (p, key) => {
      const w = window.at(p);
      g.player.spawn(w.x, w.z, acc.state.site.heading); await g.waitSim(0.2);
      const o = g.offers.find(o => o.label === t(key)) ?? (g.police.update(0), g.offers.find(o => o.label === t(key)));
      if (!o) throw Error('Chybí nabídka ' + key + ': ' + g.offers.map(o => o.label).join(', '));
      o.action(); await g.waitSim(0.1);
    };
    window.press = label => {
      const el = [...document.querySelectorAll('#dialog button')].find(b => b.textContent.includes(t(label)));
      if (!el) throw Error('Chybí tlačítko ' + label);
      el.click();
    };
    window.look = (x, z, tz, up = 3) => {
      const e = window.at({ x, z }), c = window.at({ x: -1.6, z: tz }), y = g.collision.groundAt(c.x, c.z, Infinity).y;
      g.rig.update = () => { g.camera.position.set(e.x, y + up, e.z); g.camera.lookAt(c.x, y + 0.7, c.z); };
    };
  });
  const shot = async (name, ...view) => {
    await page.evaluate(v => { window.look(...v); }, view);
    await waitForSim(page, 0.4, 30_000);
    await page.screenshot({ path: `${dir}/${name}.jpg` });
    await page.evaluate(() => { delete window.game.rig.update; });
  };
  const seen = [];
  // Tři po sobě jdoucí semínka = tři různé případy; druhý s chybným rozhodnutím.
  for (const [round, seed] of [[0, 3], [1, 4], [2, 5]]) {
    const start = await page.evaluate(async ({ seed, seen }) => {
      const g = window.game, acc = window.acc;
      const home = g.police.patrolVehicle;
      // Semínko bez vhodného místa přeskočí na další; už odehraný případ se proto losuje znovu.
      for (let next = seed; ;) {
        acc.seedNext(next); g.police.beginAccident();
        if (!acc.busy) throw Error('Nehoda nevznikla');
        if (!seen.includes(acc.state.kind.id)) break;
        next = acc.state.seed + 1;
        acc.clear();
        if (next > seed + 30) throw Error('Nenašel se další případ');
      }
      const { site, layout } = acc.state, p = window.at({ x: layout.cars[1].x, z: -26 });
      if (home) { home.pos.set(p.x, g.collision.groundAt(p.x, p.z, Infinity).y, p.z); home.heading = site.heading; home.beacons = true; }
      g.player.spawn(p.x + 2, p.z, site.heading);
      await window.until(() => acc.state.step === 'cones', 'Místo se nepostavilo', 90);
      return { id: acc.state.kind.id, fault: acc.state.kind.fault, measure: acc.state.kind.measure, covered: acc.state.covered, patrol: !!home, street: site.street,
        incidents: g.roads.traffic.incidentList.filter(i => i.owner === 'police-accident').length, money: g.economy.money };
    }, { seed, seen });
    console.log('Nehoda', start.id, start.street);
    assert.equal(start.incidents, 1, 'Provoz o nehodě neví');
    if (start.patrol) assert.ok(start.covered, 'Vůz s majáky nekryje místo');
    await page.evaluate(async () => { const a = window.acc.state; for (const c of a.layout.cones) await window.use(c, 'police.accident.cone'); });
    if (!round) { await shot('kuzely', 4.5, -24, -8); await shot('ridici', 2.5, 9, 0); }
    await page.evaluate(async ([wrong]) => {
      const a = window.acc.state;
      for (const d of a.layout.drivers) { await window.use({ x: d.x + 0.6, z: d.z }, 'police.speak'); window.press('police.accident.noted'); await window.game.waitSim(0.1); }
      const who = wrong ? (a.kind.fault === 'front' ? 'rear' : 'front') : a.kind.fault;
      window.press(`police.accident.driver.${who}`); await window.game.waitSim(0.1);
      window.press(a.kind.measure === 'fine' ? 'police.fine' : 'police.report'); await window.game.waitSim(0.1);
      for (const p of a.layout.photos) await window.use(p, 'police.accident.photo');
      await window.until(() => a.step === 'collect', 'Vozy neodjely', 80);
    }, [round === 1]);
    // Vůz bez místa v provozu zůstane stát a auta ho objíždějí, dokud hráč neodejde z dohledu.
    const left = await page.evaluate(() => window.acc.left.length);
    console.log('Vozů bez místa v provozu:', left);
    if (!round) await shot('sber', 4.5, -24, -8);
    const end = await page.evaluate(async () => {
      const g = window.game, acc = window.acc, a = acc.state;
      for (let i = a.layout.cones.length - 1; i >= 0; i--) await window.use(a.layout.cones[i], 'police.accident.collect');
      await g.waitSim(0.3);
      return { busy: acc.busy, cones: !!g.scene.getObjectByName('accident-cones'), incidents: g.roads.traffic.incidentList.length,
        stars: g.missions.ratings.police.career.recent.at(-1), completed: g.missions.ratings.police.completed };
    });
    assert.deepEqual(end, { busy: false, cones: false, incidents: left ? 1 : 0, stars: 5 - (round === 1 ? 1 : 0) - (start.covered ? 0 : 1), completed: round + 1 });
    seen.push(start.id);
  }
  assert.equal(new Set(seen).size, 3, 'Případy se neopakují: ' + seen);
  // Zrušení uprostřed práce uklidí kužely, vozy i objížďka zmizí až z dohledu.
  assert.deepEqual(await page.evaluate(async () => {
    const g = window.game, acc = window.acc;
    g.police.beginAccident();
    const p = window.at({ x: 0, z: -22 }); g.player.spawn(p.x, p.z, 0);
    await window.until(() => acc.state.step === 'cones', 'Místo se nepostavilo', 90);
    await window.use(acc.state.layout.cones[0], 'police.accident.cone');
    g.police.clear(); await g.waitSim(0.2);
    const seen = [acc.busy, !!g.scene.getObjectByName('accident-cones'), g.roads.traffic.incidentList.length, g.player.workPose];
    g.player.spawn(p.x + 400, p.z, 0); g.police.update(0);
    return [...seen, g.roads.traffic.incidentList.length, acc.left.length];
  }), [false, false, 1, null, 0, 0]);
  assert.deepEqual(errors, []);
  console.log('Zajištění nehody: tři případy, hodnocení a zrušení bez chyb.');
} finally { await b.close(); }
