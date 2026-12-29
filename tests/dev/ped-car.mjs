// GAME_URL=... PW_GL=mesa xvfb-run -a node tests/dev/ped-car.mjs [--baseline] [--bench | --bench-only] [--shot=cesta.jpg]
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const baseline = process.argv.includes('--baseline');
const benchOnly = process.argv.includes('--bench-only');
const bench = benchOnly || process.argv.includes('--bench') || process.env.PED_CAR_BENCH === '1';
const shot = process.argv.find((arg) => arg.startsWith('--shot='))?.slice(7) ?? process.env.PED_CAR_SHOT;
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await fixClock(page, [2026, 6, 15]);
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 240_000 });
  await startGame(page);
  await page.waitForFunction(() => window.game.started && window.game.peds.roads && window.game.peds.dress, null, { timeout: 30_000 * T });
  await clearWeather(page);
  if (shot) await page.waitForFunction(() => {
    const g = window.game, w = g.world;
    return w.stats.farMs > 0 && w.pendingApply === 0 && w.lodPending === 0 && g.city.lamps.pending === 0;
  }, null, { timeout: 45_000 * T });

  await page.evaluate(async () => {
    const g = window.game, sys = g.peds;
    const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
    const { generatePerson } = await import('/src/people/generator.ts');
    const hazard = sys.hazards?.prepare ? (await import('/src/city/PedHazards.ts')).pedHazardMemory : undefined;
    g.time.setDate(2026, 6, 15);
    g.time.seconds = 13 * 3600;
    g.time.paused = true;
    g.roads.traffic.enabled = false;
    sys.rain = 0;
    g.hud.closeDialog();
    // Stejný účastník a stejná trasa v obou revizích. Počasí, datum i kamera zůstávají pevné.
    const x = 7, z = 5, heading = -Math.PI / 2;
    const y = g.collision.groundAt(x, z).y;
    const v = new Vehicle('car', x + 15, z - 0.6, heading, '#32658d', true, 'sedan');
    g.vehicles.addVehicle(v);
    v.paid = true;
    g.player.spawn(v.pos.x, v.pos.z, heading);
    g.vehicles.enter(v);
    const setCar = (x, z, h, speed) => {
      v.pos.set(x, g.collision.groundAt(x, z).y, z);
      v.heading = h; v.speed = speed;
      g.vehicles.drive(v, 0); // synchronizace polohy auta a hráče (bez posunu)
    };
    setCar(x + 15, z - 0.6, heading, 12);
    const seed = 78;
    function ped(px, pz, yaw = heading) {
      return {
        x: px, z: pz, y: g.collision.groundAt(px, pz).y, h: yaw, vx: 0, vz: 0,
        s: 5, dir: 1, speed: 1.25, pause: 99, state: 0, lat: 0, side: 0,
        seed, look: generatePerson(seed, { temp: 24, month: 6 }), umbrella: false, umbrellaColor: 0, draw: null,
        hazard: hazard?.(), hitCd: 0, lastXt: 0, path: { pts: [px + 5, pz, px - 5, pz], cum: [0, 10], len: 10, loop: true, bridge: false, xs: [] },
      };
    }
    const timestep = (dt, horn = false) => sys.update(dt, g.vehicles.roadHazard, horn);
    const update = sys.update.bind(sys);
    // Mimo pracovní úseky testu deterministické osoby nehýbat.
    sys.update = () => {};
    sys.timer = Infinity;
    window.__pedCar = { x, z, y, v, heading, setCar, ped, update, step(dt, horn) {
      sys.update = update;
      timestep(dt, horn);
      sys.update = () => {};
    } };
    g.rig.update = () => {
      g.camera.position.set(x + 2.0, y + 2.45, z + 7.4);
      g.camera.lookAt(x + 3.2, y + 0.95, z);
    };
  });

  if (bench) {
    const { timings, probes } = await page.evaluate(() => {
      const g = window.game, sys = g.peds, f = window.__pedCar;
      const before = sys.peds, oldHit = sys.hitTimer;
      const people = () => Array.from({ length: 140 }, (_, i) => f.ped(f.x + 7 * ((i % 14) - 7), f.z + 7 * (Math.floor(i / 14) - 4)));
      sys.pending.length = sys.rebuildQueue.length = 0;
      sys.hitTimer = Infinity;
      sys.peds = people();
      f.setCar(f.x + 15, f.z - 0.6, f.heading, 12);
      const vehicle = g.vehicles.roadHazard;
      const results = [];
      // 20 dávek po 50 voláních po zahřátí; CPU jen Pedestrians.update, bez kreslení a streamingu.
      for (let b = 0; b < 24; b++) {
        const t = performance.now();
        for (let j = 0; j < 50; j++) f.update(1 / 60, vehicle);
        if (b >= 4) results.push((performance.now() - t) / 50);
      }
      // Počty volání v samostatné sérii, aby instrumentace neovlivnila naměřenou dobu.
      sys.peds = people();
      const probes = { rayDistance: 0, groundAt: 0, resolve: 0 };
      const saved = new Map();
      for (const name of Object.keys(probes)) {
        const original = g.collision[name];
        saved.set(name, original);
        g.collision[name] = function (...args) { probes[name]++; return original.apply(this, args); };
      }
      try {
        for (let j = 0; j < 50; j++) f.update(1 / 60, vehicle);
      } finally {
        for (const [name, original] of saved) g.collision[name] = original;
        sys.peds = before;
        sys.hitTimer = oldHit;
      }
      return { timings: results.sort((a, b) => a - b), probes };
    });
    console.log(`Pedestrians.update, 140 chodců, medián/p95 dávky: ${timings[10].toFixed(3)}/${timings[18].toFixed(3)} ms`);
    console.log('Dotazy na Collision za 50 aktualizací:', probes);
    if (benchOnly) {
      assert.deepEqual(errors, []);
      await browser.close();
      process.exit(0);
    }
  }

  const approach = await page.evaluate(() => {
    const g = window.game, f = window.__pedCar, sys = g.peds;
    const p = f.ped(f.x, f.z);
    sys.peds = [p];
    f.setCar(f.x + 15, f.z - 0.6, f.heading, 12);
    const x0 = f.v.pos.x;
    for (let i = 0; i < 16; i++) {
      g.vehicles.drive(f.v, 1 / 60); // skutečný krok jízdy, bez závislosti na FPS
      f.step(1 / 60);
    }
    return { driven: x0 - f.v.pos.x, sideways: p.z - f.z, clear: !g.collision.resolve(p.x, p.z, 0.35, p.y).hit };
  });
  assert(approach.driven > 1.5, JSON.stringify(approach));
  assert(approach.clear, JSON.stringify(approach));
  assert(baseline ? Math.abs(approach.sideways) < 0.1 : approach.sideways > 0.45, JSON.stringify(approach));
  console.log('Příjezd k chodci:', approach);

  const crossing = await page.evaluate(() => {
    const g = window.game, f = window.__pedCar, sys = g.peds;
    const c = sys.roads.crossings.near(7, 5, 400, [])
      .filter((c) => c.alive && c.ctrl === -1 && !c.tram)
      .sort((a, b) => Math.hypot(a.x - 7, a.z - 5) - Math.hypot(b.x - 7, b.z - 5))[0];
    if (!c) throw new Error('V načtené oblasti chybí vhodná zebra');
    const x = c.ax * c.half, z = c.az * c.half;
    const p = f.ped(c.x - x, c.z - z);
    p.xing = { c, walking: false, q: 0, wait: 0, pts: [p.x, p.z, p.x, p.z, c.x + x, c.z + z, c.x + x, c.z + z],
      cum: [0, 0, c.half * 2, c.half * 2], len: c.half * 2, speed: 1.25, to: { path: p.path, s: 5 } };
    sys.peds = [p];
    sys.roads.transit = () => [];
    c.carStamp = -1; c.holdUntil = -Infinity;
    const h = Math.atan2(-c.az, c.ax);
    f.setCar(c.x + c.az * 13, c.z - c.ax * 13, h, 9);
    f.step(1 / 60);
    const approach = !p.xing.walking;
    let finiteHeight = Number.isFinite(p.y);
    p.xing.walking = false; p.xing.q = 0;
    f.setCar(c.x, c.z, h, 0);
    // Na main ustálit odhad rychlosti po přesunu, nevyvolávat falešný příjezd teleportem.
    if (sys.prevPlayer) Object.assign(sys.prevPlayer, { x: c.x, z: c.z });
    f.step(1 / 60);
    const stopped = !p.xing.walking;
    finiteHeight &&= Number.isFinite(p.y);
    f.setCar(c.x - c.az * 14, c.z + c.ax * 14, h, 10);
    f.step(1 / 60);
    return { approach, stopped, resumed: p.xing.walking, finiteHeight: finiteHeight && Number.isFinite(p.y) };
  });
  assert(crossing.finiteHeight, `Výška chodce musí zůstat konečná: ${JSON.stringify(crossing)}`);
  assert(crossing.resumed, JSON.stringify(crossing));
  assert(baseline ? !crossing.stopped : crossing.approach && crossing.stopped, JSON.stringify(crossing));
  console.log('Zebra, čekání za příjezdu a stání / pokračování po odjezdu:', crossing);

  let hornKey = 'h';
  if (!baseline) {
    const wall = await page.evaluate(() => {
      const g = window.game, sys = g.peds, f = window.__pedCar;
      const p = f.ped(f.x, f.z), z = f.z + 0.45;
      g.collision.addSegs('test:ped-wall', [{ ax: f.x - 3, az: z, bx: f.x + 3, bz: z, base: f.y - 0.2, top: f.y + 2.5, id: -1 }]);
      try {
        sys.peds = [p];
        f.setCar(f.x + 15, f.z - 0.6, f.heading, 12);
        for (let i = 0; i < 16; i++) f.step(1 / 60);
        return { sideways: p.z - f.z, clear: !g.collision.resolve(p.x, p.z, 0.35, p.y).hit };
      } finally {
        g.collision.removeTile('test:ped-wall');
      }
    });
    assert.deepEqual(wall, { sideways: 0, clear: true });
    console.log('Úkrok přes vloženou zeď je zablokovaný:', wall);

    const service = await page.evaluate(() => {
      const g = window.game, sys = g.peds, f = window.__pedCar, traffic = g.roads.traffic;
      const at = sys.roads.graph.nearest(f.x, f.z, 'car', 300);
      const car = at && traffic.spawnEmergency('ambulance', { edge: at.edge, forward: true, s: at.s });
      if (!car) throw new Error('Nevznikla sanitka');
      // Skutečný vůz IZS a jeho rozměry, jen přesazený na volné místo jako v pokusu s hráčovým vozem.
      car.x = f.x + 29; car.z = f.z - 1.55; car.y = f.y; car.h = f.heading; car.v = 10;
      f.setCar(f.x + 8, f.z - 2, f.heading, 0);
      const p = f.ped(f.x, f.z);
      sys.peds = [p];
      f.step(1 / 60);
      const disabled = p.z - f.z;
      traffic.enabled = true;
      for (let i = 0; i < 16; i++) f.step(1 / 60);
      traffic.enabled = false;
      return { disabled, sideways: p.z - f.z };
    });
    assert.equal(service.disabled, 0);
    assert(service.sideways > 0.3, JSON.stringify(service));
    console.log('Sanitka s majákem ještě mimo předstih běžného auta:', service);

    const labels = await page.evaluate(async () => {
      const { setLanguage } = await import('/src/i18n/index.ts');
      const g = window.game;
      // Pokud je připojené #307, zkoušíme i skutečné přemapování klaksonu v Input.
      const remapped = 'bindings' in g.input;
      if (remapped) g.input.bindings = { ...g.input.bindings, KeyH: 'KeyJ' };
      const label = () => {
        g.resolveInteractions();
        return document.querySelector('#hud-prompt').textContent;
      };
      const cs = label();
      setLanguage('en');
      const en = label();
      setLanguage('cs');
      return { cs, en, remapped };
    });
    hornKey = labels.remapped ? 'j' : 'h';
    const key = hornKey.toUpperCase();
    assert.match(labels.cs, new RegExp(`${key} klakson.*pravé páčky`));
    assert.match(labels.en, new RegExp(`${key} horn.*right stick`));
  }

  await page.evaluate((baseline) => {
    const g = window.game, f = window.__pedCar, sys = g.peds;
    f.setCar(f.x + 7.5, f.z - 1.7, f.heading, 0);
    sys.peds = [f.ped(f.x, f.z)];
    // Zaznamenat skutečné předání z ovládání přes zvuk až do animace, pak obraz zmrazit ke snímku.
    f.horns = 0;
    const horn = g.audio.horn?.bind(g.audio);
    if (horn) g.audio.horn = () => { f.horns++; horn(); };
    let elapsed = 0;
    sys.update = (dt, v, honked) => {
      if (!honked && elapsed === 0 && !baseline) return;
      if (elapsed < 0.26) { elapsed += dt; f.update(dt, v, honked); }
      f.ready = elapsed >= 0.26;
    };
    if (baseline) g.togglePhone = () => {}; // H na main otevírá nápovědu; pro srovnání nezakrýt scénu.
    if (document.pointerLockElement) { g.input.onLockLost = null; g.input.unlock(); }
    document.querySelectorAll('#hud, #minimap, .hud').forEach((el) => { el.style.visibility = 'hidden'; });
  }, baseline);
  if (hornKey !== 'h') {
    await page.keyboard.press('h');
    await waitForSim(page, 0.1, Math.max(30_000, (0.1) * 6000));
    assert.equal(await page.evaluate(() => window.__pedCar.horns), 0);
  }
  await page.keyboard.press(hornKey);
  await page.waitForFunction(() => window.__pedCar.ready, null, { timeout: 15_000 * T });
  const horn = await page.evaluate(() => {
    const g = window.game, f = window.__pedCar, p = g.peds.list[0];
    const expected = Math.atan2(f.v.pos.x - p.x, f.v.pos.z - p.z);
    return { calls: f.horns, startle: !!p.startle, facing: Math.abs(p.h - expected) < 0.25, phone: g.phone.open };
  });
  assert.deepEqual(horn, { calls: baseline ? 0 : 1, startle: !baseline, facing: !baseline, phone: false });
  console.log(`Klakson klávesou ${hornKey.toUpperCase()}:`, horn);
  if (shot) await page.screenshot({ path: shot, type: 'jpeg', quality: 90 });
  if (!baseline) {
    await page.evaluate(async () => {
      const g = window.game;
      await g.waitSim(0.45);
      const buttons = Array.from({ length: 12 }, (_, i) => ({ pressed: i === 2 }));
      const pad = { mapping: 'standard', index: 0, buttons, axes: [] };
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
      const event = new Event('gamepadconnected');
      Object.defineProperty(event, 'gamepad', { value: pad });
      window.dispatchEvent(event);
      await g.waitSim(0.1);
      if (window.__pedCar.horns !== 1) throw new Error("Tlačítko interakce nesmí troubit");
      buttons[2].pressed = false;
      buttons[11].pressed = true;
      await g.waitSim(0.55); // tlačítko po vypršení prodlevy pořád držíme
    });
    assert.equal(await page.evaluate(() => window.__pedCar.horns), 2);
    console.log('Klakson gamepadem: jeden impuls při podržení');

    // Interakce i klakson sdílejí řádek HUD. Po vystoupení má H opět otevřít nápovědu.
    await page.evaluate(() => {
      navigator.getGamepads()[0].buttons[11].pressed = false;
      window.game.input.bindings = {};
    });
    await page.keyboard.press('f');
    await page.waitForFunction(() => window.game.player.mode === 'foot' && !window.game.vehicles.current, null, { timeout: 15_000 * T });
    await page.keyboard.press('h');
    await page.waitForFunction(() => window.game.phone.open && window.game.phone.view.a === 'help', null, { timeout: 15_000 * T });
    assert.equal(await page.evaluate(() => window.__pedCar.horns), 2);
    console.log('Po vystoupení přes F otevírá H nápovědu bez zatroubení.');
  }
  assert.deepEqual(errors, []);
  console.log('✓ bez chyb v konzoli');
} finally {
  await browser.close();
}
