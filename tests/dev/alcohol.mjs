// Počítadlo skutečného času posouvá výhradně test, ne simulace.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
const main = Boolean(process.env.ALCOHOL_MAIN_SHOT);
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    const Real = Date;
    const offset = Date.UTC(2026, 5, 15, 11) - Real.now();
    window.Date = class extends Real {
      constructor(...args) { if (args.length) super(...args); else super(Real.now() + offset + Number(sessionStorage.skew || 0)); }
      static now() { return Real.now() + offset + Number(sessionStorage.skew || 0); }
    };
  });
  const boot = async () => {
    await startGame(page, { buttonTimeout: 240000 });
    await page.waitForFunction(() => window.game.started);
    await page.evaluate(([x,z]) => {
      const g = window.game;
      g.time.setDate(2026,6,15); g.time.seconds = 13*3600; g.city.weather.force('clear',999,true);
      g.player.spawn(x,z,1.48); g.rig.yaw = 1.48; g.rig.pitch = -.1;
      g.rig.target.copy(g.player.pos); g.rig.snap();
    }, toLocal(50.08745,14.42095));
  };
  await page.goto(new URL('?quality=low',process.env.GAME_URL ?? 'http://localhost:5174/').href);
  await checkRenderer(page); await boot();
  if (!main) {
    const money = await page.evaluate(() => window.game.economy.money);
    // Akce nákupu patří k právě otevřené scéně; sestavená, ale nenavštívená
    // hospoda musí nákup odmítnout. Vstup i výstup proto proběhnou ve hře.
    await page.evaluate(() => {
      const g = window.game, p = g.player.pos;
      g.interiors.enter('pub', 'Hospoda', p.x, p.z, 1);
    });
    await page.waitForFunction(() => window.game.interiors.current?.type === 'pub' && !window.game.fading);
    await page.evaluate(() => {
      const counter = window.game.interiors.spots.find(s => s.label() === 'Objednat u výčepu');
      if (!counter) throw Error('Chybí výčep otevřené hospody');
      window.openBar = counter.action;
    });
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => window.openBar());
      // Odemčení myši je asynchronní; dialog nezavíráme ve stejném JS kroku.
      await page.waitForFunction(() => !window.game.input.locked);
      await page.locator('#dialog button').first().click();
    }
    await page.evaluate(() => { void window.game.interiors.exit(); });
    await page.waitForFunction(() => window.game.outdoors && !window.game.fading);
    await page.evaluate(() => {
      const g = window.game;
      g.rig.yaw = 1.48; g.rig.pitch = -.1; g.rig.target.copy(g.player.pos); g.rig.snap();
      sessionStorage.skew = 45 * 60000; g.tickEnergy();
    });
    assert.equal(await page.evaluate(() => window.game.economy.money), money - 3*65);
    assert.match(await page.locator('#hud-notify').innerText(), /Alkohol ovlivňuje rovnováhu/);
    const level = await page.evaluate(() => window.game.player.drunk);
    assert.ok(level > .95 && level < .97, 'Tři nákupy: ' + level);
    await page.waitForFunction(() => document.querySelector('#app.alcohol-blur') && Math.abs(window.game.camera.matrix.elements[1]) > .001);
    await page.waitForFunction(() => document.querySelector('#hud-alcohol').textContent.includes('0,96'));
  }
  await waitForSim(page, .6, Math.max(30_000, (.6) * 6000));
  await page.locator('#hud-notify').evaluate(el => { el.style.visibility = 'hidden'; });
  mkdirSync('test-results/alcohol', { recursive: true });
  await page.screenshot({ path: 'test-results/alcohol/' + (main ? 'main' : 'opilost') + '.jpg' });
  if (!main) {
    await page.evaluate(() => { window.game.settings.reducedMotion = true; });
    await page.waitForFunction(() => {
      const g = window.game;
      // Světová složka Y pravé osy kamery je bez náklonu nulová.
      return !document.querySelector('#app.alcohol-blur')
        && Math.abs(g.camera.matrix.elements[1]) < 1e-6
        && g.camera.fov === g.settings.fov;
    });
    await page.evaluate(() => { window.game.settings.reducedMotion = false; });
    await page.waitForSelector('#app.alcohol-blur');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => {
      const g = window.game;
      // Světová složka Y pravé osy kamery je bez náklonu nulová.
      return !document.querySelector('#app.alcohol-blur')
        && Math.abs(g.camera.matrix.elements[1]) < 1e-6
        && g.camera.fov === g.settings.fov;
    });
    const before = await page.evaluate(() => {
      const g = window.game;
      // Stejný vstup po jeden krok: i při omezení pohybu je motorická odezva pomalejší.
      const level = g.player.drunk, p = g.player;
      const walk = strength => {
        p.drunk = strength; p.vel.set(0,0,0); p.onGround = true;
        p.update(.05, 0); return Math.hypot(p.vel.x, p.vel.z);
      };
      g.input.setVirtual('KeyW', 1);
      const soberWalk = walk(0), impairedWalk = walk(level);
      g.input.setVirtual('KeyW', 0);
      if (!(impairedWalk > 0 && impairedWalk < soberWalk)) throw Error('Odezva chůze se nezpozdila');
      const bike = g.vehicles.vehicles.find(v => v.kind === 'ebike');
      g.player.spawn(bike.pos.x + 2, bike.pos.z); g.vehicles.enter(bike);
      if (g.vehicles.current) throw Error('Opilá postava nasedla na kolo');
      p.drunk = 0; g.vehicles.enter(bike);
      if (g.vehicles.current !== bike) throw Error('Postava nenasedla na kolo');
      const steer = strength => {
        p.drunk = strength; bike.steerAngle = 0;
        g.vehicles.drive(bike, .05); return Math.abs(bike.steerAngle);
      };
      g.input.setVirtual('KeyA', 1);
      const soberSteer = steer(0), impairedSteer = steer(level);
      g.input.setVirtual('KeyA', 0);
      if (!(impairedSteer > 0 && impairedSteer < soberSteer)) throw Error('Odezva řízení kola se nezpozdila');
      sessionStorage.skew = 105 * 60000; g.tickEnergy(); g.save();
      return g.constructor.loadSave().alcohol;
    });
    assert.ok(before.level > .83 && before.level < .85, 'Před návratem: ' + before.level);
    await page.reload();
    await page.evaluate(() => { sessionStorage.skew = 165 * 60000; });
    await boot();
    // Hodina odbourá 0,125 ‰. Hodiny testu začínají s každým načtením znovu, přesná doba proto závisí na rychlosti stroje.
    const after = await page.evaluate(() => ({ at: Date.now(), level: window.game.player.drunk }));
    const hours = (after.at - before.at) / 3600000;
    assert.ok(hours > .9 && hours < 1.1, 'Doba návratu v hodinách: ' + hours);
    assert.ok(Math.abs(after.level - (before.level - hours * .125)) < .002, `Po návratu: ${JSON.stringify({ before, after })}`);
  }
  assert.deepEqual(errors, []);
  console.log('Kontrola opilosti prošla bez chyb v konzoli.');
} finally { await browser.close(); }
