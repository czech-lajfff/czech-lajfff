// Kampa: čerstvý sníh → následující odpoledne → hod a odpověď → noc → obleva.
// A/B: GAME_URL=<větev/main> PW_GL=mesa xvfb-run -a node tests/dev/winter-park.mjs --shots=<adresář> [--baseline]
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';

const baseline = process.argv.includes('--baseline');
const shots = process.argv.find((arg) => arg.startsWith('--shots='))?.slice(8);
const b = await launchBrowser({ longRun: true });
const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const ev = (fn, a) => page.evaluate(fn, a);
const settle = (n) => ev((n) => game.waitSim(n), n);
const stats = () => ev(() => ({ ...game.winterPark.stats }));
const where = toLocal(50.08372, 14.40735);
const views = [
  ['koule', -993, 411.5, 1.34, 0.075],
  ['snehulak', -959.58, 382.01, -2.278, 0.12],
];
async function place(x, z, yaw, pitch = 0.06) {
  await ev(([x, z, yaw, pitch]) => {
    game.player.spawn(x, z, yaw);
    game.rig.firstPerson = true;
    game.rig.yaw = yaw;
    game.rig.pitch = pitch;
    game.rig.target.copy(game.player.pos);
    game.rig.snap();
  }, [x, z, yaw, pitch]);
  await page.waitForFunction(([x, z]) => window.game?.world.isAreaLoaded(x, z, 450) &&
    game.world.stats.farMs > 0 && game.world.pendingApply === 0 && game.world.lodPending === 0, [x, z], { timeout: 60_000 * T });
}

try {
  await fixClock(page, [2027, 1, 15]);
  await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5173/').href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page);
  await page.waitForFunction(() => window.game?.started, null, { timeout: 60_000 * T });
  await ev(() => {
    game.time.setDate(2027, 1, 15); game.time.seconds = 20 * 3600;
    game.time.paused = true;
  });
  await settle(0.7);
  await ev(() => {
    const h = game.city.absHour;
    game.city.weather.restore({ seed: 323, segs: [h - 8, 0, -2, h + 40, 0, -2], wet: 0, snowCover: 0 }, h, h);
    game.city.weather.force('snow', 72);
  });
  await place(...where, -0.07);
  await settle(1.2);
  if (!baseline) {
    const s = await stats();
    assert.equal(s.snowmen, 0, 'za prvního večerního sněžení ještě nejsou sněhuláci');
    assert.equal(s.groups, 0, 'v noci se nekouluje');
  }

  // Nejdřív posun času mimo park, pak příchod; místa do 30 m se nemění před očima hráče.
  await place(where[0] + 230, where[1] + 120, 0);
  await ev(() => game.time.advance(17 * 3600));
  await settle(0.8);
  await place(...where, -0.07);
  await settle(1.2);
  if (shots) {
    mkdirSync(shots, { recursive: true });
    await ev(() => {
      document.querySelectorAll('#hud, #minimap, .hud').forEach((el) => { el.style.visibility = 'hidden'; });
      game.city.weather.particleDensity = 0; // ve srovnání nezakrývají předmět záběru náhodné vločky
    });
    for (const [label, ...cam] of views) {
      await place(...cam);
      await settle(0.9);
      if (!baseline && label === 'koule') {
        // Statický záběr uprostřed odhodu, ne v pauze mezi dvěma hody.
        await ev(async () => {
          const w = game.winterPark;
          const { STATE } = await import("/src/people/rig.ts");
          for (let i = 0; i < 96; i++) {
            if (w.participants.some((p) => p.state === STATE.THROW) && w.stats.active) {
              window.resumeWinterShot = () => { delete w.update; };
              w.update = () => {};
              break;
            }
            await game.waitSim(0.10);
          }
        });
      }
      await page.screenshot({ path: `${shots}/${baseline ? 'main' : 'vetev'}-${label}.png`, timeout: 30_000 * T });
      await ev(() => { window.resumeWinterShot?.(); delete window.resumeWinterShot; });
      console.log(label, 'hlavní průchod:', await ev(() => {
        const r = game.renderer.info.render;
        return { calls: r.calls, tris: r.triangles };
      }));
    }
    await place(...where, -0.07);
    await settle(1);
  }

  if (!baseline) {
    const day = await stats();
    const sites = await ev(() => ({
      men: game.winterPark.snowmen,
      cover: game.city.weather.snowCover, temp: game.city.weather.temp,
    }));
    console.log('den:', day, { cover: sites.cover, temp: sites.temp });
    assert(day.snowmen > 0 && day.snowmen <= 16, 'sněhuláci až po noci, v omezeném počtu');
    assert(day.groups >= 1 && day.groups <= 2, 'nejvýš dvě skupinky');
    const throwFrom = await ev(() => {
      const w = game.winterPark;
      // Stoupnout před hráče, ne na cestu, a mířit na jeho hruď.
      for (const p of w.participants) for (let i = 0; i < 12; i++) {
        const yaw = i * Math.PI / 6, x = p.x - Math.sin(yaw) * 5, z = p.z - Math.cos(yaw) * 5;
        if (w.lawn(x, z, 0.2) == null) continue;
        const y = game.terrain.heightAt(x, z);
        const delta = y + 1.36 - p.y - p.look.height * 0.71;
        if (Math.abs(delta) < 1.5) return [x, z, yaw, Math.asin(delta / 5)];
      }
      throw new Error('není místo k bezpečnému hodu');
    });
    await place(...throwFrom);
    await settle(0.4);
    const funds = await ev(() => game.economy.money);
    assert(await ev(() => game.winterPark.showPrompt), 'klávesa J se nabízí venku pěšky u skupinky');
    assert.equal(await ev(() => {
      const { input, winterPark } = game;
      const saved = input.bindings;
      try {
        input.bindings = { ...saved, KeyH: 'KeyJ' };
        return winterPark.showPrompt;
      } finally { input.bindings = saved; }
    }), false, 'J přidělené klaksonu se nenabízí pro hod');
    assert.equal(await ev(() => {
      const { input, winterPark } = game;
      const saved = input.bindings;
      try {
        input.bindings = { ...saved, KeyH: 'KeyJ', KeyJ: 'KeyH' };
        return winterPark.showPrompt && winterPark.throwKey;
      } finally { input.bindings = saved; }
    }), 'KeyH', 'po výměně s klaksonem nápověda pro hod ukáže H');
    const inVehicle = await ev(() => {
      const g = game, mode = g.player.mode;
      g.player.mode = 'vehicle';
      g.input.press('KeyJ');
      g.winterPark.update(0, true, true);
      const result = { prompt: g.winterPark.showPrompt, throws: g.winterPark.stats.playerThrows };
      g.input.endFrame();
      g.player.mode = mode;
      return result;
    });
    assert.deepEqual(inVehicle, { prompt: false, throws: 0 }, 'J a nápověda ve vozidle nic nespouštějí');
    await page.keyboard.press('j');
    await settle(0.15);
    const inAir = await stats();
    assert(inAir.active > 0 && inAir.playerThrows === 1, 'J vypustí kouli do sdílené dávky');
    await settle(4.5);
    const exchange = await stats();
    assert(exchange.playerHits === 1 && exchange.replies === 1 && exchange.hits >= 2, 'zásah a jediný přátelský hod zpátky');
    assert.equal(await ev(() => game.economy.money), funds, 'bez pokuty nebo odměny za zásah');
    console.log('po hodu:', exchange);
    const nearby = await ev(() => game.winterPark.participants.filter((p) =>
      Math.hypot(p.x - game.player.pos.x, p.z - game.player.pos.z) < 30).map((p) => p.id));
    assert(nearby.length > 0, 'hráč stojí u skupinky');

    await ev(() => { game.time.seconds = 22 * 3600; });
    await settle(1.4);
    await page.keyboard.press('j');
    await settle(0.2);
    const night = await stats();
    assert.equal(night.playerThrows, exchange.playerThrows, 'ani u skupinky nelze házet za tmy');
    assert(await ev((ids) => !game.winterPark.showPrompt &&
      ids.every((id) => game.winterPark.participants.some((p) => p.id === id)), nearby),
    'po setmění nejsou hody ani nápověda, blízká skupinka nezmizí');
    assert(night.groups === 0 && night.active === 0 && night.snowmen > 0, 'noc bez koulování, sněhuláci zůstávají');

    const near = sites.men[0];
    await place(near.site.x + 2.5, near.site.z, 0);
    await settle(0.7);
    await ev(() => { game.time.setDate(2027, 4, 10); game.city.weather.force('clear', 72); });
    await settle(4.2); // neskočit přes oblevu ještě se srážkami z předchozího počasí
    await ev(() => game.time.advance(15 * 3600));
    await settle(1.5);
    const thaw = await ev((seed) => ({
      cover: game.city.weather.snowCover,
      stillNear: game.winterPark.snowmen.find((m) => m.site.seed === seed)?.tier,
    }), near.site.seed);
    assert(thaw.cover < 0.07 && thaw.stillNear === near.tier, 'při oblevě sněhulák nemizí přímo před hráčem');
    await place(near.site.x + 88, near.site.z, 0);
    await settle(1.2);
    assert.equal((await stats()).snowmen, 0, 'po odstupu už rozmrzlé sněhuláky nekreslíme');
    // Skutečný přechod do interiéru za denního světla: J ani jeho nápověda do interiéru nepatří.
    await ev(() => {
      const { x, z } = game.player.pos;
      game.time.seconds = 13 * 3600;
      game.city.weather.force('snow', 72);
      return game.interiors.enter('pub', 'Test', x, z, 7);
    });
    await page.waitForFunction(() => !!game.interiors.scene && !game.fading, null, { timeout: 60_000 * T });
    await page.keyboard.press('j');
    await settle(0.3);
    assert.equal((await stats()).playerThrows, exchange.playerThrows, 'uvnitř nelze házet');
    assert.equal(await ev(() => game.winterPark.showPrompt), false);
    console.log('noc, obleva a zákazy interakce: OK');
  }
  assert.deepEqual(errors, [], 'bez chyb v konzoli');
  console.log('bez chyb v konzoli');
} finally {
  await b.close();
}
