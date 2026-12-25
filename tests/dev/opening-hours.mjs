// Skutečné dveře z dlaždic: noc, den, zavírání s otevřenou nabídkou a uložení venkovní pozice.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, describe, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser();
try {
  console.log(describe(browser));
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text());
    if (m.type() === 'warning') console.warn(m.text());
  });
  const date = [2026, 6, 15]; // pondělí bez svátku
  await fixClock(page, date);
  const url = gameUrl();
  url.searchParams.set('lang', 'cs');
  await page.goto(url.href);
  await checkRenderer(page);
  const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 30_000 * T });
  async function start(resume = false) {
    const btn = await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
    if (resume) assert.equal(await btn.getAttribute('data-i18n'), 'ui.continue');
    await startGame(page);
    await until(() => window.game?.started && window.game.world.pendingApply === 0 && window.game.places.doors.length > 10);
    await clearWeather(page);
    await page.evaluate(() => { window.game.time.paused = true; });
  }
  await start();

  const door = await page.evaluate(async date => {
    const g = window.game, p = g.player.pos;
    // obchod bez údaje z OSM: rozpis je odhad 7–22
    const { loadGroceries } = await import('/src/data/groceries.ts');
    const listed = new Set((await loadGroceries()).shops.map(s => s[0]));
    const { readShopOpenings } = await import('/src/data/shopOpenings.ts');
    for (const id of readShopOpenings(await (await fetch('/data/shop-openings.json')).json()).keys()) listed.add(id);
    const doors = g.places.doors;
    const nearby = doors.filter(d => d.type === 'shop' && !listed.has(d.poi))
      .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    let approach;
    for (const d of nearby) {
      const spot = g.collision.freeSpot(d.x, d.z, .4, 2);
      if (spot && doors.every(o => o === d || Math.hypot(spot.x - o.x, spot.z - o.z) > 2.2)) {
        approach = spot;
        break;
      }
    }
    if (!approach) throw new Error('V okolí chybí bezpečné místo před samostatnými dveřmi obchodu.');
    const { x, z } = approach;
    g.player.spawn(x, z, 0);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
    g.time.setDate(...date);
    g.time.seconds = 3 * 3600;
    return { x, z };
  }, date);

  const prompt = text => until(text => document.querySelector('#hud-prompt').textContent.includes(text), text);
  const note = text => until(text => document.querySelector('#hud-notify').textContent.includes(text), text);
  const time = seconds => page.evaluate(s => { window.game.time.seconds = s; }, seconds);
  await prompt('zavřeno, obvykle otevírá v 7:00');
  assert(await page.evaluate(() => !document.querySelector('#hud-prompt kbd') && !window.game.offerKeys.e), 'zavřené dveře jsou jen text bez klávesy');
  await page.keyboard.press('KeyE');
  assert(await page.evaluate(() => window.game.canTravel && !window.game.interiors.scene));
  console.log('✓ V 03:00 obchod hlásí otevírací dobu a nepustí dovnitř.');

  await page.evaluate(() => {
    const g = window.game;
    g.setSettings({ ...g.settings, language: 'en' });
  });
  await prompt('closed, usually opens at 7:00');
  await page.evaluate(() => {
    const g = window.game;
    g.setSettings({ ...g.settings, language: 'cs' });
  });
  await time(12 * 3600);
  await prompt('obvykle otevřeno do 22:00');
  await page.keyboard.press('KeyE');
  await until(() => window.game.interiors.current?.type === 'shop' && !window.game.fading);
  console.log('✓ O poledni jde vstoupit. Výzva se překládá za běhu.');

  await time(22 * 3600 - 9 * 60);
  await note('Do zavření zbývá 9\u00a0min.');
  await time(22 * 3600 + 60);
  await note('Prodejna zavřela. Dokonči nákup');
  assert(await page.evaluate(() => window.game.interiors.current?.type === 'shop' && !window.game.fading));
  async function openTill() {
    await page.evaluate(() => {
      const g = window.game;
      g.interiors.spots.find(s => typeof s.label === 'function' && s.label().includes('Pokladna')).action();
      if (!g.hud.dialogOpen) throw new Error('Chybí otevřená nabídka pokladny.');
    });
    // Po „Pokračovat“ je myš znovu zamčená. Nezavírat nabídku dřív,
    // než hra zpracuje pointerlockchange vyvolané jejím otevřením.
    await until(() => !document.pointerLockElement && !window.game.input.locked);
  }

  await openTill();
  const money = await page.evaluate(() => {
    const g = window.game;
    // Kliknutí po změně času ještě před dalším rAF nesmí strhnout peníze ani vyplatit odměnu.
    g.economy.money = 731;
    window.beforeClosing = localStorage.getItem('prague-life-save');
    const before = g.economy.log.length;
    g.time.seconds = 22 * 3600 + 5 * 60;
    document.querySelector('#dialog button').click();
    if (g.economy.log.length !== before || g.trip.state.done.includes('treat')) throw Error('Pozdní nákup prošel');
    return g.economy.money;
  });
  assert.equal(money, 731);
  // Po skončení zatmění už musí být uloženo. Nečekat na periodický zápis
  // ani na beforeunload při reloadu; stejná poloha sama druhý zápis nedokazuje.
  async function savedOutside(expected, reload = false) {
    await until(() => window.game.canTravel);
    const state = await page.evaluate(async ({ door, reload }) => {
      const { checkSlot } = await import('/src/save/saveGuard.ts');
      const { SAVE_VERSION } = await import('/src/save/Save.ts');
      const g = window.game, p = g.player.pos;
      const { problem } = checkSlot();
      const raw = localStorage.getItem('prague-life-save');
      if (problem || g.saveFailNoted) throw Error('Uložení selhalo: ' + (problem ?? 'chyba zápisu'));
      if (!raw) throw Error('Chybí uložená hra');
      if (!reload && raw === window.beforeClosing) throw Error('Při zavření zůstal starý záznam');
      if (!reload && g.simTime >= 60) throw Error('Zápis už nelze odlišit od pravidelného ukládání');
      const s = JSON.parse(raw);
      if (s.v !== SAVE_VERSION || !Number.isFinite(s.height) || !Array.isArray(s.pos) ||
          s.pos.length !== 2 || !s.pos.every(Number.isFinite)) throw Error('Neplatný formát uložené polohy');
      return {
        v: s.v, simTime: g.simTime, canTravel: g.canTravel, dialog: g.hud.dialogOpen,
        outdoorCollision: g.player.collision === g.collision,
        playerDistance: Math.hypot(p.x - door.x, p.z - door.z),
        saveDistance: Math.hypot(s.pos[0] - door.x, s.pos[1] - door.z), heightDiff: Math.abs(s.height - p.y),
        inside: g.collision.inside(...s.pos, s.height + .5), playerInside: g.collision.inside(p.x, p.z, p.y + .5),
        saved: { seconds: s.time.seconds, heading: s.heading, money: s.money, done: s.trip.done },
        live: { heading: g.player.heading, money: g.economy.money, done: g.trip.state.done },
      };
    }, { door, reload });
    console.log(reload ? 'Po obnovení:' : 'Po zavření:', state);
    assert(state.canTravel && !state.dialog && state.outdoorCollision, 'Návrat k chůzi venku bez dialogu');
    assert(state.playerDistance < .3 && !state.playerInside, 'Hráč před prodejnou');
    assert(state.saveDistance < .3 && state.heightDiff < .3 && !state.inside, 'Bezpečná uložená poloha před prodejnou');
    assert.deepEqual(state.saved, expected);
    const { heading, money, done } = expected;
    assert.deepEqual(state.live, { heading, money, done });
  }
  async function reloadOutside(expected) {
    await page.reload();
    await start(true);
    await savedOutside(expected, true);
  }
  const closed = { seconds: 22 * 3600 + 5 * 60, heading: Math.PI, money, done: [] };
  await savedOutside(closed);
  await note('Už je zavřeno, jsi zase venku.');
  await prompt('zavřeno, obvykle otevírá zítra v 7:00');
  await reloadOutside(closed);
  console.log('✓ Upozornění 10 min předem, 5 min na dokončení nákupu; potom neprojde platba ani odměna; hra uloží původní bezpečnou pozici venku.');

  await time(12 * 3600);
  await prompt('obvykle otevřeno do 22:00');
  await page.keyboard.press('KeyE');
  await until(() => window.game.interiors.current?.type === 'shop' && !window.game.fading);
  await openTill();
  await page.keyboard.press('Digit1');
  await until(() => window.game.trip.state.done.includes('treat'));
  assert.deepEqual(await page.evaluate(() => window.game.economy.log.map(e => e.amount)), [50, -45]);
  await openTill();
  const next = [2026, 6, 16];
  await page.evaluate(next => {
    const g = window.game;
    // Simulace sedící postavy ve scénce a uspání karty až do následující směny.
    window.beforeClosing = localStorage.getItem('prague-life-save');
    g.player.mode = 'cutscene';
    g.time.setDate(...next);
    window.reviewWait = g.simTime + .15;
  }, next);
  await until(() => window.game.simTime >= window.reviewWait);
  assert(await page.evaluate(() => window.game.hud.dialogOpen && !window.game.fading && window.game.interiors.current?.type === 'shop'));
  await page.evaluate(() => {
    if (!window.beforeClosing || localStorage.getItem('prague-life-save') !== window.beforeClosing)
      throw Error('Během scénky se změnila uložená hra');
    window.game.player.mode = 'foot';
  });
  const nextShift = { seconds: 12 * 3600, heading: closed.heading + Math.PI, money: money - 45 + 50, done: ['treat'] };
  await savedOutside(nextShift);
  await note('Už je zavřeno, jsi zase venku.');
  await reloadOutside(nextShift);
  console.log('✓ Scénku zavírání nepřeruší; po návratu k chůzi zavře i dialog přeskočené směny.');

  await page.evaluate(({ pos, next }) => {
    const g = window.game;
    g.time.setDate(...next);
    window.reviewClearMission = g.interiors.setMissionDoor('fire', pos, () => { throw Error('Výjezd skončil bez splnění'); });
    g.time.seconds = 3 * 3600;
  }, { pos: door, next });
  await until(() => window.game.offers.some(o => o.dist < 0 && o.key === 'KeyE'));
  await page.keyboard.press('KeyE');
  await until(() => window.game.interiors.current?.type === 'fire' && !window.game.fading);
  assert(!await page.evaluate(() => window.game.canTravel));
  await page.evaluate(async () => {
    window.reviewClearMission();
    await window.game.interiors.exit();
    const g = window.game, d = g.places.doors.find(d => d.lodging?.kind === 'hotel');
    if (!d) throw new Error('V načtených dlaždicích chybí hotel.');
    g.time.seconds = 22 * 3600 - 60;
    const { y, m, d: day } = g.time.today;
    const savedStay = { id: d.lodging.id, day: Date.UTC(y, m - 1, day) / 86400000, nights: 1, paid: true, inside: true };
    // Game.start předává tentýž uložený pobyt oběma metodám.
    g.lodging.load(savedStay);
    g.lodging.restoreRoom(savedStay);
  });
  await until(() => window.game.interiors.current?.type?.startsWith('lodging:hotel:') && !window.game.fading);
  await page.evaluate(() => {
    const g = window.game;
    g.time.seconds = 23.5 * 3600;
    window.reviewWait = g.simTime + .15;
  });
  await until(() => window.game.simTime >= window.reviewWait);
  assert(await page.evaluate(() => window.game.lodging.hasKey && window.game.interiors.current?.type?.startsWith('lodging:hotel:') && !window.game.fading));
  console.log('✓ Vlastní dveře výjezdu mají přednost i v noci; placený nocleh se nezavírá.');
  assert.deepEqual(errors, [], 'Chyby v konzoli');
  console.log('✓ Obě obnovení přes Pokračovat, bez chyb v konzoli.');
} finally {
  await browser.close();
}
