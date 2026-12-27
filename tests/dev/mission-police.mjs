// Živý silniční graf; čas příjezdu urychlíme stejnými kroky dopravní AI jako v simulaci.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ locale: 'cs-CZ' });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  // Noční provoz nemusí vůbec dosáhnout pěti vozů.
  await fixClock(page);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
  await startGame(page, { buttonTimeout: 300_000 });
  await page.evaluate(() => { window.game.police.service = null; }); // hlídka z telefonu patří režimům bez placené služby; službu ověřuje service-duty.mjs
  await page.waitForFunction(() => window.game?.roads?.traffic.cars.length >= 5, null, { timeout: 120_000 });
  await checkRenderer(page);
  await page.keyboard.press('p');
  await page.click('[data-a="police"]');
  await page.getByRole('button', { name: /Zavřít/ }).click();
  assert.equal(await page.evaluate(() => window.game.police.duty), false, 'Odmítnutá služba se nesmí přijmout.');
  await page.keyboard.press('p');
  await page.click('[data-a="police"]');
  await page.getByRole('button', { name: /Přijmout službu/ }).click();

  const ok = await page.evaluate(async () => {
    const g = window.game, tr = g.roads.traffic;
    const { PARK } = await import('/src/roads/trafficLogic.ts');
    const { t } = await import('/src/i18n/index.ts');
    const { CHECK_CASES } = await import('/src/missions/roadsideCheck.ts');
    function interact(key) {
      g.offers.length = 0;
      g.police.update();
      g.offers.find(o => o.label === t(key))?.action();
    }
    for (const c of [...tr.cars]) {
      if (c.izs || !tr.cars.includes(c)) continue;
      g.player.pos.set(c.x + 3 * Math.cos(c.h), c.y, c.z - 3 * Math.sin(c.h));
      interact('police.signal');
      const car = g.police.target;
      if (!car) continue;
      for (let i = 0; i < 1800 && car.park === PARK.approach; i++) tr.update(1 / 60);
      if (car.park === PARK.stopped && tr.cars.includes(car)) {
        g.player.spawn(car.x + 2.8 * Math.cos(car.h), car.z - 2.8 * Math.sin(car.h), 0);
        g.player.pos.y = car.y;
        // Pevný případ: řidič držel za jízdy telefon, správná je pokuta na místě.
        g.police.check = { kind: CHECK_CASES.find(c => c.id === 'phone'), fine: 3000 };
        interact('police.speak');
        window.checkedCar = car;
        return g.hud.dialogOpen;
      }
      g.police.update();
      if (g.police.target) g.police.clear();
    }
    return false;
  });
  assert.ok(ok, 'Žádný řidič nedokončil příjezd ke krajnici.');
  await page.getByRole('button', { name: /Zavřít/ }).click();
  assert.ok(await page.evaluate(async () => {
    const { PARK } = await import('/src/roads/trafficLogic.ts');
    return window.game.police.target === window.checkedCar && window.checkedCar.park === PARK.stopped;
  }), 'Zavření rozhovoru nesmí odstranit cílové vozidlo ani ho ponechat v jízdním pruhu.');
  assert.ok(await page.evaluate(async () => {
    const g = window.game;
    g.offers.length = 0;
    g.police.update();
    const { t } = await import('/src/i18n/index.ts');
    const offer = g.offers.find(o => o.label === t('police.speak'));
    if (!offer) return false;
    offer.action();
    return g.hud.dialogOpen;
  }), 'Po zrušení rozhovoru se bezpečně stojící vůz nedal znovu oslovit.');
  const paid = await page.evaluate(() => window.game.economy.money);
  for (const label of [/Ověřit doklady/, /Provést dechovou/, /Ukončit kontrolu bez sankce/])
    await page.getByRole('button', { name: label }).click();
  assert.ok(await page.evaluate(() => window.game.hud.dialogOpen && !!window.game.police.target), 'Propuštění bez postihu mělo hlídku vrátit k rozhodnutí.');
  if (process.env.POLICE_CHECK_SHOT) await page.screenshot({ path: process.env.POLICE_CHECK_SHOT });
  await page.getByRole('button', { name: /Uložit pokutu/ }).click();
  const wage = await page.evaluate(paid => ({ earned: window.game.economy.money - paid, pay: window.game.missions.ratings.police?.pay, stars: window.game.missions.ratings.police?.stars }), paid);
  assert.equal(wage.stars, 4, 'Jeden chybný postup musí ubrat jednu hvězdu.');
  if (process.env.POLICE_RESULT_SHOT) {
    await page.getByText(/Hodnocení 4\/5 · chybný postup/).first().waitFor({ timeout: 20000 });
    await page.screenshot({ path: process.env.POLICE_RESULT_SHOT });
  }
  assert.ok(wage.earned === wage.pay && wage.earned < 200, 'Do výplaty patří mzda za čas, ne pokuta: ' + JSON.stringify(wage));
  assert.equal(await page.evaluate(() => window.game.missions.ratings.police?.completed), 1,
    'Dokončená silniční kontrola se musí zapsat do policejní kariéry.');
  assert.ok(await page.evaluate(() => {
    const tr = window.game.roads.traffic, c = window.checkedCar;
    for (let i = 0; i < 900 && c.v < 1; i++) tr.update(1 / 60);
    return !window.game.police.target && c.v >= 1;
  }), 'Po kontrole se vůz nerozjel.');

  const setupPursuit = await page.evaluate(async () => {
    const g = window.game, tr = g.roads.traffic;
    const { PARK } = await import('/src/roads/trafficLogic.ts');
    const patrol = g.police.patrolVehicle;
    const target = tr.cars.find(c => !c.izs && c.park === PARK.none && !c.pursuit);
    if (!patrol || !target) return false;
    patrol.pos.set(target.x - Math.sin(target.h) * 32, target.y, target.z - Math.cos(target.h) * 32);
    patrol.heading = target.h;
    patrol.speed = 0;
    patrol.model.root.position.copy(patrol.pos);
    patrol.model.root.rotation.y = patrol.heading;
    g.player.spawn(patrol.pos.x, patrol.pos.z, patrol.heading, patrol.pos.y);
    g.player.pos.y = patrol.pos.y;
    g.vehicles.enter(patrol);
    g.police.update(0); // clear the patrol-car waypoint after taking the wheel
    window.pursuitPatrol = patrol;
    window.pursuitSeed = target;
    return true;
  });
  assert.ok(setupPursuit, 'Služební vůz nebo provozní vozidlo k výjezdu chybí.');
  await page.keyboard.press('p');
  await page.click('[data-a="police"]');
  await page.getByRole('button', { name: /Vyjet k řidiči, který neuposlechl výzvu/ }).click();
  const call = await page.evaluate(() => {
    const p = window.game.police.pursuit;
    return p && p.target.pursuit && window.game.maps.missionPoint?.label;
  });
  assert.ok(call, 'Výjezd neaktivoval cíl dopravní AI ani značku na mapě.');
  if (process.env.POLICE_PURSUIT_SHOT) {
    await page.evaluate(() => {
      const box = document.getElementById('hud-notify');
      while (box && box.children.length > 2) box.firstElementChild?.remove();
    });
    await page.screenshot({ path: process.env.POLICE_PURSUIT_SHOT });
  }

  await page.keyboard.press('p');
  await page.click('[data-a="police"]');
  await page.getByRole('button', { name: /Vyžádat součinnost další hlídky/ }).click();
  const backedUp = await page.evaluate(async () => {
    const g = window.game, p = g.police.pursuit, tr = g.roads.traffic;
    const { PARK } = await import('/src/roads/trafficLogic.ts');
    if (!p?.backupRequested) return 'součinnost se nevyžádala';
    const patrol = window.pursuitPatrol, target = p.target;
    // Test only: bring the already requested backup forward in simulation time so the browser check stays short.
    target.pursuitBackupAt = tr.t + 0.02;
    for (let i = 0; i < 5400 && g.police.pursuit; i++) {
      tr.update(1 / 60);
      // Těsně za cílem: s delším odstupem by hlídka po odbočení stála za rohem domu a cíl by „ztratila“.
      const gap = 12;
      patrol.pos.set(target.x - Math.sin(target.h) * gap, target.y, target.z - Math.cos(target.h) * gap);
      patrol.heading = target.h;
      patrol.speed = 0;
      g.player.pos.copy(patrol.pos);
      g.police.update(1 / 60);
    }
    window.pursuitStopped = target;
    return !g.police.pursuit && g.police.target === target && target.park === PARK.stopped && !target.pursuit && !!g.maps.missionPoint ? ''
      : JSON.stringify({ end: p.state.end, elapsed: p.state.elapsed, outOfSight: p.state.outOfSight, running: !!g.police.pursuit, park: target.park, live: tr.cars.includes(target) });
  });
  assert.equal(backedUp, '', 'Součinnost další hlídky bezpečně neukončila výjezd u krajnice.');
  assert.ok(await page.evaluate(async () => {
    const g = window.game, target = window.pursuitStopped, patrol = window.pursuitPatrol;
    patrol.speed = 0;
    patrol.occupied = false;
    g.vehicles.current = null;
    g.player.mode = 'foot';
    g.player.spawn(target.x + 2.8 * Math.cos(target.h), target.z - 2.8 * Math.sin(target.h), target.h);
    g.player.pos.y = target.y;
    g.offers.length = 0;
    g.police.update();
    const { t } = await import('/src/i18n/index.ts');
    const offer = g.offers.find(o => o.label === t('police.speak'));
    if (!offer) return false;
    offer.action();
    return g.hud.dialogOpen && g.police.target === target;
  }), 'Po zastavení se nezpřístupnila stávající kontrola totožnosti.');
  await page.getByRole('button', { name: /Ověřit doklady/ }).click();
  await page.getByRole('button', { name: /Provést dechovou/ }).click();
  await page.getByRole('button', { name: /Předat ke správnímu řízení/ }).click();
  assert.ok(await page.evaluate(() => !window.game.police.target), 'Po ověření totožnosti zůstal případ otevřený.');
  await page.keyboard.press('p');
  await page.click('[data-a="police"]');
  await page.getByRole('button', { name: /Pátrání podle popisu · zamčeno/ }).click();
  assert.ok(await page.evaluate(() => !window.game.police.search && window.game.missions.ratings.police.completed === 2),
    'Pátrání musí zůstat zamčené do II. stupně.');
  await page.evaluate(() => {
    const g = window.game;
    for (let i = 0; i < 3; i++) g.missions.record('police', { stars: 4, pay: 0, tip: 0 });
    g.police.menu();
  });
  await page.getByRole('button', { name: /Prověřit osobu podle popisu/ }).waitFor();
  assert.equal(await page.evaluate(() => window.game.missions.ratings.police?.completed), 5,
    'Pět dokončených úkonů má odemknout II. stupeň a pátrání.');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.game.input.uiOpen && !window.game.hud.dialogOpen);

  async function searchAt(hour, screenshot) {
    await page.evaluate(h => {
      const g = window.game;
      g.time.seconds = h * 3600;
      g.city.weather.force('clear', 48, true);
    }, hour);
    await page.keyboard.press('p');
    await page.click('[data-a="police"]');
    await page.getByRole('button', { name: /Prověřit osobu podle popisu/ }).click();

    if (hour === 22) {
      // Přeskoč alespoň jedno přepočítání cílové hustoty davu: hledaná osoba se nesmí ztratit nočním řídnutím.
      await page.waitForTimeout(1900);
      assert.ok(await page.evaluate(() => {
        const search = window.game.police.search;
        return !!search && search.target.missionHold && window.game.peds.list.includes(search.target) &&
          Math.hypot(search.target.x - search.lastSeen.x, search.target.z - search.lastSeen.z) < 0.05;
      }), 'Noční řídnutí davu odstranilo hledanou osobu nebo ji odvedlo z posledního známého místa.');
    }

    const clue = await page.evaluate(async () => {
      const g = window.game, search = g.police.search;
      if (!search) return null;
      const { matchesDescription } = await import('/src/missions/policeSearchLogic.ts');
      const cs = g.maps.missionPoint.label;
      const language = g.settings.language;
      g.setSettings({ ...g.settings, language: 'en' });
      const en = g.maps.missionPoint.label;
      g.setSettings({ ...g.settings, language });
      return {
        inCrowd: g.peds.list.includes(search.target),
        heldSafely: typeof search.target.favourStep === 'function',
        profileMatches: matchesDescription(search.description, search.target.look),
        cs, en,
        lastSeen: [search.lastSeen.x, search.lastSeen.z],
        target: [search.target.x, search.target.z],
      };
    });
    assert.ok(clue?.inCrowd && clue.heldSafely && clue.profileMatches, 'Pátrání neudrželo popsanou osobu v davu.');
    assert.match(clue.cs, /Naposledy spatřena/);
    assert.match(clue.en, /Last seen/);
    assert.ok(Math.hypot(clue.lastSeen[0] - clue.target[0], clue.lastSeen[1] - clue.target[1]) < 0.01,
      'Poslední známé místo neodpovídá poloze při přijetí oznámení.');
    if (screenshot) await page.screenshot({ path: screenshot });

    assert.ok(await page.evaluate(async () => {
      const g = window.game, target = g.police.search?.target;
      if (!target) return false;
      const dx = g.player.pos.x - target.x, dz = g.player.pos.z - target.z;
      const length = Math.hypot(dx, dz) || 1;
      // Hraniční dosah ověřuje, že zrušený dialog nezanechá hráče bez znovu dostupné nabídky.
      g.player.spawn(target.x + dx / length * 4.5, target.z + dz / length * 4.5, target.h);
      g.player.pos.y = target.y;
      g.offers.length = 0;
      g.police.update();
      const { t } = await import('/src/i18n/index.ts');
      const offer = g.offers.find(o => o.label === t('police.search.contact'));
      if (!offer) return false;
      offer.action();
      return g.hud.dialogOpen;
    }), 'V blízkosti hledané osoby se neotevřel rozhovor.');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.game.hud.dialogOpen, null, { timeout: 5000 });
    assert.ok(await page.evaluate(() => !window.game.input.uiOpen), 'Po zavření rozhovoru zůstalo UI blokující herní interakce.');
    assert.ok(await page.evaluate(() => !!window.game.police.search && !!window.game.maps.missionPoint),
      'Zavření rozhovoru nesmí zrušit ani ztratit probíhající pátrání.');
    await page.waitForFunction(() => !window.game.input.uiOpen && !window.game.hud.dialogOpen);
    if (!screenshot && process.env.POLICE_TARGET_SHOT)
      await page.screenshot({ path: process.env.POLICE_TARGET_SHOT });
    const reacquire = await page.evaluate(async () => {
      const g = window.game;
      g.offers.length = 0;
      g.police.update();
      const { t } = await import('/src/i18n/index.ts');
      const offer = g.offers.find(o => o.label === t('police.search.contact'));
      if (!offer) return false;
      offer.action();
      return g.hud.dialogOpen;
    });
    assert.ok(reacquire, 'Po zrušení rozhovoru se osoba nedala znovu oslovit.');
    await page.getByRole('button', { name: /Potvrdit shodu a uzavřít oznámení/ }).click();
    assert.ok(await page.evaluate(() => !window.game.police.search && !window.game.maps.missionPoint),
      'Po potvrzení zůstala hledaná osoba nebo její značka zablokovaná.');
  }

  await searchAt(13, process.env.POLICE_SHOT);
  await page.waitForTimeout(1800);
  await searchAt(22, null);
  assert.deepEqual(errors, []);
  console.log('Silniční kontrola, hledání osoby podle vzhledu ve dne i v noci a bezpečné uvolnění: v pořádku.');
} finally { await browser.close(); }
