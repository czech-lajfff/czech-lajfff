// Stejná kamera u stanoviště na obou větvích; --main pořídí pouze původní pohled.
// Jízdní úseky zkracujeme přemístěním vozu, nikoliv změnou stavu MissionRunneru.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { installEms } from './lib/ems-run.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const main = process.argv.includes('--main');
const dir = process.env.EMS_SHOT_DIR ?? 'test-results/zachranka';
mkdirSync(dir, { recursive: true });
const b = await launchBrowser({ longRun: true });
try {
  const page = await b.newPage({ viewport: { width: 960, height: 540 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text());
    else if (m.type() === 'log' && m.text().startsWith('ems-test:')) console.log(m.text());
  });
  page.on('pageerror', e => errors.push(e.message));
  await fixClock(page, [2026, 6, 15]);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174');
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await clearWeather(page);
  await page.evaluate(([x, z]) => {
    const g = window.game;
    g.time.paused = true; g.time.seconds = 13 * 3600;
    g.player.spawn(x + 7, z + 6);
    g.rig.update = () => {
      const y = g.collision.groundAt(x, z, Infinity).y;
      g.camera.position.set(x + 7, y + 3, z + 6);
      g.camera.lookAt(x, y + 1, z);
    };
  }, toLocal(50.09168, 14.36332));
  await page.waitForFunction(() => {
    const g = window.game, p = g.player.pos;
    return !g.world.missingAround(p.x, p.z).missing && !g.world.lodPending && !g.terrain.uploading;
  }, null, { timeout: 120000 });
  await waitForSim(page, 0.7, Math.max(30_000, (0.7) * 6000));
  const counts = await page.evaluate(() => {
    const g = window.game, r = g.renderer, auto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.render(g.scene, g.camera);
    const { calls, triangles } = r.info.render;
    r.shadowMap.autoUpdate = auto;
    return { calls, triangles };
  });
  console.log('Stanoviště (hlavní průchod):', counts);
  if (main) await page.screenshot({ path: dir + '/pred.jpg' });
  if (!main) {
    await page.evaluate(() => {
      const g = window.game;
      if (g.paused) g.setPaused(false);
      delete g.rig.update;
    });
    await installEms(page);
    const view = (kind) => page.evaluate(async kind => {
      const g = window.game, c = g.ambulance.call, p = kind === 'patient' ? c.places.patient : c.places.desk;
      // Směr s nejdelším volným výhledem, aby záběr nezakrylo auto ani dům.
      const { collision } = g, y0 = collision.groundAt(p.x, p.z, Infinity).y;
      const free = a => collision.rayDistance(p.x, p.z, p.x + 5 * Math.sin(a), p.z + 5 * Math.cos(a), y0 + 0.9);
      const h = [0.9, 2.2, -0.9, -2.2, 0, Math.PI].map(d => c.ambulance.heading + d).reduce((a, b) => free(b) > free(a) + 0.2 ? b : a);
      g.rig.update = () => {
        const y = g.collision.groundAt(p.x, p.z, Infinity).y;
        g.camera.position.set(p.x + 4.5 * Math.sin(h), y + 2.2, p.z + 4.5 * Math.cos(h));
        g.camera.lookAt(p.x, y + 0.6, p.z);
      };
      await g.waitSim(0.8);
      const r = g.renderer, auto = r.shadowMap.autoUpdate;
      r.shadowMap.autoUpdate = false; r.render(g.scene, g.camera);
      const { calls, triangles } = r.info.render;
      r.shadowMap.autoUpdate = auto;
      return { calls, triangles };
    }, kind);
    const free = () => page.evaluate(() => { delete window.game.rig.update; });
    const only = process.env.EMS_ONLY; // jen jeden výjezd: den, misto nebo noc
    const seen = [], kinds = new Set(), streets = new Set();
    // Tři výjezdy: převoz ve dne, ošetření na místě a převoz v noci; každý na jiné ulici.
    for (const [name, transport, first, hour, wrong] of [['den', true, 1, 13, false], ['misto', false, 1, 13, true], ['noc', true, 100, 23, false]].filter(([name]) => !only || only === name)) {
      const before = await page.evaluate(async ([hour, transport, first, wrong]) => {
        const g = window.game;
        g.time.seconds = hour * 3600;
        window.ems.wrong = wrong;
        return window.ems.accept(await window.ems.find(transport, first)).then(s => ({ ...s, money: g.economy.money, pay: g.missions.ratings.ambulance?.pay ?? 0,
          completed: g.missions.ratings.ambulance?.completed ?? 0 }));
      }, [hour, transport, first, wrong]);
      assert.equal(before.transport, transport);
      kinds.add(before.kind); streets.add(before.street);
      console.log('Výzva', name, before.kind, before.street, before.transport ? 'převoz' : 'na místě');
      await waitForSim(page, 0.5, 30_000);
      const route = await page.evaluate(() => Math.round(window.game.roads.nav?.route?.length ?? 0));
      assert.ok(route > 50, 'Sanitka k místu výzvy nedostala trasu');
      console.log('Trasa k výzvě (m):', route);
      const steps = await page.evaluate(() => window.ems.until('check'));
      assert.deepEqual(await page.evaluate(() => ['ems-patient', 'ems-colleague', 'ems-stretcher'].filter(n => !window.game.scene.getObjectByName(n))), [],
        'Na místě chybí pacient, kolega nebo nosítka');
      assert.equal(await page.evaluate(() => window.game.scene.getObjectByName('ems-stretcher').visible), false, 'Nosítka stojí u pacienta dřív, než je posádka přiveze');
      await waitForSim(page, 0.2, 30_000);
      assert.deepEqual(await page.evaluate(() => window.game.roads.traffic.incidentList.map(i => i.owner + ' ' + i.blocks)), ['ems lane'], 'Auta nevědí o odstavené sanitce');
      const beside = await page.evaluate(() => {
        const g = window.game, p = g.ambulance.call.places.patient;
        const near = Math.min(99, ...g.parking.slotsNear(p.x, p.z, 30).map(s => Math.hypot(s.x - p.x, s.z - p.z)));
        return +near.toFixed(1);
      });
      console.log('Nejbližší zaparkované auto (m):', beside);
      // Klek u vyšetření a zrušení při puštění klávesy.
      const kneel = await page.evaluate(async () => {
        const g = window.game, p = g.ambulance.call.places.patient;
        g.player.spawn(p.x + 1.2, p.z, -Math.PI / 2); await g.waitSim(0.3);
        const stand = g.player.avatar.bones[0].position.y;
        g.offerInteraction({ key: 'KeyE', dist: 0, label: 'chodec', action: () => {} });
        g.resolveInteractions();
        const offered = g.offerKeys.e;
        g.input.setVirtual('KeyE', 1); await g.waitSim(1);
        return { offered, duty: g.player.avatar.duty, stand, down: g.player.avatar.bones[0].position.y, progress: g.missions.current.progress,
          nav: !document.getElementById('nav-panel').classList.contains('hidden') };
      });
      assert.ok(kneel.down < kneel.stand - 0.1 && kneel.progress > 0, 'Hráč u pacienta nepoklekl: ' + JSON.stringify(kneel));
      assert.equal(kneel.duty, 'ems', 'Hráč ve službě nemá oděv záchranáře');
      assert.equal(kneel.offered, false, 'U pacienta se na E nabízí i něco jiného než práce');
      assert.equal(kneel.nav, false, 'Navigace u pacienta zůstala vidět');
      const counts = await view('patient');
      await page.screenshot({ path: `${dir}/${name}-vysetreni.jpg` });
      if (process.env.PW_BROWSER !== 'firefox') assert.ok(counts.calls <= 150 && counts.triangles <= 400000, 'Scéna pacienta překročila rozpočet: ' + JSON.stringify(counts));
      console.log('Vyšetření (hlavní průchod):', counts);
      assert.equal(await page.evaluate(async () => {
        window.game.input.setVirtual('KeyE', 0); await window.game.waitSim(0.2); return window.game.missions.current.progress;
      }), 0, 'Puštění akce nezrušilo vyšetření');
      if (before.transport) {
        steps.push(...await page.evaluate(() => window.ems.until('lift')));
        // Kolega jde k zádi sanitky a veze nosítka; do té doby se překládat nedá.
        const fetched = await page.evaluate(async () => {
          const g = window.game, scene = g.ambulance.scene, p = g.ambulance.call.places.patient;
          const early = scene.bedReady, bed = g.scene.getObjectByName('ems-stretcher');
          for (let i = 0; i < 400 && !bed.visible; i++) await g.waitSim(0.1);
          const from = Math.hypot(bed.position.x - p.x, bed.position.z - p.z);
          await g.waitSim(0.8);
          return { early, visible: bed.visible, from: +from.toFixed(1) };
        });
        assert.ok(!fetched.early && fetched.visible && fetched.from > 1.5, 'Nosítka nepřijela ze sanitky: ' + JSON.stringify(fetched));
        await view('patient');
        await page.screenshot({ path: `${dir}/${name}-pro-nositka.jpg` });
        await free();
        const crowd = await page.evaluate(() => {
          const g = window.game, p = g.ambulance.call.places.patient, d = g.peds.peds.map(q => Math.hypot(q.x - p.x, q.z - p.z));
          return { nearest: +Math.min(99, ...d).toFixed(1), watching: g.peds.peds.filter(q => q.sceneWatch?.until > 0).length };
        });
        console.log('Kolemjdoucí:', crowd);
        assert.ok(crowd.nearest > 3, 'Kolemjdoucí stojí u pacienta: ' + JSON.stringify(crowd));
        steps.push(...await page.evaluate(() => window.ems.until('push')));
        await page.evaluate(async () => { window.ems.stopPush = true; await window.ems.advance(); window.ems.stopPush = false; });
        await page.evaluate(() => {
          const g = window.game, p = g.ambulance.scene.bed, h = g.player.heading;
          g.rig.update = () => {
            const y = g.collision.groundAt(p.x, p.z, Infinity).y;
            g.camera.position.set(p.x + 4.2 * Math.cos(h), y + 2, p.z - 4.2 * Math.sin(h)); g.camera.lookAt(p.x, y + 0.8, p.z);
          };
          return g.waitSim(0.3);
        });
        await page.screenshot({ path: `${dir}/${name}-nositka.jpg` });
        steps.push(...await page.evaluate(() => window.ems.until('handover')));
        console.log('Vchod příjmu:', await page.evaluate(() => !!window.game.scene.getObjectByName('ems-entrance')));
        await view('desk');
        await page.screenshot({ path: `${dir}/${name}-predani.jpg` });
      }
      await free();
      steps.push(...await page.evaluate(() => window.ems.until()));
      const after = await page.evaluate(async () => {
        const g = window.game; await g.waitSim(0.3);
        const r = g.missions.ratings.ambulance;
        return { money: g.economy.money, pay: r.pay, completed: r.completed, point: g.maps.missionPoint, scene: !!g.scene.getObjectByName('ems-patient'), incidents: g.roads.traffic.incidentList.length, duty: g.player.avatar.duty };
      });
      assert.equal(after.completed, before.completed + 1, 'Výjezd se nezapsal do kariéry');
      assert.ok(after.money > before.money && after.money - before.money === after.pay - before.pay, 'Mzda neodpovídá záznamu');
      assert.deepEqual([after.point, after.scene, after.incidents, after.duty], [null, false, 0, null], 'Po výjezdu zůstal cíl, scéna, uzávěra nebo služební oděv');
      assert.equal(steps.includes('handover'), before.transport, steps.join(' '));
      seen.push(name);
    }
    assert.ok(only || streets.size >= 2, 'Výzvy vedou na stejné místo');
    console.log('Dokončené výjezdy:', seen.join(', '), [...kinds].join(', '));
    // Vystoupit daleko od pacienta nejde; limit výjezd uklidí bez mzdy; uložení nese jen stopu výjezdu.
    const snapshot = await page.evaluate(async () => {
      const g = window.game, ems = window.ems;
      const seed = await ems.find(true);
      await ems.accept(seed);
      await ems.until('check');
      const v = ems.vehicle, money = g.economy.money;
      if (!g.scene.getObjectByName('ems-patient')) throw Error('Chybí scéna před limitem');
      g.missions.update(g.missions.current.limit + 1);
      if (g.missions.current || g.maps.missionPoint || g.economy.money !== money || g.scene.getObjectByName('ems-patient')) throw Error('Výjezd se po limitu neuklidil');
      await ems.accept(await ems.find(true)); // z nového místa vede totéž semínko jinam, nebo nikam
      g.save();
      const saved = JSON.parse(localStorage.getItem('prague-life-save'));
      v.speed = 0; g.vehicles.tryExit(); await g.waitSim(0.2);
      if (g.missions.current || g.maps.missionPoint) throw Error('Výjezd po vystoupení mimo místo zásahu stále běží');
      return saved;
    });
    assert.equal(snapshot.v, await page.evaluate(async () => (await import('/src/save/Save.ts')).SAVE_VERSION));
    assert.deepEqual(Object.keys(snapshot.jobs.interrupted).sort(), ['id', 'kind', 'step']);
    assert.equal(snapshot.jobs.interrupted.kind, 'ambulance');
    await page.addInitScript(s => localStorage.setItem('prague-life-save', JSON.stringify(s)), snapshot);
    await page.reload();
    await startGame(page, { buttonTimeout: 180000 });
    await page.waitForFunction(() => window.game.started);
    assert.deepEqual(await page.evaluate(() => {
      const g = window.game;
      return [g.player.mode, g.missions.current, g.maps.missionPoint, g.economy.money];
    }), ['foot', null, null, snapshot.money]);
  }
  assert.deepEqual(errors, []);
  console.log(main ? 'Původní stanoviště bez chyb.' : 'Převoz ve dne i v noci, ošetření na místě, nosítka, předání, limit, uložení a rozpočet bez chyb.');
} finally { await b.close(); }
