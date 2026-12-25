// Vyhlídkový balón: ranní dostupnost, bezpečný model, mapa, dotykové přistání a uložení za letu.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results';
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.setDefaultTimeout(30000 * T);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const ev = (fn, arg) => page.evaluate(fn, arg);
const waitSim = seconds => ev(s => window.game.waitSim(s), seconds);
const until = (fn, arg, timeout = 30000) => page.waitForFunction(fn, arg, { timeout: timeout * T, polling: 100 });
const shot = async (name, showTouch = false) => {
  if (!showTouch) await ev(() => {
    const touch = document.getElementById('touch');
    if (touch) touch.style.visibility = 'hidden';
    const stream = document.getElementById('stream-status');
    if (stream) stream.style.visibility = 'hidden';
    document.querySelector('#hud-notify')?.replaceChildren();
  });
  await page.screenshot({ path: `${out}/${name}` });
  if (!showTouch) await ev(() => {
    const touch = document.getElementById('touch'); if (touch) touch.style.visibility = '';
    const stream = document.getElementById('stream-status'); if (stream) stream.style.visibility = '';
  });
};

try {
  const url = gameUrl();
  url.searchParams.set('lang', 'cs');
  url.searchParams.set('touch', '1');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await page.evaluate(() => localStorage.removeItem('prague-life-save'));
  await startGame(page);
  await ev(() => window.game.setSettings({ ...window.game.settings, shadows: true, shadowMapSize: 1024 }));

  const setup = await ev(async () => {
    const g = window.game;
    const { sunTimes } = await import('/src/city/sun.ts');
    const c = g.airport.balloon.launch;
    g.time.setDate(2026, 6, 18);
    const rise = sunTimes(2026, 5, 18).rise;
    g.time.seconds = 23 * 3600;
    g.time.paused = false;
    g.city.weather.force('clear', 999, true);
    g.vehicles.wind.set(0.8, 0.6, 2);
    g.economy.money = 15000;
    g.player.spawn(c.x + 7, c.z + 2, 0);
    g.rig.yaw = Math.atan2(c.x - g.player.pos.x, c.z - g.player.pos.z);
    g.rig.pitch = 0.13;
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
    return { x: c.x, z: c.z, rise };
  });
  await until(({ x, z }) => window.game.world.isAreaLoaded(x, z, 90), setup, 45000);
  await waitSim(0.5);
  assert.equal(await ev(() => window.game.airport.balloon.group.visible), false, 'balón se v noci nesmí objevit');
  await until(() => document.querySelector('#hud-prompt')?.textContent?.includes('Vyhlídkový let balónem'), null, 10000);
  await page.keyboard.press('KeyE');
  await until(() => document.querySelector('#dialog:not(.hidden)'), null, 5000);
  assert.match(await page.locator('#dialog').innerText(), /připravuje krátce před východem|ranní lety/i);
  const nightOptions = await page.locator('#dialog .opts button').allTextContents();
  assert.equal(nightOptions.length, 1, 'v noci má zůstat jen zavření nabídky');
  assert.match(nightOptions[0], /zavřít/i, 'v noci se letenka nesmí prodávat');
  await page.keyboard.press('Escape');

  // Příprava před východem: plášť a hořák jsou vidět, plamen skutečně osvětluje koš.
  await ev(({ x, z, rise }) => {
    const g = window.game;
    g.time.seconds = (rise - 0.1) * 3600;
    g.city.weather.force('clear', 999, true);
    g.player.spawn(x + 32, z + 12, 0);
    g.rig.setMode(24, 3.5, false);
    g.rig.yaw = Math.atan2(x - g.player.pos.x, z - g.player.pos.z);
    g.rig.pitch = 0.18;
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, setup);
  await until(() => window.game.airport.balloon.group.visible, null, 10000);
  await waitSim(1);
  const prep = await ev(() => ({
    visible: window.game.airport.balloon.group.visible,
    flame: window.game.airport.balloon.flame.visible,
    light: window.game.airport.balloon.flameLight.visible,
    intensity: window.game.airport.balloon.flameLight.intensity,
  }));
  assert.equal(prep.flame, true);
  assert.equal(prep.light, true);
  assert.ok(prep.intensity > 0);
  await shot('balon-svitani.png');
  await ev(() => {
    const g = window.game, c = g.airport.balloon.launch;
    g.player.spawn(c.x + 9, c.z + 2, 0);
    g.rig.setMode(10, 1.6, false);
    g.rig.yaw = Math.atan2(c.x - g.player.pos.x, c.z - g.player.pos.z);
    g.rig.pitch = 0.05;
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, setup);
  await waitSim(0.3);
  await shot('balon-plamen.png');

  // Ve vzdáleném pohledu zůstane jen nízkopolygonová silueta.
  await ev(() => {
    const g = window.game, c = g.airport.balloon.launch;
    const base = g.airport.balloon.group.position;
    const height = 65;
    const depth = Math.sqrt(600 ** 2 - height ** 2);
    // Pevný pohled je 600 m od balónu; rameno hráčovy kamery zkracují kolize.
    g.rig.setRemoteView({
      x: c.x, y: base.y + height, z: c.z - depth, yaw: 0,
      pitch: Math.asin((height - 12) / depth),
    });
  });
  try {
    await waitSim(1);
    const far = await ev(() => {
      const { camera, airport: { balloon } } = window.game;
      return {
        distance: camera.position.distanceTo(balloon.group.position),
        visible: balloon.group.visible,
        near: balloon.near.visible,
        far: balloon.far.visible,
      };
    });
    assert.ok(Math.abs(far.distance - 600) < 0.1, `Kamera je od balónu ${far.distance} m místo 600 m`);
    assert.equal(far.visible, true);
    assert.equal(far.near, false);
    assert.equal(far.far, true);
    await shot('balon-vzdalenost.png');
  } finally {
    await ev(() => window.game.rig.clearRemoteView());
  }

  // Po konci okna, ve sněhu i při bouřce už na louce nic nestojí.
  await ev(({ x, z }) => {
    const g = window.game;
    g.player.mode = 'foot';
    g.player.spawn(x + 7, z + 2, 0);
    g.time.seconds = 12 * 3600;
    g.city.weather.force('clear', 999, true);
  }, { ...setup });
  await waitSim(0.4);
  assert.equal(await ev(() => window.game.airport.balloon.group.visible), false, 'po ranním okně balón nesmí zůstat na louce');
  await ev(({ rise }) => {
    const g = window.game;
    g.time.seconds = (rise + 0.2) * 3600;
    g.city.weather.force('snow', 999, true);
  }, setup);
  await waitSim(0.5);
  assert.equal(await ev(() => window.game.airport.balloon.group.visible), false, 've sněžení balón nesmí být vidět');
  const stormVisible = await ev(() => {
    const g = window.game;
    g.city.weather.force('clear', 999, true);
    g.city.weather.kind = 'thunder';
    g.airport.balloon.update(0);
    return g.airport.balloon.group.visible;
  });
  assert.equal(stormVisible, false, 'za bouřky balón nesmí být vidět');

  // Zpět do letového okna a na místo nástupu.
  await ev(({ x, z, rise }) => {
    const g = window.game;
    g.time.seconds = (rise + 0.2) * 3600;
    g.city.weather.force('clear', 999, true);
    g.player.spawn(x + 7, z + 2, 0);
    g.rig.setMode(6, 1.7, false);
    g.rig.yaw = -Math.PI / 2;
    g.rig.pitch = 0.18;
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, setup);
  await until(() => window.game.airport.balloon.group.visible, null, 10000);
  await until(() => document.querySelector('#hud-prompt')?.textContent?.includes('Vyhlídkový let balónem'), null, 10000);
  await page.keyboard.press('KeyE');
  await until(() => document.querySelector('#dialog:not(.hidden)'), null, 5000);
  assert.match(await page.locator('#dialog').innerText(), /Strahov|5\u00a0m\/s|60 minut/i);
  await page.locator('#dialog .opts button').first().click();
  await until(() => window.game.airport.balloon.active, null, 5000);
  await waitSim(1);
  const boarded = await ev(() => {
    const g = window.game, b = g.airport.balloon, pilot = b.near.getObjectByName('balloon-pilot');
    return {
      active: b.active, mode: g.player.mode, money: g.economy.money, status: document.querySelector('#balloon-hud')?.textContent ?? '',
      model: b.group.visible, floor: g.player.pos.y - b.group.position.y,
      passengerNearBasket: Math.hypot(g.player.pos.x - b.group.position.x, g.player.pos.z - b.group.position.z) < 1,
      pilot: !!pilot, pilotFloor: pilot?.position.y, basket: !!b.near.getObjectByName('balloon-basket-and-lines'),
      altitude: b.position ? g.airport.balloon.elapsed : 0,
    };
  });
  assert.equal(boarded.active, true);
  assert.equal(boarded.mode, 'cutscene');
  assert.equal(boarded.money, 9000);
  assert.equal(boarded.model, true);
  assert.ok(Math.abs(boarded.floor - 0.17) < 0.01, 'chodidla hráče musí stát na podlaze koše');
  assert.ok(boarded.passengerNearBasket, 'hráč má zůstat uvnitř koše');
  assert.equal(boarded.pilot, true);
  assert.ok(Math.abs(boarded.pilotFloor - 0.17) < 0.01, 'pilot musí stát na podlaze koše');
  assert.equal(boarded.basket, true);
  assert.match(boarded.status, /Vítr unáší balón/);
  await shot('balon-jizda.png');
  await ev(({ rise }) => {
    const g = window.game;
    g.time.seconds = (rise + 2.5) * 3600;
    g.city.weather.force('clear', 999, true);
    g.city.weather.kind = 'clear';
  }, setup);
  await waitSim(1.5);
  const shadowView = await ev(() => ({
    enabled: window.game.renderer.shadowMap.enabled,
    sun: window.game.sky.sun.castShadow,
    strength: window.game.sky.sun.shadow.intensity,
    envelope: window.game.airport.balloon.near.getObjectByName('balloon-envelope').castShadow,
  }));
  assert.equal(shadowView.enabled, true);
  assert.equal(shadowView.sun, true);
  assert.ok(shadowView.strength > 0);
  assert.equal(shadowView.envelope, true);
  await shot('balon-stin.png');
  await ev(() => {
    const g = window.game;
    g.rig.setMode(10, 1.7, false);
    g.rig.yaw = g.player.heading - Math.PI / 2;
    g.rig.pitch = 0.05;
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  });
  await waitSim(0.3);
  await shot('balon-kos.png');
  await ev(() => {
    const g = window.game;
    g.rig.setMode(36, 3.2, false);
    g.rig.yaw = g.player.heading - Math.PI / 2;
    g.rig.pitch = 0.05;
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  });

  // Směrem a rychlostí větru se koš pohybuje; čas letu se počítá ze simulace, ne ze skoku hodin.
  const beforeDrift = await ev(() => window.game.airport.balloon.position);
  await waitSim(1.5);
  const drift = await ev(() => window.game.airport.balloon.position);
  assert.ok(Math.hypot(drift.x - beforeDrift.x, drift.z - beforeDrift.z) > 0.1, 'balón se musí nechat unášet herním větrem');
  await ev(() => window.game.setSettings({ ...window.game.settings, language: 'en' }));
  assert.match(await page.locator('#balloon-hud').innerText(), /Drifting with the wind/);
  await ev(() => window.game.setSettings({ ...window.game.settings, language: 'cs' }));

  // Pro zkoušku přistání postavíme testovací let do výšky, kde lze o přistání požádat.
  await ev(() => {
    const g = window.game, f = g.airport.balloon.flight;
    f.state.elapsed = 120;
    f.state.altitude = 220;
    f.state.burning = false;
    g.airport.balloon.update(0);
  });
  await until(() => {
    const b = window.game.airport.balloon;
    return b.canRequestLanding && !document.querySelector('[data-touch="balloonLand"]')?.classList.contains('hidden');
  }, null, 10000);
  await shot('balon-dotyk.png', true);
  const beforeTouchDescent = await ev(() => window.game.airport.balloon.flight.state.altitude);
  await page.locator('[data-touch="balloonLand"]').click();
  await until(() => window.game.airport.balloon.flight?.state.landingReason === 'requested', null, 10000);
  await ev(() => window.game.airport.balloon.update(20));
  const afterTouchDescent = await ev(() => ({
    altitude: window.game.airport.balloon.flight.state.altitude,
    elapsed: window.game.airport.balloon.flight.state.descentElapsed,
    active: window.game.airport.balloon.active,
  }));
  assert.ok(afterTouchDescent.altitude < beforeTouchDescent, 'pilot musí začít postupně klesat');
  assert.ok(afterTouchDescent.altitude > 0, 'žádost o přistání nesmí hráče teleportovat na zem');
  assert.ok(afterTouchDescent.elapsed > 0);
  assert.equal(afterTouchDescent.active, true);

  // Otevřený telefon dovolí ruční uložení; balón pokračuje a save obsahuje celý rozpracovaný sestup.
  await page.keyboard.press('KeyP');
  await until(() => document.querySelector('#phone:not(.hidden)'), null, 5000);
  await page.locator('#phone [data-a="save"]').click();
  await waitSim(0.5);
  const phoneSave = await ev(() => {
    const raw = JSON.parse(localStorage.getItem('prague-life-save'));
    return { flight: raw.balloon, money: raw.money, active: window.game.airport.balloon.active };
  });
  assert.ok(phoneSave.flight, 'ruční save z telefonu musí zachovat let');
  assert.equal(phoneSave.money, 9050, 'ruční uložení smí přidat jen jednorázovou odměnu Výletu');
  assert.equal(phoneSave.active, true);
  assert.notEqual(phoneSave.flight.state.descentElapsed, null, 'save musí zachovat probíhající klesání');
  await page.keyboard.press('Escape');
  await waitSim(0.2);

  // Pauza zastaví polohu, výšku i délku letu; po návratu se žádný čas z pauzy nedopočítá.
  await ev(() => window.game.setPaused(true));
  await page.waitForTimeout(350);
  const paused = await ev(() => ({ pos: window.game.airport.balloon.position, elapsed: window.game.airport.balloon.elapsed }));
  await page.waitForTimeout(300);
  const stillPaused = await ev(() => ({ pos: window.game.airport.balloon.position, elapsed: window.game.airport.balloon.elapsed }));
  assert.deepEqual(stillPaused, paused);
  await ev(() => window.game.setPaused(false));
  await waitSim(0.2);

  // Přímá změna hodin nesmí balón odnést ani okamžitě dokončit let.
  const beforeClockJump = await ev(() => ({ pos: window.game.airport.balloon.position, elapsed: window.game.airport.balloon.elapsed }));
  await ev(() => { window.game.time.seconds += 3600; });
  await waitSim(0.75);
  const afterClockJump = await ev(() => ({ pos: window.game.airport.balloon.position, elapsed: window.game.airport.balloon.elapsed }));
  assert.ok(afterClockJump.elapsed - beforeClockJump.elapsed < 3, 'skok hodin nesmí přeskočit skutečný čas letu');
  assert.ok(Math.hypot(afterClockJump.pos.x - beforeClockJump.pos.x, afterClockJump.pos.z - beforeClockJump.pos.z) < 20,
    'skok hodin nesmí posunout koš mimo fyzický snos');

  const interior = await ev(() => {
    const g = window.game, p = g.player.pos;
    g.interiors.enter('pub', 'Zkušební interiér', p.x, p.z, 1);
    return { canTravel: g.canTravel, scene: !!g.interiors.scene, active: g.airport.balloon.active };
  });
  assert.equal(interior.canTravel, false);
  assert.equal(interior.scene, false, 'během letu se hráč nesmí přepnout do interiéru');
  assert.equal(interior.active, true);

  // Obnova po reloadu pokračuje ve stejném balónu a ve stejném sestupu.
  assert.equal(await ev(() => window.game.save()), true);
  const beforeReload = await ev(() => ({
    elapsed: window.game.airport.balloon.elapsed,
    position: window.game.airport.balloon.position,
    descent: window.game.airport.balloon.flight.state.descentElapsed,
    money: window.game.economy.money,
  }));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await checkRenderer(page);
  await startGame(page);
  await until(() => window.game.airport.balloon.active, null, 30000);
  const restored = await ev(() => ({
    active: window.game.airport.balloon.active,
    mode: window.game.player.mode,
    elapsed: window.game.airport.balloon.elapsed,
    position: window.game.airport.balloon.position,
    descent: window.game.airport.balloon.flight.state.descentElapsed,
    money: window.game.economy.money,
  }));
  assert.equal(restored.active, true);
  assert.equal(restored.mode, 'cutscene');
  assert.ok(Math.abs(restored.elapsed - beforeReload.elapsed) < 5);
  assert.ok(Math.hypot(restored.position.x - beforeReload.position.x, restored.position.z - beforeReload.position.z) < 20);
  assert.notEqual(restored.descent, null);
  assert.equal(restored.money, phoneSave.money, 'při načtení se letenka nesmí koupit podruhé');

  // Klávesa I vede stejnou žádostí o sestup jako dotykové tlačítko.
  await ev(() => {
    const g = window.game, f = g.airport.balloon.flight;
    f.state = { ...f.state, elapsed: 120, altitude: 180, burning: false, descentElapsed: null, descentDuration: 240, descentFromAltitude: 0, landingReason: null };
    f.landingTarget = null;
    f.landingSearch = 0;
    g.airport.balloon.update(0);
  });
  await until(() => window.game.airport.balloon.canRequestLanding, null, 5000);
  await page.keyboard.press('KeyI');
  await until(() => window.game.airport.balloon.flight.state.landingReason === 'requested', null, 5000);

  // Simulovaná bezpečná plocha pod balónem ověří dokončení přistání a návrat na Strahov.
  await ev(() => {
    const g = window.game, f = g.airport.balloon.flight, c = g.airport.balloon.launch;
    g.vehicles.wind.set(0, 0, 0);
    f.state.x = c.x; f.state.z = c.z; f.state.altitude = 0;
    f.state.descentElapsed = f.state.descentDuration;
    f.landingTarget = { x: c.x, z: c.z };
    g.airport.balloon.update(0.3);
  });
  await until(() => !window.game.airport.balloon.active && window.game.player.mode === 'foot', null, 30000);
  const returned = await ev(() => ({
    position: window.game.player.pos.toArray(),
    launch: window.game.airport.balloon.launch,
    message: document.querySelector('#hud-notify')?.textContent ?? '',
  }));
  assert.ok(Math.hypot(returned.position[0] - returned.launch.x, returned.position[2] - returned.launch.z) < 40);
  assert.match(returned.message, /dopravila zpět na Strahov/);

  if (errors.length) throw new Error(errors.join('\n'));
  console.log('✓ balón: ranní viditelnost a počasí, stíny/hořák/LOD, podlaha koše s pilotem, dotyk a klávesa I, save/load, pauza, telefon, hodiny i přistání');
} finally {
  await browser.close();
}
