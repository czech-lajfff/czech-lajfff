// Skupina za průvodcem na Staroměstském náměstí: zepředu, z boku a v ohybu u radnice, sudý i lichý počet, výklad v půlkruhu a výprava z města.
// GAME_URL=… PW_GL=mesa xvfb-run -a node tests/dev/guide-group-shots.mjs [VÝSTUP] [--quality=ultra|medium] [--pocty=5,6] [--jen-chuze] [--jen-vyklad]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { checkQuality } from '../lib/quality.mjs';
import { waitForUltra } from './lib/ultra-ready.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const args = process.argv.slice(2), option = (name, or) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? or;
const out = args.find((a) => !a.startsWith('--')) ?? 'test-results/pruvodce', quality = option('quality', 'ultra');
const counts = option('pocty', '5,6').split(',').map(Number);
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(60_000 * T);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(new URL(`?quality=${quality}&lang=cs`, process.env.GAME_URL ?? 'http://localhost:5173/').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 300_000 });
  await checkQuality(page, quality);
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
    document.head.append(Object.assign(document.createElement('style'), { textContent: '#hud, #hud * { visibility: hidden !important; }' }));
    // šipky navigace na zemi do snímku nepatří
    g.scene.getObjectByName('nav-line')?.layers.set(31);
  });
  if (quality === 'ultra') await waitForUltra(page);
  console.log('Ultra připravena');
  // mezi snímky se nekreslí: Ultra na procesoru by chůzi zdržela na minuty
  await page.evaluate(() => { const v = window.game.view, draw = v.render; window.drawing = false; v.render = function (...a) { if (window.drawing) draw.apply(this, a); }; });
  const shot = (name) => page.screenshot({ path: `${out}/${quality}-${name}.jpg`, type: 'jpeg', quality: 91 });
  // cesta kolem radnice s ohybem v (−26,6; 45,8)
  const path = [[-9, 38], [-26.6, 45.8], [-31, 58]];
  const loaded = () => page.waitForFunction(() => {
    const g = window.game, p = g.player.pos, w = g.world;
    return w.isAreaLoaded(p.x, p.z, 400) && w.lodPending === 0 && w.pendingApply === 0 && !g.terrain.uploading;
  });
  /** Hráč jde vstupem jako člověk, `on` = bez zastavení k dalšímu bodu; `keep` = na konci se zmrazí simulace uprostřed kroku. Měří, zda nikdo nestojí ve zdi. */
  const lead = (x, z, keep = false, on = keep) => page.evaluate(async ({ x, z, keep, on }) => {
    const g = window.game, p = g.player.pos;
    let frames = 0, inWall = 0, narrow = 0;
    g.rig.follow = false;
    g.input.setVirtual('KeyW', 1);
    const from = g.simTime;
    try {
      while (Math.hypot(x - p.x, z - p.z) > 0.5) {
        if (!g.guide.active || g.simTime - from > 60) throw new Error(`Nedošel k ${x}, ${z}: ${p.x}, ${p.z}, ${g.guide.mission.failure}`);
        g.rig.yaw = Math.atan2(x - p.x, z - p.z);
        await new Promise(requestAnimationFrame);
        frames++; narrow += Number(g.guide.walk.narrow);
        inWall += Number(g.guide.group.list.some((a) => g.collision.resolve(a.x, a.z, 0.2, a.y).hit));
      }
      if (keep) g.renderer.setAnimationLoop(null);
    } finally { if (!on) g.input.setVirtual('KeyW', 0); }
    return { frames, inWall, narrow };
  }, { x, z, keep, on });
  const go = () => page.evaluate(() => { const g = window.game; g.clockDelta(); g.renderer.setAnimationLoop((t) => g.frame(t)); });
  /** kamera kolem středu skupiny: `side` a `ahead` v metrech vůči směru chůze */
  const camera = (side, ahead, height = 1.6, freeze = true) => page.evaluate(async ({ side, ahead, height, freeze }) => {
    const g = window.game, view = () => {
      const all = [...g.guide.group.list, g.player.pos], cx = all.reduce((a, p) => a + p.x, 0) / all.length, cz = all.reduce((a, p) => a + p.z, 0) / all.length;
      const dx = g.player.pos.x - cx, dz = g.player.pos.z - cz, d = Math.hypot(dx, dz) || 1, fx = dx / d, fz = dz / d, y = g.collision.groundAt(cx, cz).y;
      g.camera.position.set(cx + fx * ahead - fz * side, y + height, cz + fz * ahead + fx * side);
      g.camera.lookAt(cx, y + 1, cz);
    };
    g.rig.update = view;
    view();
    // zmrazený krok: pár vykreslení s téměř nulovým časem kvůli stínům a LOD z nové kamery
    window.drawing = true;
    if (!freeze) g.renderer.setAnimationLoop(null);
    for (let i = 0; i < 4; i++) { g.frame(performance.now(), 0.002); await new Promise(requestAnimationFrame); }
    window.drawing = false;
  }, { side, ahead, height, freeze });
  const state = () => page.evaluate(() => {
    const g = window.game, w = g.guide.walk, p = g.player.pos;
    return { uzko: w.narrow, vyklad: w.standing, lide: w.walkers.map((a) => ({ od: +Math.hypot(a.x - p.x, a.z - p.z).toFixed(2), rychlost: +a.speed.toFixed(2), stoji: !!a.stand })) };
  });
  const begin = (n, [x, z], [dx, dz]) => page.evaluate(async ({ n, x, z, dx, dz }) => {
      const g = window.game, job = g.guide, { GUIDE_STOPS } = await import('/src/missions/guideLogic.ts');
      if (job.active) job.end({ ...job.mission, state: 'failed', failure: 'cancelled' });
      job.onFoot = () => true; // kameru a hráče vede skript
      g.player.spawn(GUIDE_STOPS[0].x, GUIDE_STOPS[0].z, 0);
      job.start();
      if (!job.active) throw new Error('Prohlídka nezačala');
      // jiný počet lidí než v misi jen pro snímek
      job.group.clear();
      g.player.spawn(x, z, 0);
      g.input.mouseDX = 0;
      job.last = { x, z };
      // průvodce sem přišel rovně, skupina už jde za ním
      job.trail = Array.from({ length: 9 }, (_, i) => ({ x: x - dx * (8 - i) * 0.9, z: z - dz * (8 - i) * 0.9 }));
      const people = Array.from({ length: n }, (_, i) => ({ x: x - dx * (2 + (i >> 1) * 1.4) - dz * (i % 2 ? 0.36 : -0.36), z: z - dz * (2 + (i >> 1) * 1.4) + dx * (i % 2 ? 0.36 : -0.36) }));
      people.forEach((p, i) => job.group.spawn({ seed: 8087 + i * 67, origin: 'centre', x: p.x, z: p.z }));
      job.group.list.forEach((p, i) => { p.phase = (i * 2.4) % (Math.PI * 2); });
      job.walk.start(people, job.trail, people.map((_, i) => Math.round(8 - (2 + (i >> 1) * 1.4) / 0.9)));
    }, { n, x, z, dx, dz });
  /** největší prolnutí a shoda kroku dvojic v okamžiku snímku */
  const check = (n, name) => page.evaluate(({ n, name }) => {
    const l = window.game.guide.group.list, turn = Math.PI * 2;
    let closest = Infinity;
    for (let i = 0; i < l.length; i++) for (let j = 0; j < i; j++) closest = Math.min(closest, Math.hypot(l[i].x - l[j].x, l[i].z - l[j].z));
    const steps = []; for (let i = 0; i + 1 < l.length; i += 2) { const d = Math.abs(l[i].phase - l[i + 1].phase) % turn; steps.push(+Math.min(d, turn - d).toFixed(2)); }
    return `${n} ${name}: nejblíž ${closest.toFixed(2)} m, posun kroku dvojic ${steps.join(' ')} rad`;
  }, { n, name }).then((line) => console.log(line));
  const talkOnly = args.includes('--jen-vyklad');
  if (!talkOnly) for (const n of counts) {
    await begin(n, path[0], [-0.914, 0.405]);
    await loaded();
    const [mx, mz] = [(path[0][0] * 0.35 + path[1][0] * 0.65), (path[0][1] * 0.35 + path[1][1] * 0.65)];
    console.log(n, 'rovně', JSON.stringify(await lead(mx, mz, true)));
    await camera(-2.6, 6, 1.8); await shot(`${n}-zepredu`); await check(n, 'rovně');
    await camera(5.6, 2.2, 1.8); await shot(`${n}-z-boku`);
    console.log(n, 'stav', JSON.stringify(await state()));
    await go();
    await lead(...path[1], false, true); // rohem projde bez zastavení
    console.log(n, 'zatáčka', JSON.stringify(await lead(path[1][0] - 0.9, path[1][1] + 2.4, true)));
    await camera(4, 5.5, 2.6); await shot(`${n}-zatacka`); await check(n, 'zatáčka');
    console.log(n, 'stav', JSON.stringify(await state()));
    await go();
    console.log(n, 'za zatáčkou', JSON.stringify(await lead(...path[2])));
    await waitForSim(page, 6, Math.max(30_000, (6) * 6000));
    const end = await state();
    console.log(n, 'výklad', JSON.stringify(end));
    for (const p of end.lide) assert.ok(p.od < 6, `člověk je ${p.od} m od průvodce`);
  }
  // výklad u první zastávky: hráč přijde zády ke skupině a při výkladu se k ní otočí, kamera a ovládání mu zůstávají
  // (mise uzná výklad jen s celou skupinou, tedy se čtyřmi lidmi)
  for (const n of [4]) {
    const stop = await page.evaluate(async () => { const { x, z } = (await import('/src/missions/guideLogic.ts')).GUIDE_STOPS[0]; return { x, z }; });
    const from = [stop.x + 11, stop.z + 1], d = Math.hypot(11, 1);
    await begin(n, from, [-11 / d, -1 / d]);
    await loaded();
    await lead(stop.x + 1, stop.z);
    // výklad začal už cestou (zastávka má poloměr 9 m); pro snímek běží od začátku
    await page.evaluate(() => { const { guide } = window.game; guide.mission = { ...guide.mission, progress: 0.01 }; });
    for (const [name, at] of [['vyklad', 3.2], ['ukazuje', 5.6]]) {
      const talk = await page.evaluate(async (at) => {
        const g = window.game, m = () => g.guide.mission, from = g.simTime, yaw = g.rig.yaw;
        while (m().progress < at) {
          if (!g.guide.active || m().step || g.simTime - from > 40) throw new Error(`Výklad neběží: ${JSON.stringify(m())}`);
          await new Promise(requestAnimationFrame);
        }
        g.renderer.setAnimationLoop(null);
        const p = g.player, l = g.guide.group.list, cx = l.reduce((a, q) => a + q.x, 0) / l.length - p.pos.x, cz = l.reduce((a, q) => a + q.z, 0) / l.length - p.pos.z;
        return { kSkupine: +Math.cos(p.heading - Math.atan2(cx, cz)).toFixed(2), kamera: +(g.rig.yaw - yaw).toFixed(3),
          lide: l.map((q) => +Math.cos(q.heading - Math.atan2(p.pos.x - q.x, p.pos.z - q.z)).toFixed(2)) };
      }, at);
      console.log(n, name, JSON.stringify(talk));
      await camera(6.2, 1.2, 1.9); await shot(`${n}-${name}`);
      assert.ok(talk.kSkupine > (name === 'vyklad' ? 0.95 : 0.6), 'hráč nestojí čelem ke skupině');
      assert.equal(talk.kamera, 0, 'výklad pootočil kameru');
      for (const c of talk.lide) assert.ok(c > 0.95, 'člověk nestojí čelem k průvodci');
      await page.evaluate(() => { delete window.game.rig.update; });
      await go();
    }
    // jakmile hráč vykročí, řídí směr zase jen on
    const after = await page.evaluate(async () => {
      const g = window.game; g.rig.yaw = 0; g.input.setVirtual('KeyW', 1); await g.waitSim(0.8); g.input.setVirtual('KeyW', 0);
      return +Math.cos(g.player.heading - 0).toFixed(2);
    });
    assert.ok(after > 0.97, `hráč nejde, kam řídí (${after})`);
  }
  if (args.includes('--jen-chuze')) { assert.deepEqual(errors, []); process.exitCode = 0; await browser.close(); process.exit(); }
  // zúžení: nejbližší skutečně úzký průchod mezi zdmi (0,9 až 1,7 m) s volnou cestou před ním i za ním
  if (!talkOnly) {
    const n = counts[0];
    const pass = await page.evaluate(() => {
      const g = window.game, { space } = g.guide, clear = (x, z) => space.clear(x, z), found = [];
      g.player.spawn(-9, 38, 0);
      const wide = (x, z, dx, dz) => { let w = 0; for (const s of [-1, 1]) { let r = 0; while (r < 1.6 && space.open(x, z, x - dz * s * (r + 0.1), z + dx * s * (r + 0.1))) r += 0.1; w += r; } return w; };
      for (let x = -160; x <= 160; x += 1) for (let z = -120; z <= 160; z += 1) {
        if (!clear(x, z)) continue;
        for (const a of [0, 0.4, 0.8, 1.2, 1.6, 2, 2.4, 2.8]) {
          const dx = Math.cos(a), dz = Math.sin(a), w = wide(x, z, dx, dz);
          if (w < 0.9 || w > 1.7) continue;
          let ok = true;
          for (let s = -11; ok && s <= 11; s += 0.5) ok = clear(x + dx * s, z + dz * s) && (Math.abs(s) < 6 || wide(x + dx * s, z + dz * s, dx, dz) > 2.4);
          if (ok && space.open(x - dx * 11, z - dz * 11, x + dx * 11, z + dz * 11)) found.push({ x, z, dx, dz, w: +w.toFixed(1), far: Math.hypot(x + 9, z - 38) });
        }
      }
      found.sort((a, b) => a.far - b.far);
      return { count: found.length, best: found[0] };
    });
    console.log('úzká místa', JSON.stringify(pass));
    if (pass.best) {
      const { x, z, dx, dz } = pass.best;
      await begin(n, [x - dx * 11, z - dz * 11], [dx, dz]);
      await loaded();
      console.log(n, 'zúžení', JSON.stringify(await lead(x + dx * 3, z + dz * 3, true)));
      await camera(1.4, 6.5, 2.4); await shot(`${n}-zuzeni`); await check(n, 'zúžení');
      console.log(n, 'stav', JSON.stringify(await state()));
      await go();
      console.log(n, 'zpět', JSON.stringify(await lead(x + dx * 11, z + dz * 11, true)));
      await camera(3, 6, 2); await shot(`${n}-rozestup`); await check(n, 'rozestup');
      console.log(n, 'stav', JSON.stringify(await state()));
      await go();
      await page.evaluate(() => window.game.input.setVirtual('KeyW', 0));
    }
  }
  // výprava z města: chůze z boku a výklad
  await page.evaluate(async () => { const g = window.game; g.guide.end({ ...g.guide.mission, state: 'failed', failure: 'cancelled' }); });
  for (const [name, after] of [['vyprava-chuze', 115], ['vyprava-vyklad', 37], ['vyprava-ukazuje', 64]].filter(([name]) => !talkOnly || name !== 'vyprava-chuze')) {
    const found = await page.evaluate(async (after) => {
      const g = window.game, { TOUR_ROUTES, tourPhase, tourPose } = await import('/src/city/tourGroups.ts'), r = TOUR_ROUTES[0];
      const loop = 75 + r.length / 1.1;
      // okruh po náměstí má posun 0; hodina, kdy výprava jde
      for (let k = Math.floor((10 - 12) * 3600 / loop); k * loop < 4 * 3600; k++) {
        g.time.seconds = 12 * 3600 + k * loop + after;
        const lead = tourPose(r, tourPhase(r, g.time.seconds), 0, 1);
        g.player.spawn(lead.x + 6, lead.z + 6, 0);
        g.rig.update = () => {};
        await g.waitSim(0.4);
        const party = g.peds.tours.parties.get(0);
        if (!party) continue;
        const near = party.slice(0, 9), cx = near.reduce((a, p) => a + p.x, 0) / near.length, cz = near.reduce((a, p) => a + p.z, 0) / near.length;
        // výklad z boku: vlevo průvodce, vpravo lidé v půlkruhu
        const h = after < 75 ? Math.atan2(r.lookAt[0] - lead.x, r.lookAt[1] - lead.z) + 1.35 : lead.h + Math.PI / 2, d = 7.5;
        g.player.spawn(cx + Math.sin(h) * (d + 3), cz + Math.cos(h) * (d + 3), 0);
        g.player.avatar.root.visible = false;
        g.rig.update = () => { g.camera.position.set(cx + Math.sin(h) * d, near[0].y + 1.9, cz + Math.cos(h) * d); g.camera.lookAt(cx, near[0].y + 1, cz); };
        return party.length;
      }
      return 0;
    }, after);
    assert.ok(found > 8, 'Výprava na náměstí nejde');
    await loaded();
    await page.evaluate(async () => {
      const g = window.game;
      await g.waitSim(0.5);
      g.renderer.setAnimationLoop(null); window.drawing = true;
      // prolnutí do podrobných postav běží jen s kreslením
      for (let i = 0; i < 18; i++) { g.frame(performance.now(), i < 14 ? 0.05 : 0.002); await new Promise(requestAnimationFrame); }
      window.drawing = false;
    });
    await shot(name);
    await go();
  }
  assert.deepEqual(errors, [], 'Chyby v konzoli');
  console.log('✓ skupina za průvodcem');
} finally { await browser.close(); }
