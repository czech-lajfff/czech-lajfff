// Všechny čtyři brigády z telefonu přes nabídku E až po jedinou výplatu; chůzi mezi cíli zkracuje přesun.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 12, 12, 10]); // sobota 11 h v Praze, i po obnovení stránky
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
  await checkRenderer(page);
  const start = async () => {
    await startGame(page, { buttonTimeout: 180000 });
    await page.waitForFunction(() => window.game?.canTravel && window.game.started);
  };
  await start();
  for (const [job, seconds, payout] of [['leaflets', 8, 2], ['upkeep', 20, 4], ['windows', 180, 28], ['stall', 30, 5]]) {
    await page.evaluate(() => window.game.phone.toggle(true));
    await page.locator('[data-a="jobs"]').click();
    await page.locator(`[data-a="jobs-start"][data-v="${job}"]`).click();
    const before = await page.evaluate(() => window.game.economy.money);
    for (let i = 0; i < 4; i++) {
      await page.evaluate(({ job, i, seconds }) => {
        const g = window.game, s = g.jobs.shift, m = g.maps.waypoint;
        if (s?.job !== job || s.done !== i || !m?.label.includes(`${i + 1}/4`)) throw Error('Chybí cíl');
        g.player.spawn(m.x, m.z);
        g.offers = [];
        g.jobs.update(0);
        const use = g.offers.find(o => o.key === 'KeyE');
        if (job === 'stall') {
          const actions = ['Přijmout objednávku pečiva', 'Zabalit pečivo', 'Přijmout platbu', 'Předat nákup zákazníkovi'];
          if (use.label !== actions[i]) throw Error('Nesprávný krok obsluhy');
        }
        use.action();
        g.jobs.update(seconds); // dokončení skutečného úkonu bez čekání v testu
        use.action(); // stará nabídka nesmí podruhé vyplatit ani přeskočit další místo
      }, { job, i, seconds });
      if (i === 1) {
        const snapshot = await page.evaluate(async () => {
          const { addDelivery } = await import('/src/save/courierStats.ts');
          const g = window.game, lodging = { id: 17, day: g.lodging.day, nights: 2, paid: true, inside: false };
          g.lodging.load(lodging);
          addDelivery(g.roads.courier.stats, 4, 321);
          if (!g.save()) throw Error('Uložení selhalo');
          return { lodging: g.lodging.serialize(), courier: g.roads.courier.stats, shift: g.jobs.shift };
        });
        assert.equal(snapshot.lodging?.id, 17);
        assert.equal(snapshot.lodging.v, 2);
        assert.equal(snapshot.shift.done, 2);
        await page.reload();
        await start();
        assert.deepEqual(await page.evaluate(() => {
          const g = window.game;
          return { lodging: g.lodging.serialize(), courier: g.roads.courier.stats, shift: { ...g.jobs.shift, elapsed: 0 } };
        }), { ...snapshot, shift: { ...snapshot.shift, elapsed: 0 } }); // čas u zastávky běží dál i po načtení
      }
    }
    const result = await page.evaluate(before => {
      const g = window.game;
      return [g.economy.money - before, g.jobs.shift, g.maps.waypoint];
    }, before);
    // platí se i skutečný čas testu u zastávek, nejvýš asi minuta
    assert.ok(result[0] >= payout && result[0] <= payout + 3, `výplata ${job}: ${result[0]} Kč, čekáno ${payout}`);
    assert.deepEqual(result.slice(1), [null, null]);
  }
  assert.deepEqual(errors, []);
  console.log('Všechny čtyři brigády, ubytování a statistiky přežily načtení; jediná výplata za směnu.');
} finally { await browser.close(); }
