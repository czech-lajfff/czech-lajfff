// Počáteční bod letu je přípravek (nevzletáme od parkoviště); F/E a dolet volají skutečný herní řadič.
// --shots=adresář uloží dvojici pevných záběrů; --baseline zopakuje jen záběry na main.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const baseline = process.argv.includes('--baseline');
const touch = process.argv.includes('--touch');
const out = process.argv.find(s => s.startsWith('--shots='))?.slice(8);
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
url.searchParams.set('quality', 'medium');
if (!baseline && !out) url.searchParams.set('weather', 'real');
if (!baseline) url.searchParams.set('mode', 'sports');
if (touch) url.searchParams.set('touch', '1');
const clear = JSON.parse(readFileSync(new URL('../fixtures/weather/clear.json', import.meta.url), 'utf8'));
const browser = await launchBrowser({ longRun: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const act = (key) => touch ? page.locator(`[data-touch="${key}"]`).click() : page.keyboard.press({ e: 'u', f: 'j' }[key]);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await fixClock(page, [2026, 6, 15]);
const target = toLocal(50.0979, 14.4175);

try {
  await page.route(/api\.open-meteo\.com/, route => route.fulfill({ json: clear, headers: { 'access-control-allow-origin': '*' } }));
  await page.goto(url.href);
  await checkRenderer(page);
  if (baseline) await startGame(page, { buttonTimeout: 240_000 });
  await page.waitForFunction(() => window.game?.started, null, { timeout: 240_000 });
  await page.evaluate(([x, z]) => {
    const g = window.game;
    g.player.spawn(x, z);
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, target);
  await page.waitForFunction(([x, z]) => {
    const w = window.game.world;
    return w.stats.farMs > 0 && w.isAreaLoaded(x, z, 650) && w.pendingApply === 0 && w.lodPending === 0;
  }, target, { timeout: 60_000 * T });
  if (out) {
    mkdirSync(out, { recursive: true });
    await page.evaluate(([x, z]) => {
      const g = window.game, veh = g.vehicles, jump = veh.skydive;
      g.city.weather.force('clear', 48, true);
      g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
      for (const id of ['hud', 'minimap']) { const el = document.getElementById(id); if (el) el.style.visibility = 'hidden'; }
      const plane = veh.vehicles.find(v => v.kind === 'plane');
      // Letoun na main místo skokana; táž poloha, kamera a prostředí v obou případech.
      g.player.mode = 'vehicle';
      g.player.setVisible(false);
      if (jump) {
        jump.begin({ x, y: g.player.pos.y + 170, z, vx: 0, vy: 0, vz: 33, heading: 0.3 });
        jump.update = () => {};
        plane.model.root.visible = false;
      } else {
        plane.setDetailed(false);
        plane.model.root.rotation.set(0, 0.3, 0);
        plane.model.root.visible = true;
        veh.update = () => {};
      }
      window.fixedJumpShot = (open) => {
        const y = g.terrain.heightAt(x, z) + (open ? 96 : 160);
        if (jump) {
          Object.assign(jump.state, { x, y, z, vx: 0, vy: open ? -5 : -26, vz: open ? 11 : 9, openFor: open ? 1 : -1 });
          jump.sync(1, 0);
          plane.model.root.visible = false;
        } else {
          g.player.pos.set(x, y, z);
          plane.pos.copy(g.player.pos);
          plane.model.root.position.copy(plane.pos);
        }
        g.rig.update = () => {
          g.camera.position.set(x + 10, y + 5.3, z + 15);
          g.camera.lookAt(x, y + (open ? 1.8 : 0.4), z);
        };
        // Mění se pouze póza a výška, řadič i vozidlo jsou po dobu komponování záběru zmrazené.
        veh.update = () => {};
      };
    }, target);
    for (const open of [false, true]) {
      await page.evaluate(open => window.fixedJumpShot(open), open);
      await waitForSim(page, 1.0, Math.max(30_000, (1.0) * 6000));
      const name = open ? 'vrchlik' : 'pad';
      await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 90 });
      const budget = await page.evaluate(() => {
        const g = window.game, r = g.renderer;
        const render = () => {
          r.render(g.scene, g.camera);
          return [r.info.render.calls, r.info.render.triangles];
        };
        const before = render(), mesh = g.scene.getObjectByName('parachute');
        if (!mesh?.visible) return { before };
        mesh.visible = false;
        const bare = render();
        mesh.visible = true;
        return { before, delta: before.map((n, k) => n - bare[k]) };
      });
      console.log(name, budget);
      if (!baseline) assert.equal(budget.delta?.[0], 1, 'celá výbava tandemu v jednom volání');
    }
  } else {
    // Stav přípravku letadla drží výšku i rychlost, až F odpojí skutečné řízení letadla.
    await page.evaluate(async ({ target: [x, z], clear }) => {
      const g = window.game, veh = g.vehicles, d = veh.skydive, w = g.city.weather;
      const { pointInRing } = await import('/src/core/util.ts');
      const { parseOpenMeteo } = await import('/src/city/realWeather.ts');
      const plane = veh.vehicles.find(v => v.kind === 'plane');
      window.jumpTest = {
        launch(back, heading = 0) {
          veh.enter(plane);
          plane.pos.set(x - Math.sin(heading) * back, g.terrain.heightAt(x, z) + 182, z - Math.cos(heading) * back);
          plane.vel.set(Math.sin(heading) * 33, 0, Math.cos(heading) * 33);
          plane.heading = heading;
          plane.quat.setFromAxisAngle({ x: 0, y: 1, z: 0 }, heading);
          plane.airborne = true;
          veh.fly = () => {};
        },
        weather(code, wind, gust) {
          const now = Date.now() / 1000;
          const values = { weather_code: code, wind_speed_10m: wind, wind_gusts_10m: gust, wind_direction_10m: 270,
            rain: 0, showers: 0, cloud_cover: 0 };
          const hourly = { ...clear.hourly, time: [now - 3600, now + 3600], temperature_2m: [20, 20] };
          for (const [k, v] of Object.entries(values)) hourly[k] = [v, v];
          g.city.feed.data = parseOpenMeteo({ hourly }, now);
          g.city.update(1 / 60, false);
          return [w.kind, w.windSpeed, w.gustSpeed, veh.wind.z];
        },
        step(seconds) {
          for (let k = 0; k < seconds * 60 && d.active; k++) { g.offers = []; d.update(1 / 60, veh.wind); }
        },
        state: () => ({ ...d.state }),
        open() {
          const offers = g.offers;
          const e = offers.find(o => o.key === 'KeyE' && o.label.match(/padák|parachute/));
          if (!e) throw Error('E není v nabídce otevření');
          e.action();
        },
      };
      // Zóna do 20 m: podklad je suchý a bez kolizí v herních datech.
      for (let i = 0; i < 12; i++) {
        const px = x + 20 * Math.sin(i * Math.PI / 6), pz = z + 20 * Math.cos(i * Math.PI / 6);
        const at = g.collision.groundAt(px, pz);
        const wall = g.collision.resolve(px, pz, 1, at.y).hit, building = d.inBuilding(px, at.y + 1, pz);
        const square = g.world.tilesNear(px, pz, 1).some(t =>
          t.data.areas.some(a => a.k === 'square' && pointInRing(px, pz, a.p) && !a.holes?.some(h => pointInRing(px, pz, h))));
        if (!square) throw Error(`Bod ${i} není na ploše pláně`);
        if (at.water || wall || building) throw Error(`Letenský terč není volný (bod ${i}, voda ${at.water}, zeď ${wall}, budova ${building})`);
      }
    }, { target, clear });
    if (!touch) await page.evaluate(() => {
      const g = window.game;
      g.setSettings({ ...g.settings, bindings: { ...g.settings.bindings, KeyE: 'KeyU', KeyF: 'KeyJ' } });
    });
    const blocks = await page.evaluate(() => {
      const g = window.game, j = window.jumpTest;
      j.launch(310);
      const results = [];
      for (const [code, wind, gust] of [[95, 0, 0], [0, 11, 12], [0, 8, 15]]) {
        const data = j.weather(code, wind, gust);
        g.vehicles.tryExit();
        results.push([data.slice(0, 3), !!g.vehicles.current && !g.vehicles.skydive.active]);
      }
      j.weather(0, 0, 0);
      return results;
    });
    assert.deepEqual(blocks, [[['thunder', 0, 0], true], [['wind', 11, 12], true], [['wind', 8, 15], true]]);
    await act('f');
    await page.waitForFunction(() => window.game.player.mode === 'skydive', null, { timeout: 5000 * T });
    const tandem = await page.evaluate(([x, z]) => {
      const g = window.game, test = window.jumpTest;
      const inherited = test.state().vz;
      test.step(4);
      const open = test.state().openFor;
      test.step(48);
      return { inherited, open, onFoot: g.player.mode === 'foot', err: Math.hypot(g.player.pos.x - x, g.player.pos.z - z), ...g.vehicles.skydive.progress };
    }, target);
    assert.ok(tandem.inherited > 20 && tandem.open > 0 && tandem.tandemDone && tandem.onFoot && tandem.err <= 20, JSON.stringify(tandem));
    assert.equal(tandem.best, null);
    console.log('Tandem v bezvětří:', tandem);
    const drift = await page.evaluate(() => {
      const g = window.game, j = window.jumpTest, veh = g.vehicles;
      const result = [];
      for (const wind of [0, 8]) {
        const data = j.weather(0, wind, wind);
        j.launch(350);
        veh.tryExit();
        j.step(1);
        j.open();
        j.step(5);
        result.push({ x: j.state().x, open: j.state().openFor, wind: data[3] });
        g.input.press('KeyF'); g.resolveInteractions(); g.input.endFrame();
        if (veh.skydive.active || veh.skydive.progress.best !== null) throw Error('Zrušený seskok zanechal stav');
      }
      return { shift: result[1].x - result[0].x, result };
    });
    assert.ok(drift.result.every(r => r.open > 4) && drift.shift > 30, JSON.stringify(drift));
    console.log('Stejné vstupy, snos ze vzorku 8 m/s:', drift);
    await page.evaluate(() => { const j = window.jumpTest; j.weather(0, 0, 0); j.launch(335); });
    await act('f');
    await page.waitForFunction(() => window.game.player.mode === 'skydive', null, { timeout: 5000 * T });
    const inputs = await page.evaluate(() => {
      const g = window.game, j = window.jumpTest;
      j.step(0.7);
      const a = j.state();
      g.input.setVirtual('KeyD', 1); g.input.setVirtual('KeyW', 1);
      j.step(0.25);
      g.input.setVirtual('KeyD', 0); g.input.setVirtual('KeyW', 0);
      return [a, j.state()];
    });
    assert.ok(inputs[1].heading < inputs[0].heading - 0.25 && inputs[1].vx < inputs[0].vx, 'D zatáčí vpravo ve směru letu');
    await act('e');
    await page.waitForFunction(() => window.jumpTest.state().openFor >= 0, null, { timeout: 5000 * T });
    const solo = await page.evaluate(() => {
      const g = window.game, j = window.jumpTest, d = g.vehicles.skydive;
      j.step(2);
      const a = j.state();
      g.input.setVirtual('KeyS', 1); j.step(2); g.input.setVirtual('KeyS', 0);
      const b = j.state();
      g.save();
      const midair = JSON.parse(localStorage.getItem('prague-life-sports-save'));
      // Vrátit se k přímé dráze z kalibrovaného přípravku a dokončit skutečný neasistovaný pokus.
      g.input.press('KeyF'); g.resolveInteractions(); g.input.endFrame();
      j.launch(373);
      g.vehicles.tryExit();
      j.step(2);
      j.open();
      j.step(55);
      const saved = g.save();
      const p = JSON.parse(localStorage.getItem('prague-life-sports-save'));
      return { a, b, midair, saved, progress: d.progress, stored: p.skydive, pos: p.pos, ground: g.player.mode === 'foot' && g.player.onGround,
        active: d.active, visible: g.scene.getObjectByName('parachute')?.visible };
    });
    assert.ok(Math.hypot(solo.a.vx, solo.a.vz) > Math.hypot(solo.b.vx, solo.b.vz) + 3);
    assert.equal(solo.midair.skydive.best, null);
    assert.ok(solo.midair.height < solo.b.y - 20, 'save při seskoku má poslední bezpečnou výšku');
    assert.ok(solo.ground && !solo.active && !solo.visible && solo.saved && solo.progress.best !== null, JSON.stringify(solo));
    assert.ok(solo.progress.best <= 20, JSON.stringify(solo));
    assert.deepEqual(solo.stored, solo.progress);
    console.log('Sólo, brzdy a uložení:', solo.progress);
    await page.reload();
    await page.waitForFunction(() => window.game?.started, null, { timeout: 240_000 });
    assert.deepEqual(await page.evaluate(() => window.game.vehicles.skydive.progress), solo.stored);
    assert.equal(await page.evaluate(() => window.game.player.mode), 'foot');
    url.searchParams.set('mode', 'real-life');
    await page.goto(url.href);
    await page.waitForFunction(() => window.game?.started, null, { timeout: 240_000 });
    const blocked = await page.evaluate(([[x, z], stored]) => {
      const g = window.game, veh = g.vehicles, jump = veh.skydive;
      const separate = { ...jump.progress }; // Sporty mají od #1244 vlastní uložení, do Real life se výsledek nepřenáší
      jump.load(stored);
      const plane = veh.vehicles.find(v => v.kind === 'plane');
      plane.paid = true; // přípravek letu, ne test startovného
      veh.enter(plane);
      plane.pos.set(x, g.terrain.heightAt(x, z) + 180, z);
      plane.airborne = true;
      g.offers = [];
      jump.offer(plane.pos.x, plane.pos.y, plane.pos.z, () => veh.tryExit());
      const offered = g.offers.some(o => o.key === 'KeyF');
      veh.tryExit();
      return { offered, jumping: jump.active, seated: veh.current === plane, progress: jump.progress, separate };
    }, [target, solo.stored]);
    assert.deepEqual(blocked, { offered: false, jumping: false, seated: true, progress: solo.stored, separate: { tandemDone: false, best: null } });
    console.log('Real life mode nenabízí Letnou ani s uloženým tandemem.');
  }
  assert.deepEqual(errors, []);
  console.log('✓ Bez chyb v konzoli');
} finally { await browser.close(); }
