// Test dotykového ovládání v emulaci telefonu (hasTouch, isMobile, viewport na šířku):
// joystick → chůze, tažení vpravo → kamera, F → nastoupení do vozidla, Plyn → jízda,
// 📱 → telefon, fotka orloje tlačítkem 📷 (nápověda bez kláves), nápověda v telefonu, řidič tramvaje, ovládání letadla. Bez chyb v konzoli.
// Použití: GAME_URL=http://localhost:5173/ node tests/e2e/touch.mjs [outDir]
//   prohlížeč a WebGL podle PW_BROWSER a PW_GL (tests/lib/browser.mjs); lokálně Chrome s GPU
//   PW_BROWSER=firefox|webkit: jiný engine se softwarovým WebGL. Vícedotyk tam Playwright neumí, prsty nahrazují
//   události ukazatele poslané prvku pod prstem (ovládání poslouchá jen je); ťuknutí v nabídkách jsou skutečná
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { placedOrloj } from '../lib/golden-catalog.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { checkRenderer, describe, engine, launchBrowser, soft, T } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results';
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
mkdirSync(out, { recursive: true });

// telefon: hrubý ukazatel (Firefox ho neodvodí z hasTouch)
const browser = await launchBrowser({ firefoxUserPrefs: { 'ui.primaryPointerCapabilities': 1, 'ui.allPointerCapabilities': 1 } });
console.log('prohlížeč:', describe(browser));
const UA = {
  chromium: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36',
  firefox: 'Mozilla/5.0 (Android 14; Mobile; rv:142.0) Gecko/142.0 Firefox/142.0',
  webkit: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
};
// telefon na šířku (rozměry Pixel 7); softwarové WebGL kreslí v poloviční jemnosti, rozložení je stejné (#1383)
const context = await browser.newContext({
  viewport: { width: 915, height: 412 }, deviceScaleFactor: soft ? 0.5 : 2.625, hasTouch: true, userAgent: UA[engine], locale: 'cs-CZ',
  ...(engine === 'firefox' ? {} : { isMobile: true }), // Firefox v Playwrightu isMobile neumí
});
const page = await context.newPage();
await fixClock(page);
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const cdp = engine === 'chromium' ? await context.newCDPSession(page) : null;
// zachycení ukazatele neexistuje pro uměle poslané události; pohyby stejně míří na prvek, kde prst začal
if (!cdp) await page.addInitScript(() => {
  // emulace dotyku tu hlásí 0 dotykových bodů, skutečné telefony 5
  Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 });
  const capture = Element.prototype.setPointerCapture;
  Element.prototype.setPointerCapture = function (id) { try { capture.call(this, id); } catch { /* umělý prst */ } };
});

let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
const g = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);

// vícedotykové gesto: Chromium přes CDP (vytvoří touch i pointer události), jinde události ukazatele
const fingers = new Map();
const touch = async (type, id, x, y) => {
  if (type === 'touchEnd') fingers.delete(id); else fingers.set(id, { x, y, id, radiusX: 8, radiusY: 8, force: 1 });
  if (!cdp) {
    await g(({ type, id, x, y }) => {
      const F = (window.__fingers ??= new Map());
      if (type === 'touchStart') F.set(id, document.elementFromPoint(x, y));
      const name = { touchStart: 'pointerdown', touchMove: 'pointermove', touchEnd: 'pointerup' }[type];
      F.get(id)?.dispatchEvent(new PointerEvent(name, { pointerId: 100 + id, pointerType: 'touch', isPrimary: F.size === 1, clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true }));
      if (type === 'touchEnd') F.delete(id);
    }, { type, id, x, y });
    return;
  }
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...fingers.values()] });
};
const center = async (sel) => {
  // Změna herního stavu předchází překreslení tlačítek o jeden snímek.
  await page.locator(sel).waitFor({ state: 'visible', timeout: 10000 * T });
  const b = await page.locator(sel).boundingBox();
  if (!b) throw new Error('nenalezeno: ' + sel);
  return [b.x + b.width / 2, b.y + b.height / 2];
};
/** podrží tlačítko prstem po dobu ms */
const hold = async (sel, ms, id = 5) => {
  const [x, y] = await center(sel);
  await touch('touchStart', id, x, y);
  await wait(ms);
  await touch('touchEnd', id, x, y);
};
const tap = (sel) => hold(sel, 80);
/** počká na podmínku (při softwarovém WebGL běží hra jen pár snímků za sekundu) */
const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 15_000 * T, polling: 100 }).catch(() => {});

async function start() {
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
  check(await g(() => document.body.classList.contains('touch') && !!window.game.touch), 'dotykový režim rozpoznán');
  console.log('kvalita', await g(() => window.game.settings.quality));
  await startGame(page, { input: 'touch' });
  await clearWeather(page);
  await waitGameProgress(page, { timeout: 30_000 * T });
  await page.evaluate(() => { window.game.time.seconds = 12 * 3600; });
  check(await g(() => !document.getElementById('touch').classList.contains('hidden')), 'dotykové ovládání zobrazené');
  await wait(500);
  await page.screenshot({ path: `${out}/touch-01-foot.png` });

  // joystick: prst vlevo dole a tah nahoru
  const p0 = await g(() => window.game.player.pos.toArray());
  await touch('touchStart', 1, 130, 300);
  for (let i = 1; i <= 5; i++) { await touch('touchMove', 1, 130, 300 - i * 16); await wait(30); }
  const walked = await page.waitForFunction((p0) => {
    const p = window.game.player.pos; const d = Math.hypot(p.x - p0[0], p.z - p0[2]); return d > 3 && d;
  }, p0, { timeout: 20_000 * T, polling: 100 }).then((h) => h.jsonValue()).catch(() => 0);
  await page.screenshot({ path: `${out}/touch-02-stick.png` });
  await touch('touchEnd', 1, 130, 220);
  check(walked > 3, `chůze joystickem: ${(+walked).toFixed(1)} m`);

  // držená páčka při otevření mapy: směr se vynuluje, postava stojí, po zavření páčka zase vede
  await touch('touchStart', 1, 130, 300);
  for (let i = 1; i <= 5; i++) { await touch('touchMove', 1, 130, 300 - i * 16); await wait(30); }
  await page.waitForFunction(() => window.game.input.axis('KeyS', 'KeyW') > 0.4, null, { timeout: 10_000 * T, polling: 50 }).catch(() => {});
  check(await g(() => window.game.input.axis('KeyS', 'KeyW') > 0.4), 'páčka před mapou vede vpřed');
  await tap('[data-touch="map"]');
  await until(() => window.game.maps.bigOpen);
  check(await g(() => window.game.maps.bigOpen), 'mapa při držené páčce');
  await waitForSim(page, 0.25, 15_000 * T);
  const held = await g(() => ({
    axis: window.game.input.axis('KeyS', 'KeyW'),
    stick: (() => { const el = document.querySelector('.touch-stick-zone'); const r = el?.getBoundingClientRect(); return !!el && getComputedStyle(el).display !== 'none' && r.width > 2; })(),
    pad: (() => { const el = document.querySelector('#touch .touch-pad'); const r = el?.getBoundingClientRect(); return !!el && getComputedStyle(el).display !== 'none' && r.width > 2; })(),
  }));
  check(Math.abs(held.axis) < 0.05, `držená páčka po otevření mapy má nulový směr (${held.axis})`);
  check(!held.stick && !held.pad, 'při otevřené mapě není vidět páčka ani akční tlačítka');
  const stand0 = await g(() => window.game.player.pos.toArray());
  await waitForSim(page, 0.6, 15_000 * T);
  const stand = await g(p0 => Math.hypot(window.game.player.pos.x - p0[0], window.game.player.pos.z - p0[2]), stand0);
  check(stand < 0.35, `při otevřené mapě postava stojí (${stand.toFixed(2)} m)`);
  await touch('touchEnd', 1, 130, 220);
  await page.tap('#bigmap [data-map="close"]');
  await until(() => !window.game.maps.bigOpen);
  check(await g(() => !window.game.maps.bigOpen), 'zavření mapy po držené páčce');
  await until(() => {
    const el = document.querySelector('.touch-stick-zone');
    return el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 2;
  });
  const stickBack = await g(() => {
    const base = document.querySelector('.touch-stick-base'), knob = document.querySelector('.touch-stick-knob');
    return {
      active: !!base?.classList.contains('active'),
      left: base?.style.left ?? '',
      top: base?.style.top ?? '',
      transform: knob?.style.transform ?? '',
      axis: window.game.input.axis('KeyS', 'KeyW'),
    };
  });
  check(!stickBack.active && !stickBack.left && !stickBack.top && !stickBack.transform && Math.abs(stickBack.axis) < 0.05,
    `po zavření mapy je páčka v klidu ještě před novým stiskem (${JSON.stringify(stickBack)})`);
  const pAgain = await g(() => window.game.player.pos.toArray());
  await touch('touchStart', 1, 130, 300);
  for (let i = 1; i <= 5; i++) { await touch('touchMove', 1, 130, 300 - i * 16); await wait(30); }
  const walkedAgain = await page.waitForFunction((p0) => {
    const p = window.game.player.pos; const d = Math.hypot(p.x - p0[0], p.z - p0[2]); return d > 2 && d;
  }, pAgain, { timeout: 20_000 * T, polling: 100 }).then((h) => h.jsonValue()).catch(() => 0);
  await touch('touchEnd', 1, 130, 220);
  check(walkedAgain > 2, `po zavření mapy páčka zase vede: ${(+walkedAgain).toFixed(1)} m`);

  // držené tlačítko Skok: mapa ho pustí, po zavření jde znovu skočit
  await touch('touchStart', 3, ...(await center('[data-touch="jump"]')));
  await page.waitForFunction(() => window.game.input.isDown('Space'), null, { timeout: 8_000 * T, polling: 50 }).catch(() => {});
  check(await g(() => window.game.input.isDown('Space')), 'Skok před mapou držený');
  await tap('[data-touch="map"]');
  await until(() => window.game.maps.bigOpen);
  await waitForSim(page, 0.2, 15_000 * T);
  check(await g(() => !window.game.input.isDown('Space')), 'držený Skok se při otevření mapy pustí');
  await touch('touchEnd', 3, ...(await center('#bigmap-canvas')));
  await page.tap('#bigmap [data-map="close"]');
  await until(() => !window.game.maps.bigOpen);
  await until(() => {
    const el = document.querySelector('[data-touch="jump"]');
    return el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 2;
  });
  await touch('touchStart', 3, ...(await center('[data-touch="jump"]')));
  await page.waitForFunction(() => window.game.input.isDown('Space'), null, { timeout: 8_000 * T, polling: 50 }).catch(() => {});
  check(await g(() => window.game.input.isDown('Space')), 'po zavření mapy jde Skok znovu držet');
  await touch('touchEnd', 3, ...(await center('[data-touch="jump"]')));

  // kamera: tažení v pravé části
  const yaw0 = await g(() => window.game.rig.yaw);
  await touch('touchStart', 2, 560, 200);
  for (let i = 1; i <= 6; i++) { await touch('touchMove', 2, 560 + i * 20, 200); await wait(30); }
  await touch('touchEnd', 2, 680, 200);
  await until(before => Math.abs(window.game.rig.yaw - before) > 0.1, yaw0);
  const yaw1 = await g(() => window.game.rig.yaw);
  check(Math.abs(yaw1 - yaw0) > 0.1, `kamera tažením: Δyaw ${(yaw1 - yaw0).toFixed(2)} rad`);
}

// Měříme nabídku F i skutečně volnou cestu. Stejná čistá funkce jako ve hře,
// ale bez síťového importu /src (CI běží proti vite preview na podcestě).
async function traceRide() {
  const file = new URL('../../src/vehicles/vehicleExit.ts', import.meta.url);
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  await page.addScriptTag({ content: `window.__exitProbe = (() => { const exports = {};\n${outputText}\nreturn exports; })();` });
  await g(() => {
    const { vehicles, player, input } = window.game;
    const steps = [];
    function state(step) {
      const gm = window.game, v = vehicles.current;
      const spot = v && window.__exitProbe.vehicleExit(gm.collision, v.pos, v.heading, v.spec.radius, !!v.spec.water, v.bore);
      return {
        step, simTime: gm.simTime, mode: player.mode, vehicle: v?.kind ?? null, slot: v?.slot ?? null,
        pos: (v ?? player).pos.toArray(), heading: v?.heading, speed: v?.speed ?? null,
        ctx: document.querySelector('#touch')?.dataset.ctx, uiOpen: input.uiOpen, fading: gm.fading,
        readyF: document.querySelector('[data-touch="f"]')?.classList.contains('ready'),
        spot, canExit: player.mode === 'vehicle' && !v?.controlsLocked && !!spot && Math.abs(v.speed) <= 4,
      };
    }
    function record(step) {
      const sample = state(step);
      steps.push(sample);
      return sample;
    }
    const pointer = e => {
      const target = e.target.dataset.touch || e.target.id || e.target.classList[0];
      record(e.type + ':' + target).point = [e.clientX, e.clientY];
    };
    const events = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'];
    for (const type of events) document.addEventListener(type, pointer, true);
    // V témže snímku, před vynulováním rychlosti a odpojením auta. F neopakovat.
    const exit = vehicles.tryExit;
    vehicles.tryExit = function () {
      const attempt = record('tryExit');
      exit.call(this);
      attempt.accepted = player.mode === 'foot' && !vehicles.current;
    };
    window.__ride = {
      steps, record, state,
      finish() {
        vehicles.tryExit = exit;
        for (const type of events) document.removeEventListener(type, pointer, true);
      },
    };
    record('start');
  });
}

async function saveRide(error) {
  const state = await g(step => {
    const ride = window.__ride;
    const last = ride.record(step);
    ride.finish();
    return { last, steps: ride.steps };
  }, error ? 'selhání' : 'konec').catch(e => ({ unavailable: e.message }));
  const report = { browser: describe(browser), error: error?.message, ...state };
  const path = `${out}/touch-exit${error ? '-failure' : ''}`;
  if (error) console.error('První selhání jízdy:', JSON.stringify(report));
  writeFileSync(path + '.json', JSON.stringify(report, null, 2) + '\n');
  if (error) await page.screenshot({ path: path + '.png' });
}

async function ride() {
  const requireStep = (ok, msg) => {
    if (!ok) throw new Error(msg);
    check(ok, msg);
  };
  // Na rozdíl od následných nezávislých kontrol tady výjimku ani timeout
  // nepolykej: další dotyk by zničil stav prvního selhání.
  const waitRide = (fn, ms = 15_000) => page.waitForFunction(fn, null, { timeout: ms * T });
  // Pořadí dynamicky přidaných aut závisí na načtení dlaždic. Vždy tentýž
  // hatchback u přechodu z #581, případně ho na místě aktivujeme jako streamParked.
  const slot = '234,-1594';
  await g(slot => {
    const gm = window.game, vm = gm.vehicles;
    let v = vm.vehicles.find(v => v.slot === slot);
    if (!v) {
      const s = vm.parkSpots.find(s => s.slot === slot);
      if (!s) throw new Error('Chybí parkovací místo ' + slot);
      const Vehicle = vm.vehicles[0].constructor;
      v = new Vehicle('car', s.x, s.z, s.h, '#ecf0f1', false, 'hatchback');
      v.slot = slot;
      vm.addVehicle(v);
    }
    gm.economy.money = 100000;
    gm.player.spawn(v.pos.x + Math.cos(v.heading) * (v.spec.radius + 0.8), v.pos.z - Math.sin(v.heading) * (v.spec.radius + 0.8));
  }, slot);
  await waitRide(() => document.querySelector('[data-touch="f"]').classList.contains('ready'), 10_000);
  requireStep(await g(() => document.querySelector('[data-touch="f"]').classList.contains('ready')), `nabídka F u vozidla (${slot})`);
  await tap('[data-touch="f"]');
  await waitRide(() => window.game.player.mode === 'vehicle', 5000);
  requireStep(await g(slot => window.game.player.mode === 'vehicle' && window.game.vehicles.current?.slot === slot, slot), 'nastoupení tlačítkem F');
  // tlačítka se přepínají na začátku dalšího snímku po změně stavu
  await waitRide(() => !document.querySelector('[data-touch="gas"]').classList.contains('hidden'));
  requireStep(await g(() => ['gas', 'brake', 'handbrake'].every((id) => !document.querySelector(`[data-touch="${id}"]`).classList.contains('hidden'))
    && document.querySelector('[data-touch="jump"]').classList.contains('hidden')), 'tlačítka Plyn/Brzda/Ruční ve vozidle');
  // oko vedle mapy: stejně jako klávesa V přepne na místo řidiče a zpět
  for (const first of [true, false]) {
    await tap('[data-touch="view"]');
    await waitRide(first ? () => window.game.rig.firstPerson : () => !window.game.rig.firstPerson, 5000);
  }
  check(true, 'pohled řidiče tlačítkem s okem a zpět');
  const v0 = await g(() => window.game.vehicles.current.pos.toArray());
  // plyn + zatáčení joystickem zároveň
  const [gx, gy] = await center('[data-touch="gas"]');
  await touch('touchStart', 3, gx, gy);
  await touch('touchStart', 1, 130, 300);
  await touch('touchMove', 1, 160, 300);
  const drove = await page.waitForFunction((v0) => {
    const p = window.game.vehicles.current.pos; const d = Math.hypot(p.x - v0[0], p.z - v0[2]); return d > 3 && d;
  }, v0, { timeout: 20_000 * T, polling: 100 }).then((h) => h.jsonValue());
  // Při snímkování se simulace nezastaví. Nejprve pusť oba prsty.
  await touch('touchEnd', 1, 160, 300);
  await touch('touchEnd', 3, gx, gy);
  requireStep(drove > 3, `jízda tlačítkem Plyn: ${(+drove).toFixed(1)} m`);
  // Brzda po zastavení řadí zpátečku. Uvolni ji při dobrzdění a vůz
  // zajisti ruční brzdou místo čekání 2,5 s a zápisu do rychlosti.
  const brake = async (id, whileHeld = async () => {}) => {
    const [x, y] = await center(`[data-touch="${id}"]`);
    await touch('touchStart', 5, x, y);
    try {
      const start = await g(() => ({ sim: window.game.simTime, real: performance.now() }));
      let result;
      try {
        const handle = await page.waitForFunction(({ id, start }) => {
          const { input, vehicles, simTime } = window.game;
          const sim = simTime - start.sim;
          const real = (performance.now() - start.real) / 1000;
          const stopped = id === 'brake'
            ? input.isDown('KeyS') && vehicles.current.speed <= 0.8
            : input.isDown('Space') && Math.abs(vehicles.current.speed) < 0.1;
          return stopped || sim >= 2.5 ? { stopped, sim, real } : null;
        }, { id, start }, { timeout: 45_000 });
        result = await handle.jsonValue();
        await handle.dispose();
      } catch (error) {
        if (error.name !== 'TimeoutError') throw error;
        const elapsed = await g(start => ({ sim: window.game.simTime - start.sim, real: (performance.now() - start.real) / 1000 }), start);
        throw new Error(`${id}: limit skutečného času, simulace ${elapsed.sim.toFixed(2)} s, skutečnost ${elapsed.real.toFixed(2)} s`, { cause: error });
      }
      if (!result.stopped) throw new Error(`${id}: limit simulace, simulace ${result.sim.toFixed(2)} s, skutečnost ${result.real.toFixed(2)} s`);
      await whileHeld();
    } finally {
      await touch('touchEnd', 5, x, y);
    }
  };
  await brake('brake');
  await brake('handbrake', async () => {
    // výstup z auta nese jen ikona tlačítka F s popiskem pro čtečku, žádný druhý nápis
    const exitLabel = await g(() => ({
      aria: document.querySelector('[data-touch="f"]').getAttribute('aria-label'),
      prompt: document.querySelector('#hud-prompt').textContent,
    }));
    check(exitLabel.aria === 'Vystoupit' && !exitLabel.prompt.includes('Vystoupit'), `v autě jediný výstup: popisek „${exitLabel.aria}“, výzva „${exitLabel.prompt}“`);
    await page.screenshot({ path: `${out}/touch-03-vehicle.png` });
    await waitRide(() => {
      const s = window.__ride.state('před výstupem');
      return s.readyF && s.canExit && !s.uiOpen && !s.fading && Math.abs(s.speed) < 0.1;
    });
    // Ruční brzda zůstává stisknutá až do vyhodnocení jediného dotyku F.
    await hold('[data-touch="f"]', 80, 6);
    await waitRide(() => window.__ride.steps.some(s => s.step === 'tryExit'));
  });
  requireStep(await g(() => {
    const attempts = window.__ride.steps.filter(s => s.step === 'tryExit');
    const [exit] = attempts;
    return attempts.length === 1 && exit.readyF && exit.canExit && Math.abs(exit.speed) < 0.1
      && exit.accepted && window.game.player.mode === 'foot' && !window.game.vehicles.current;
  }), 'vystoupení tlačítkem F');
}

async function rest() {
  // telefon
  await tap('[data-touch="phone"]');
  await until(() => window.game.phone.open && !document.querySelector('[data-touch="close"]').classList.contains('hidden'));
  check(await g(() => window.game.phone.open), 'telefon tlačítkem 📱');
  check(await g(() => !document.querySelector('[data-touch="close"]').classList.contains('hidden')), 'tlačítko ✕ při otevřeném telefonu');
  await page.screenshot({ path: `${out}/touch-04-phone.png` });
  await tap('[data-touch="close"]');
  await until(() => !window.game.phone.open);
  check(await g(() => !window.game.phone.open), 'zavření telefonu ✕');

  // mapa
  await tap('[data-touch="map"]');
  await until(() => window.game.maps.bigOpen && document.querySelector('#touch')?.dataset.ctx === 'ui');
  check(await g(() => window.game.maps.bigOpen), 'mapa tlačítkem 🗺️');
  // CI testuje sestavenou hru: ověřujeme zobrazenou českou nápovědu, ne import ze /src.
  const legend = await page.locator('#bigmap-legend').textContent();
  check(/Ťuknutí = cíl · tažení = posun · dva prsty = změna měřítka/.test(legend), 'legenda nabízí dotyková gesta');
  const [mx, cy] = await center('#bigmap-canvas'), my = cy + 105;
  const pan = await g(() => window.game.maps.pan.x);
  await touch('touchStart', 1, mx, my);
  await touch('touchMove', 1, mx + 32, my);
  await touch('touchEnd', 1, mx + 32, my);
  check(await g(p => window.game.maps.pan.x < p && !window.game.maps.waypoint, pan), 'tažení posune mapu bez nastavení cíle');
  const zoom = await g(() => window.game.maps.zoom);
  await touch('touchStart', 1, mx - 35, my);
  await touch('touchStart', 2, mx + 35, my);
  await touch('touchMove', 2, mx + 95, my);
  await touch('touchEnd', 2, mx + 95, my);
  await touch('touchEnd', 1, mx - 35, my);
  check(await g(z => window.game.maps.zoom > z * 1.5 && !window.game.maps.waypoint, zoom), 'roztažení přiblíží mapu bez nastavení cíle');
  await touch('touchStart', 1, mx, my); await touch('touchEnd', 1, mx, my);
  check(await g(() => !!window.game.maps.waypoint), 'ťuknutí po gestu nastaví cíl');
  // Tentýž kosočtverec i výplň, ale u cíle výletu/taxi musí přibýt tmavý znak.
  check(await g(([x, y]) => {
    const m = window.game.maps, c = document.getElementById('bigmap-canvas'), r = c.getBoundingClientRect();
    const cx = Math.round((x - r.left) * c.width / r.width), cy = Math.round((y - r.top) * c.height / r.height);
    const ink = () => c.getContext('2d').getImageData(cx - 3, cy - 5, 6, 10).data
      .filter((v, i) => i % 4 === 0 && v < 90).length;
    const before = ink();
    m.setMissionPoint('touch-test', { ...m.waypoint }); m.drawBig();
    return ink() > before;
  }, [mx, my]), 'mise přidá dovnitř značky znak, nezmění jen barvu');
  await touch('touchStart', 1, mx, my); await touch('touchEnd', 1, mx, my);
  check(await g(() => {
    const m = window.game.maps;
    const kept = m.waypoint === m.missionPoint && !!m.missionPoint;
    m.setMissionPoint('touch-test', null);
    return kept && m.waypoint === null;
  }), 'druhé ťuknutí zruší jen osobní cíl, ne cíl mise');
  await page.tap('#bigmap [data-map="close"]');
  await until(() => !window.game.maps.bigOpen);
  check(await g(() => !window.game.maps.bigOpen), 'zavření mapy ✕');

  // fotopas dotykem (zlatá cesta): 📷 zapne foťák, nápověda bez kláves, ⏸ ukazuje ✕; další 📷 vyfotí orloj, ✕ foťák zavře
  // Původní místo bylo za věží. Postav se před jižní stěnu a namiř na horní ciferník.
  await g(({ pos: [x, z, y], stand: [sx, sz] }) => {
    const gm = window.game, yaw = Math.atan2(x - sx, z - sz);
    gm.player.spawn(sx, sz, yaw);
    gm.rig.yaw = yaw;
    gm.rig.pitch = -Math.atan2(y - gm.player.pos.y - gm.rig.height, Math.hypot(x - sx, z - sz));
    gm.rig.target.copy(gm.player.pos);
    gm.rig.snap();
  }, await placedOrloj(page));
  await waitForSim(page, 0.3, 15000 * T);
  // nápověda visí 3,5 s skutečného času; se SwiftShaderem ji čtení z DOM nemusí stihnout, proto ji zachytí obal notify
  await g(() => { const h = window.game.hud, n = h.notify.bind(h); window.__notes = []; h.notify = (text, ...r) => { window.__notes.push(text); return n(text, ...r); }; });
  // skrytému tlačítku pointerup nepřijde
  await g(() => document.querySelector('[data-touch="jump"]').classList.add('down'));
  await tap('[data-touch="camera"]');
  await until(() => window.game.photo.cameraMode && document.querySelector('[data-touch="pause"]').textContent === '✕');
  const camUi = await g(() => ({
    on: window.game.photo.cameraMode,
    pause: document.querySelector('[data-touch="pause"]').textContent,
    hint: window.__notes.find((s) => s.includes('📷') || s.includes('Esc')) ?? '',
    // úkol „Vyfoť orloj“ hlášku nahrazuje
    task: !!document.querySelector('#first-start[data-step=photo]:not([hidden])'),
  }));
  check(camUi.on && camUi.pause === '✕' && camUi.hint.includes('📷') === !camUi.task && !camUi.hint.includes('Esc'), `foťák tlačítkem 📷: ⏸ → ${camUi.pause}, nápověda „${camUi.hint}“`);
  const shown = () => g(() => [...document.querySelectorAll('#touch button')].filter(b => b.checkVisibility()).map(b => b.dataset.touch).sort().join());
  check(await shown() === 'pause,shutter', `při focení zůstane jen spoušť a zavření: ${await shown()}`);
  await tap('[data-touch="shutter"]');
  await until(() => window.game.photo.taken.has('orloj'));
  check(await g(() => window.game.photo.taken.has('orloj')), 'fotka orloje spouští 📷');
  await tap('[data-touch="pause"]');
  await until(() => !window.game.photo.cameraMode && document.querySelector('[data-touch="pause"]').textContent === '⏸');
  const camOff = await g(() => ({ cam: window.game.photo.cameraMode, paused: window.game.paused, pause: document.querySelector('[data-touch="pause"]').textContent }));
  check(!camOff.cam && !camOff.paused && camOff.pause === '⏸', `✕ zavře foťák bez pauzy (pak zase ⏸): ${JSON.stringify(camOff)}`);

  check(await g(() => !document.querySelector('#touch .down')), 'po focení nezůstane žádné tlačítko stisknuté');
  check((await shown()).includes('jump') && !(await shown()).includes('shutter'), `po zavření foťáku se tlačítka vrátí: ${await shown()}`);

  // nápověda v telefonu popisuje dotykové ovládání
  await tap('[data-touch="phone"]');
  await until(() => window.game.phone.open);
  await page.locator('#phone [data-a="help"]').evaluate(button => button.click());
  await until(() => window.game.phone.view.a === 'help');
  const help = await g(() => document.getElementById('phone')?.textContent ?? '');
  check(help.includes('joystick') && !help.includes('WASD'), 'nápověda v telefonu pro dotyk (joystick, bez WASD)');
  await tap('[data-touch="close"]');
  await until(() => !window.game.phone.open);

  // řidič tramvaje: Plyn, Brzda, Nouzová brzda, E a F (konec směny) bez joysticku
  await g(() => { const gm = window.game; gm.tramDriver.start(gm.tramDriver.lines()[0], 0); });
  await until(() => window.game.tramDriver.active && !document.querySelector('[data-touch="emergency"]').classList.contains('hidden'));
  const tramUi = await g(() => ['gas', 'brake', 'emergency', 'e', 'f'].filter((id) => document.querySelector(`[data-touch="${id}"]`).classList.contains('hidden')));
  check(tramUi.length === 0, `řidič tramvaje: tlačítka Plyn, Brzda, Nouzová brzda, E, F${tramUi.length ? ' (chybí ' + tramUi.join(', ') + ')' : ''}`);
  await page.screenshot({ path: `${out}/touch-05-tram.png` });
  await until(() => document.querySelector('[data-touch="f"]').classList.contains('ready'));
  await tap('[data-touch="f"]');
  await until(() => !window.game.tramDriver.active);
  check(await g(() => !window.game.tramDriver.active && window.game.player.mode === 'foot'), 'konec směny tlačítkem F');
  // shrnutí směny: tlačítko bez odkazu na Esc, zavře se ťuknutím
  const closeLabel = await g(() => [...document.querySelectorAll('#dialog button')].map((b) => b.textContent).at(-1) ?? '');
  check(!!closeLabel && !closeLabel.includes('Esc'), `shrnutí směny: tlačítko „${closeLabel}“`);
  await page.tap('#dialog button:last-of-type').catch(() => {});
  await until(() => !window.game.hud.dialogOpen);

  // letadlo: plyn + a joystick (klopení)
  await g(() => { const gm = window.game; const v = gm.vehicles.vehicles.find((v) => v.kind === 'plane'); gm.player.spawn(v.pos.x + 3, v.pos.z); gm.vehicles.enter(v); });
  await until(() => !document.querySelector('[data-touch="thrUp"]').classList.contains('hidden'));
  check(await g(() => !document.querySelector('[data-touch="thrUp"]').classList.contains('hidden')), 'ovládání letadla (Plyn +/−)');
  const [tx, ty] = await center('[data-touch="thrUp"]');
  await touch('touchStart', 6, tx, ty);
  await page.waitForFunction(() => (window.game.vehicles.current?.throttle ?? 0) > 0.2, null, { timeout: 10_000 * T, polling: 100 }).catch(() => {});
  await touch('touchEnd', 6, tx, ty);
  const thr = await g(() => window.game.vehicles.current?.throttle ?? 0);
  check(thr > 0.2, `plyn letadla: ${thr.toFixed(2)}`);
  await page.screenshot({ path: `${out}/touch-05-plane.png` });

  await tap('[data-touch="flaps"]');
  await until(() => window.game.vehicles.current.flaps === 1);
  check(await g(() => window.game.vehicles.current.flaps === 1), 'vysunutí klapek');
  for (const [id, code] of [['rudderL', 'KeyQ'], ['rudderR', 'KeyE']]) {
    const [x, y] = await center(`[data-touch="${id}"]`);
    await touch('touchStart', 4, x, y);
    check(await g(c => window.game.input.isDown(c), code), 'držení směrovky: ' + id);
    await touch('touchEnd', 4, x, y);
    check(await g(c => !window.game.input.isDown(c), code), 'uvolnění směrovky: ' + id);
  }
  const ground = await g(() => {
    const v = window.game.vehicles.current, y = v.pos.y;
    v.pos.y += 150; v.airborne = true; return y;
  });
  await tap('[data-touch="gear"]');
  await until(() => !window.game.vehicles.current.gearDown);
  check(await g(() => !window.game.vehicles.current.gearDown), 'zasunutí podvozku ve vzduchu');
  // bez nabídky zmizí ve vzduchu F, ale ostatní tlačítka musí na výšku i na šířku zůstat, kde byla na zemi
  const places = () => g(() => ['thrUp', 'flaps', 'gear', 'rudderL', 'rudderR'].map(id => {
    const r = document.querySelector(`[data-touch="${id}"]`).getBoundingClientRect();
    return `${id} ${Math.round(r.x)},${Math.round(r.y)}`;
  }).join('; '));
  const fly = async airborne => {
    await g(([a, y]) => { const v = window.game.vehicles.current; v.gearDown = true; v.airborne = a; v.pos.y = a ? y + 150 : y; v.vel.set(0, 0, 0); }, [airborne, ground]);
    await until(a => window.game.offerKeys.f !== a && document.querySelector('[data-touch="f"]').classList.contains('unoffered') === a, airborne);
  };
  // cíl cesty a všechny údaje naráz: nejplnější HUD v letadle
  await g(() => { const gm = window.game, p = gm.vehicles.current.pos; gm.settings.hudFull = true; gm.setWaypoint({ x: p.x + 3000, y: p.y, z: p.z, label: 'Terminál (vstup z odbavovací plochy)' }); });
  const overlapping = () => g(() => {
    const seen = ['#nav-panel', '#flight-hud', '#hud-vitals', '#mini-frame', '.touch-top'].flatMap(sel => {
      const el = document.querySelector(sel);
      if (!el?.checkVisibility({ visibilityProperty: true })) return [];
      const r = el.getBoundingClientRect();
      return r.width && r.height ? [[sel, r]] : [];
    });
    return seen.flatMap(([a, r], i) => seen.slice(i + 1).filter(([, s]) => r.left < s.right && s.left < r.right && r.top < s.bottom && s.top < r.bottom).map(([b]) => `${a}×${b}`)).join(' ');
  });
  for (const size of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 915, height: 412 }]) {
    await page.setViewportSize(size);
    await fly(false);
    const onGround = await places();
    await fly(true);
    const inAir = await places();
    check(inAir === onGround, `tlačítka letadla se po vzletu neposunou (${size.width}×${size.height}): ${onGround} → ${inAir}`);
    if (size.width < size.height) {
      // oznámení cíl na chvíli nahradí; měří se klidný stav
      await until(() => !document.querySelector('#hud-notify > .notify'));
      const seen = () => g(() => ['#nav-panel', '#flight-hud', '#hud-money', '#mini-frame', '.touch-top', '#hud-wanted-mini']
        .filter(sel => { const el = document.querySelector(sel); return el?.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().height > 0; }).join());
      // na nízkém telefonu peníze ustoupí, jinak musí být vidět; bez toho by měření překryvu prošlo naprázdno
      const expected = ['#nav-panel', '#flight-hud', ...size.height > 700 ? ['#hud-money'] : [], '#mini-frame', '.touch-top'].join();
      await until(e => !document.querySelector('#hud-notify > .notify') && document.querySelector('#nav-panel')?.checkVisibility({ visibilityProperty: true }) && !!e, expected);
      const shown = await seen();
      check(shown === expected, `letadlo na výšku ${size.width}×${size.height}: vidět ${shown}`);
      const hits = await overlapping();
      check(!hits, `letadlo na výšku ${size.width}×${size.height}: cíl, přístroje, údaje, mapa a tlačítka se nepřekrývají${hits ? ' – ' + hits : ''}`);
      if (size.height <= 700) {
        // jen ukazatel: skutečné pátrání by hráče z letadla vysadilo
        await g(() => window.game.hud.setWanted({ level: 2, watched: false }));
        // oznámení o pátrání tečky na chvíli překryje: nejdřív ho počkat, pak nechat zmizet
        await until(() => document.querySelector('#hud-notify > .notify'));
        await until(() => !document.querySelector('#hud-notify > .notify') && document.querySelector('#hud-wanted-mini')?.checkVisibility({ visibilityProperty: true }));
        check((await seen()).includes('#hud-wanted-mini') && !(await overlapping()), `letadlo na výšku ${size.width}×${size.height}: tečky pátrání zůstanou mimo přístroje`);
        await g(() => window.game.hud.setWanted({ level: 0, watched: false }));
      }
      await page.screenshot({ path: `${out}/touch-05-plane-${size.width}.png` });
    }
  }
  await g(() => { window.game.settings.hudFull = false; window.game.setWaypoint(null); });
  await g(y => { const v = window.game.vehicles.current; v.gearDown = true; v.airborne = false; v.pos.y = y; }, ground);

  // pauza tlačítkem ⏸ (z letadla na zemi)
  await g(() => { const gm = window.game; const v = gm.vehicles.current; v.throttle = 0; v.vel.set(0, 0, 0); gm.hud.notify('Rada k letadlu', 'bad', 60_000, 'vehicle-hint'); });
  const hint = () => g(() => document.querySelector('#hud-notify').textContent.includes('Rada k letadlu'));
  await until(() => document.querySelector('#hud-notify').textContent.includes('Rada k letadlu'));
  const hintShown = await hint();
  await g(() => { window.game.vehicles.tryExit(); });
  await until(() => window.game.player.mode === 'foot');
  check(hintShown && !(await hint()), `po vystoupení hned zmizí rada k vozidlu (předtím vidět: ${hintShown})`);
  // počkat na pěší rozložení tlačítek (📷 a 👁️ posunou ⏸)
  await until(() => window.game.player.mode === 'foot' && !document.querySelector('[data-touch="view"]').classList.contains('hidden'));
  // v letadle na nízkém telefonu skryté peníze, jízdenka a energie se po vystoupení hned vrátí
  await page.setViewportSize({ width: 320, height: 568 });
  await g(() => { window.game.settings.hudFull = true; });
  const back = () => g(() => ['#hud-money', '#hud-ticket', '#hud-energy-row'].filter(sel => document.querySelector(sel)?.checkVisibility({ visibilityProperty: true })).length);
  await until(() => ['#hud-money', '#hud-ticket', '#hud-energy-row'].every(sel => document.querySelector(sel)?.checkVisibility({ visibilityProperty: true })));
  check(await back() === 3, `po vystoupení z letadla se vrátí peníze, jízdenka a energie: ${await back()}/3`);
  await g(() => { window.game.settings.hudFull = false; });
  await page.setViewportSize({ width: 915, height: 412 });
  await tap('[data-touch="pause"]');
  await until(() => window.game.paused);
  check(await g(() => window.game.paused), 'pauza tlačítkem ⏸');
  await page.tap('#pause [data-act="settings"]');
  await page.waitForFunction(() => window.game.settingsMenu.open, null, { timeout: 15000 * T });
  await page.screenshot({ path: `${out}/touch-06-settings.png` });
  await page.tap('#settings [data-act="close"]');
  check(await g(() => document.querySelector('#touch')?.classList.contains('hidden') || document.querySelector('[data-touch="close"]').classList.contains('hidden')), 'při pauze a nastavení není společný křížek');
  await page.tap('#pause [data-act="resume"]');
  await until(() => !window.game.paused);
  check(await g(() => !window.game.paused), 'pokračování');

  const metroClear = async (label) => {
    await g(() => {
      const gm = window.game;
      if (!gm.economy.hasValidTicket()) gm.economy.buyTicket('24h');
      const st = gm.transit.metroStations.find(s => s.name === 'Můstek');
      gm.metro.openMenu(st);
    });
    await until(() => window.game.hud.dialogOpen);
    // Křížek odkryje až TouchControls.update v dalším snímku po otevření dialogu.
    const ready = await until(() => {
      const close = document.querySelector('[data-touch="close"]');
      if (!close?.checkVisibility({ visibilityProperty: true })) return false;
      const r = close.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    if (!ready) throw new Error(`${label}: křížek metra se včas nezobrazil`);
    const hit = await g(() => {
      const box = (el) => {
        if (!el) return null;
        const range = document.createRange();
        range.selectNodeContents(el);
        const r = range.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      };
      const overlaps = (a, b) => !!(a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top);
      const r = document.querySelector('[data-touch="close"]').getBoundingClientRect();
      const close = { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height };
      const heading = box(document.querySelector('#dialog h2'));
      const ticketNode = [...document.querySelector('#dialog').childNodes].flatMap(n => n.nodeType === 3 ? [n] : [...n.childNodes]).find(n => /jízdenka|ticket/i.test(n.textContent ?? ''));
      const ticket = ticketNode ? box(ticketNode.parentElement) : box([...document.querySelectorAll('#dialog *')].find(el => /Jízdenka platí|ticket is valid/i.test(el.textContent ?? '') && el.children.length === 0));
      return { close, titleHit: overlaps(close, heading), ticketHit: overlaps(close, ticket), ticketFound: !!ticket, sizeOk: close.w >= 44 && close.h >= 44 };
    });
    check(hit.sizeOk, `${label}: křížek aspoň 44×44 (${hit.close.w}×${hit.close.h})`);
    check(!hit.titleHit, `${label}: křížek se neprotíná s nadpisem`);
    check(hit.ticketFound && !hit.ticketHit, `${label}: křížek se neprotíná s řádkem jízdenky`);
    await tap('[data-touch="close"]');
    await until(() => !window.game.hud.dialogOpen);
  };
  await metroClear('výchozí výřez');
  await page.setViewportSize({ width: 360, height: 740 });
  await metroClear('360×740');
  await page.setViewportSize({ width: 740, height: 360 });
  await metroClear('740×360');

  const closeHits = () => g(() => {
    const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      let left = r.left, right = r.right, top = r.top, bottom = r.bottom;
      for (let p = el.parentElement; p; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
          const c = p.getBoundingClientRect();
          left = Math.max(left, c.left); right = Math.min(right, c.right);
          top = Math.max(top, c.top); bottom = Math.min(bottom, c.bottom);
        }
      }
      return { left, right, top, bottom };
    };
    const close = document.querySelector('[data-touch="close"]').getBoundingClientRect();
    return [...document.querySelectorAll('#dialog button, #dialog a, #phone button, #phone a')]
      .filter(el => el.checkVisibility() && overlaps(close, visible(el)))
      .map(el => (el.textContent ?? '').trim().slice(0, 40));
  });
  const scrollBox = (sel, where) => g(({ sel, where }) => {
    const el = document.querySelector(sel);
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    el.scrollTop = where === 'end' ? max : Math.round(max / 2);
    window.__uiSettle = null; // Porovnat až dva snímky po posunu.
    return { top: el.scrollTop, max };
  }, { sel, where });
  const waitUiSettled = (panelSel) => page.waitForFunction((panelSel) => {
    const panel = document.querySelector(panelSel);
    if (!panel || panel.classList.contains('hidden')) {
      window.__uiSettle = null;
      return false;
    }
    const running = (panel.getAnimations?.({ subtree: true }) ?? [])
      .some(a => a.playState === 'running' || a.playState === 'pending');
    if (running) {
      window.__uiSettle = null;
      return false;
    }
    const close = document.querySelector('[data-touch="close"]');
    if (!close || close.classList.contains('hidden')) {
      window.__uiSettle = null;
      return false;
    }
    const r = close.getBoundingClientRect();
    if (r.width < 44 || r.height < 44) {
      window.__uiSettle = null;
      return false;
    }
    const key = [r.left, r.top, r.right, r.bottom].map(n => n.toFixed(1)).join('|');
    const prev = window.__uiSettle;
    window.__uiSettle = key;
    return prev === key;
  }, panelSel, { polling: 'raf', timeout: 15_000 * T });

  await tap('[data-touch="phone"]');
  await until(() => window.game.phone.open);
  await waitUiSettled('#phone:not(.hidden)');
  for (const where of ['mid', 'end']) {
    const sc = await scrollBox('#phone .phone-body', where);
    await waitUiSettled('#phone:not(.hidden)');
    const hits = await closeHits();
    check(sc.max > 20 && sc.top > 0, `telefon 740×360 obsah se posunul ${where} (${sc.top}/${sc.max})`);
    check(hits.length === 0, `telefon 740×360 odrolován ${where}: křížek mimo aplikace (${hits.join(', ') || 'nic'}, scroll ${sc.top}/${sc.max})`);
  }
  await tap('[data-touch="close"]');
  await until(() => !window.game.phone.open);

  await g(() => {
    const gm = window.game;
    if (!gm.economy.hasValidTicket()) gm.economy.buyTicket('24h');
    gm.metro.openMenu(gm.transit.metroStations.find(s => s.name === 'Můstek'));
  });
  await until(() => window.game.hud.dialogOpen);
  await waitUiSettled('#dialog:not(.hidden)');
  const metroChrome = (label) => g((label) => {
    const dialog = document.querySelector('#dialog');
    const wrap = dialog.querySelector('.dialog-scroll');
    const input = dialog.querySelector('.metro-picker input');
    const closeBtn = dialog.querySelector('.metro-picker > button.secondary');
    const cross = document.querySelector('[data-touch="close"]');
    const box = dialog.getBoundingClientRect();
    const r = input.getBoundingClientRect();
    const c = cross.getBoundingClientRect();
    const list = dialog.querySelector('.metro-stations').getBoundingClientRect();
    return {
      label,
      searchTop: r.top,
      searchVisible: r.top >= box.top - 1 && r.bottom <= box.bottom + 1 && r.height > 20,
      wrapTop: wrap.scrollTop,
      closeHidden: !closeBtn || getComputedStyle(closeBtn).display === 'none',
      crossVisible: !cross.classList.contains('hidden') && c.width >= 44 && c.height >= 44
        && c.top >= 0 && c.bottom <= innerHeight + 1 && c.left >= 0 && c.right <= innerWidth + 1,
      listH: list.height,
    };
  }, label);
  const searchBefore = await metroChrome('před posunem');
  check(searchBefore.searchVisible && searchBefore.wrapTop === 0 && searchBefore.closeHidden && searchBefore.crossVisible && searchBefore.listH >= 40,
    `metro 740×360 před posunem: hledání, křížek a seznam (${JSON.stringify(searchBefore)})`);
  for (const where of ['mid', 'end']) {
    const sc = await scrollBox('#dialog .metro-stations', where);
    await waitUiSettled('#dialog:not(.hidden)');
    const hits = await closeHits();
    const search = await metroChrome(where);
    check(sc.max > 20 && sc.top > 0, `metro 740×360 seznam se posunul ${where} (${sc.top}/${sc.max})`);
    check(search.searchVisible && Math.abs(search.searchTop - searchBefore.searchTop) < 2, `metro 740×360 hledání zůstalo na místě a celé vidět (${search.searchTop})`);
    check(search.wrapTop === 0 && search.closeHidden && search.crossVisible, `metro 740×360 odrolováno ${where}: obal stojí, křížek vidět (${JSON.stringify(search)})`);
    check(hits.length === 0, `metro 740×360 odrolováno ${where}: křížek mimo volby (${hits.join(', ') || 'nic'})`);
  }
  await g(() => document.querySelector('#dialog .metro-stations .metro-destination')?.focus());
  const afterFocus = await metroChrome('po fokusu');
  check(afterFocus.wrapTop === 0 && afterFocus.searchVisible && Math.abs(afterFocus.searchTop - searchBefore.searchTop) < 2,
    `metro 740×360 fokus stanice neposune obal (${JSON.stringify(afterFocus)})`);
  const choice = await g(() => {
    const close = document.querySelector('[data-touch="close"]').getBoundingClientRect();
    const buttons = [...document.querySelectorAll('#dialog .metro-destination')].filter(b => {
      const r = b.getBoundingClientRect();
      const list = document.querySelector('#dialog .metro-stations').getBoundingClientRect();
      return b.checkVisibility() && r.bottom > list.top + 4 && r.top < list.bottom - 4;
    });
    const top = Math.min(...buttons.map(b => b.getBoundingClientRect().top));
    const right = buttons.filter(b => Math.abs(b.getBoundingClientRect().top - top) < 8)
      .sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right)[0];
    const r = right.getBoundingClientRect();
    const list = document.querySelector('#dialog .metro-stations').getBoundingClientRect();
    const y = (Math.max(r.top, list.top) + Math.min(r.bottom, list.bottom)) / 2;
    const strong = right.querySelector('strong');
    const name = strong
      ? [...strong.childNodes].filter(n => n.nodeType !== 1 || !n.classList.contains('opt-key')).map(n => n.textContent ?? '').join('').trim()
      : (right.textContent ?? '').trim();
    return { name, x: r.right - 16, y };
  });
  await page.touchscreen.tap(choice.x, choice.y);
  await until(() => !!window.game.metro.scene);
  const rode = await g(() => ({ scene: !!window.game.metro.scene, dialog: window.game.hud.dialogOpen, to: window.game.metro['ride']?.to?.name }));
  check(rode.scene && !rode.dialog && rode.to === choice.name, `metro 740×360: klepnutí zahájilo jízdu do „${choice.name}“ (${JSON.stringify(rode)})`);

  await g(() => {
    const gm = window.game;
    const st = gm.transit.metroStations.find(s => s.name === 'Muzeum');
    gm.maps.waypoint = { x: st.x, z: st.z, get label() { return st.name; } };
    gm.metro.openMenu(gm.transit.metroStations.find(s => s.name === 'Můstek'));
  });
  await until(() => window.game.hud.dialogOpen);
  await waitUiSettled('#dialog:not(.hidden)');
  const withTarget = await g(() => {
    const dialog = document.querySelector('#dialog');
    const box = dialog.getBoundingClientRect();
    const input = dialog.querySelector('.metro-picker input').getBoundingClientRect();
    const closeBtn = dialog.querySelector('.metro-picker > button.secondary');
    const heading = [...dialog.querySelectorAll('.metro-picker > h3')].find(h => /Nejblíž cíli na mapě|Closest to your map destination/.test(h.textContent ?? ''));
    const row = heading?.nextElementSibling;
    const targetName = row?.querySelector('strong')
      ? [...row.querySelector('strong').childNodes].filter(n => n.nodeType !== 1 || !n.classList.contains('opt-key')).map(n => n.textContent ?? '').join('').trim()
      : (row?.textContent ?? '').trim();
    const hr = heading?.getBoundingClientRect();
    const rr = row?.getBoundingClientRect();
    const list = dialog.querySelector('.metro-stations').getBoundingClientRect();
    const inside = (r) => !!r && r.top >= box.top - 1 && r.bottom <= box.bottom + 1 && r.height > 12;
    return {
      search: inside(input),
      closeHidden: !closeBtn || getComputedStyle(closeBtn).display === 'none',
      target: !!heading && inside(hr) && inside(rr) && targetName === 'Muzeum',
      wrapTop: dialog.querySelector('.dialog-scroll').scrollTop,
      listH: list.height,
    };
  });
  check(withTarget.search && withTarget.closeHidden && withTarget.target && withTarget.wrapTop === 0 && withTarget.listH >= 40,
    `metro 740×360 s cílem: hledání i cíl vidět, spodní Zavřít skryté (${JSON.stringify(withTarget)})`);
  const targetSearchTop = await g(() => document.querySelector('#dialog .metro-picker input').getBoundingClientRect().top);
  const targetScroll = await scrollBox('#dialog .metro-stations', 'end');
  await waitUiSettled('#dialog:not(.hidden)');
  const targetAfter = await g(() => {
    const dialog = document.querySelector('#dialog');
    const box = dialog.getBoundingClientRect();
    const input = dialog.querySelector('.metro-picker input').getBoundingClientRect();
    return {
      top: input.top,
      search: input.top >= box.top - 1 && input.bottom <= box.bottom + 1,
      wrapTop: dialog.querySelector('.dialog-scroll').scrollTop,
    };
  });
  check(targetScroll.max > 20 && targetScroll.top > 0, `metro 740×360 s cílem: seznam se posunul (${targetScroll.top}/${targetScroll.max})`);
  check(targetAfter.search && Math.abs(targetAfter.top - targetSearchTop) < 2 && targetAfter.wrapTop === 0,
    `metro 740×360 s cílem: hledání zůstalo na místě (${JSON.stringify(targetAfter)})`);
  await tap('[data-touch="close"]');
  await until(() => !window.game.hud.dialogOpen);

  await g(() => window.game.hud.dialog('Obchod', 'Zboží', [{ label: 'Koupit', action() {} }]));
  await until(() => window.game.hud.dialogOpen);
  await waitUiSettled('#dialog:not(.hidden)');
  const focusPad = await g(() => {
    const btn = document.querySelector('#dialog .opts button');
    btn.focus();
    const r = btn.getBoundingClientRect();
    const box = document.querySelector('#dialog .dialog-scroll').getBoundingClientRect();
    return { left: r.left - box.left, right: box.right - r.right, top: r.top - box.top };
  });
  check(focusPad.left >= 6 && focusPad.right >= 6, `volba v dialogu má místo na rámeček fokusu (${JSON.stringify(focusPad)})`);
  await tap('[data-touch="close"]');
  await until(() => !window.game.hud.dialogOpen);
  await page.setViewportSize({ width: 915, height: 412 });
}

// Krátký test používá úplně stejnou jízdu i vstupy jako celý průchod.
export async function runTouch(checkExit) {
  try {
    await start();
    try {
      await traceRide();
      await ride();
      if (checkExit) await checkExit(page);
    } catch (e) {
      await saveRide(e).catch(err => console.error('Chyba diagnostiky:', err.message));
      throw e;
    }
    await saveRide();
    if (!checkExit) await rest();
  } catch (e) {
    check(false, 'výjimka: ' + e.message);
    await page.screenshot({ path: `${out}/touch-error.png` }).catch(() => {});
  }

  check(errors.length === 0, errors.length ? 'chyby v konzoli:\n  ' + errors.slice(0, 20).join('\n  ') : 'bez chyb v konzoli');
  await browser.close();
  process.exitCode = failed ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await runTouch();
