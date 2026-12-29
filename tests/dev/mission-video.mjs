// Krátké video výjezdu záchranky po pevných krocích simulace (nezávisí na rychlosti stroje, stačí Mesa).
// GAME_URL=http://localhost:5174/ node tests/dev/mission-video.mjs [výstup.mp4] [--quality=ultra] [--fps=24] [--seed=1] [--preview=N]
// --preview=N uloží z každého záběru jen N snímků do JPEG vedle videa; jízda mezi záběry se přeskakuje přemístěním vozu.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { FrameEncoder } from './lib/frame-encoder.mjs';
import { installEms } from './lib/ems-run.mjs';
import { waitForUltra } from './lib/ultra-ready.mjs';
import { runInPage, waitForSim } from '../lib/sim-wait.mjs';

const arg = (name, value) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? value;
const out = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/mise-video/zachranka.mp4';
const quality = arg('quality', 'ultra'), fps = Number(arg('fps', 24)), preview = Number(arg('preview', 0)), first = Number(arg('seed', 1));
mkdirSync(dirname(out), { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5174');
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await clearWeather(page);
  await page.addStyleTag({ content: '#first-start, #first-start-night { display: none !important }' });
  await installEms(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.paused = true; g.time.seconds = 16 * 3600;
    const render = g.view.render.bind(g.view);
    let timer = 0;
    const v = {
      /** Mezi záběry běží simulace po pevných krocích bez kreslení. */
      pump(on) {
        clearInterval(timer);
        g.view.render = on ? () => {} : render;
        if (on) timer = setInterval(() => g.stepFrame(1000 / 30), 0);
      },
      async loaded() {
        const p = g.player.pos, end = performance.now() + 120_000;
        while (g.world.missingAround(p.x, p.z).missing || g.world.lodPending || g.terrain.uploading) {
          if (performance.now() > end) throw Error('Okolí záběru se nenačetlo');
          await new Promise(r => setTimeout(r, 50));
        }
      },
      at(s) {
        const { points, cum } = v.route;
        let i = 1;
        while (i < cum.length - 1 && cum[i] < s) i++;
        const f = Math.max(0, Math.min(1, (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1)));
        return [points[i * 2 - 2] + (points[i * 2] - points[i * 2 - 2]) * f, points[i * 2 - 1] + (points[i * 2 + 1] - points[i * 2 - 1]) * f];
      },
      /** Postaví sanitku na trasu navigace, vpravo od osy; směr bere z bodů před a za vozem, aby se v zatáčce netrhal. */
      drive(s, speed) {
        const van = window.ems.vehicle, [bx, bz] = v.at(Math.max(0, s - 3)), [ax, az] = v.at(Math.min(v.route.length, s + 3));
        const h = Math.atan2(ax - bx, az - bz), x = (ax + bx) / 2 - 1.5 * Math.cos(h), z = (az + bz) / 2 + 1.5 * Math.sin(h);
        van.heading = h; van.speed = speed;
        van.pos.set(x, g.collision.groundAt(x, z, van.pos.y + 1).y, z);
        van.model.root.position.copy(van.pos); van.model.root.rotation.set(0, h, 0, 'YXZ');
        g.player.pos.copy(van.pos); g.player.heading = h;
        g.rig.followYaw = h; g.rig.target.copy(van.pos);
        const { traffic } = g.roads;
        for (let i = traffic.cars.length - 1; i >= 0; i--) if (Math.hypot(traffic.cars[i].x - x, traffic.cars[i].z - z) < 9) traffic.removeCar(i);
      },
      /** Pomalý oblouk kamery kolem bodu ze strany, kde je nejdelší volný výhled. */
      orbit(p, distance, height, look, people = []) {
        const { collision } = g, y = collision.groundAt(p.x, p.z, Infinity).y;
        // Stojící člověk mezi kamerou a středem záběru ho zakryje, takový směr má poslední místo.
        const hidden = a => people.some(q => Math.cos(a - Math.atan2(q.x - p.x, q.z - p.z)) > 0.8);
        const free = a => hidden(a) ? 0.5 : collision.rayDistance(p.x, p.z, p.x + (distance + 1) * Math.sin(a), p.z + (distance + 1) * Math.cos(a), y + 1);
        let a0 = 0;
        for (let a = 0; a < 2 * Math.PI; a += 0.3) if (Math.min(free(a), free(a + 0.3)) > Math.min(free(a0), free(a0 + 0.3)) + 0.1) a0 = a;
        const reach = Math.min(distance, free(a0) - 0.4, free(a0 + 0.3) - 0.4);
        return t => { g.rig.update = () => {
          const a = a0 + 0.3 * t;
          g.camera.position.set(p.x + reach * Math.sin(a), y + height, p.z + reach * Math.cos(a));
          g.camera.lookAt(p.x, y + look, p.z);
        }; };
      },
      frame: null,
    };
    window.video = v;
  });
  const encoder = preview ? null : new FrameEncoder(out, { fps, crf: 22, preset: 'medium', inputFormat: 'jpeg' });
  const cdp = await page.context().newCDPSession(page);
  let frames = 0;
  const started = Date.now();
  /** Záběr: `setup` v prohlížeči nastaví `video.frame(t 0–1, dt)`, potom se kreslí po pevných krocích. */
  async function shot(name, seconds, setup) {
    await page.evaluate(setup);
    await waitForSim(page, 0.5, 30_000);
    await page.evaluate(async () => { await window.video.loaded(); window.video.pump(false); });
    const total = Math.round(seconds * fps), step = preview ? Math.ceil(total / preview) : 1, from = Date.now();
    for (let i = 0; i < total; i++) {
      const drawn = i % step === 0;
      await page.evaluate(([t, ms, drawn]) => {
        const g = window.game, render = g.view.render;
        if (!drawn) g.view.render = () => {};
        window.video.frame(t, ms / 1000);
        g.stepFrame(ms);
        g.view.render = render;
      }, [i / total, 1000 / fps, drawn]);
      if (!drawn) continue;
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92, optimizeForSpeed: true });
      const bytes = Buffer.from(data, 'base64');
      if (encoder) await encoder.write(bytes); else writeFileSync(out.replace(/\.mp4$/, `-${name}-${i}.jpg`), bytes);
      frames++;
    }
    console.log(name, 'snímků', frames, 's na snímek', ((Date.now() - from) / 1000 / Math.ceil(total / step)).toFixed(2));
    await page.evaluate(() => { delete window.game.rig.update; window.video.pump(true); });
  }
  const ride = (metersFromEnd, speed) => page.evaluate(async ([metersFromEnd, speed]) => {
    const g = window.game, v = window.video;
    await g.waitSim(0.5);
    v.route = g.roads.nav.route;
    if (!v.route) throw Error('Sanitka nemá trasu');
    v.s = Math.max(4, v.route.length - metersFromEnd); v.speed = speed;
    v.drive(v.s, speed); await g.waitSim(0.2); await v.loaded(); v.drive(v.s, 0); await g.waitSim(1);
  }, [metersFromEnd, speed]);

  if (quality !== 'medium') {
    await page.evaluate(() => window.game.openSettings());
    await page.locator(`[data-quality="${quality}"]`).click();
    if (quality === 'ultra') console.log('Chybí v Ultra:', await waitForUltra(page));
    await page.keyboard.press('Escape');
    await page.evaluate(() => { if (window.game.paused) window.game.setPaused(false); });
  }
  await page.evaluate(() => window.video.pump(true));
  // Sanitka vyjíždí z Vinohrad, aby výzva vedla do zastavěných ulic.
  const call = await page.evaluate(async ([first, x, z]) => {
    const g = window.game, van = g.vehicles.vehicles.find(v => v.kind === 'ambulance'), road = g.roads.graph.nearest(x, z, 'car', 200);
    g.vehicles.enter(van);
    van.pos.set(road.x, g.terrain.heightAt(road.x, road.z), road.z); van.speed = 0;
    await g.waitSim(0.5); await window.video.loaded();
    window.ems.vehicle = van;
    return window.ems.accept(await window.ems.find(true, first));
  }, [first, ...toLocal(50.0757, 14.4405)]);
  console.log('Výzva:', call.kind, call.street);
  const cruise = () => {
    const v = window.video, van = window.ems.vehicle;
    van.beacons = true;
    v.frame = (t, dt) => { v.s = Math.min(v.route.length - 1, v.s + v.speed * dt); v.drive(v.s, v.speed); };
  };
  await ride(230, 14);
  await shot('1-jizda', 9, cruise);
  // Dojezd ze stanoviště na chodníku: pacient a svědek už čekají, sanitka zastaví vedle nich.
  await ride(60, 9);
  await shot('2-prijezd', 6, () => {
    const g = window.game, v = window.video, c = g.ambulance.call, p = c.patient ?? c.site, look = window.video.orbit(p, 7, 2.4, 0.9);
    const start = v.s, end = v.route.length - 5;
    v.frame = t => { const f = Math.min(1, t / 0.8), e = 1 - (1 - f) ** 2; v.drive(start + (end - start) * e, 9 * (1 - f)); look(t); };
  });
  // Dojezdem už začal krok u pacienta; zbývá vystoupit.
  await page.evaluate(async () => {
    const g = window.game;
    await window.ems.until('check'); await g.waitSim(0.5);
    if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
    if (g.player.mode !== 'foot') throw Error('Ze sanitky se nedalo vystoupit');
  });
  await shot('3-vysetreni', 8, () => {
    const g = window.game, p = g.ambulance.call.places.patient, h = p.heading;
    // Svědek stojí 2,1 m za pacientem (AmbulanceScene.show).
    const witness = { x: p.x + 0.4 * Math.cos(h) + 2.1 * Math.sin(h), z: p.z - 0.4 * Math.sin(h) + 2.1 * Math.cos(h) };
    const look = window.video.orbit(p, 3.8, 1.9, 0.6, [witness]);
    // Kolega klečí po levé ruce pacienta (+x), hráč proti němu.
    g.player.spawn(p.x - 1.15 * Math.cos(h), p.z + 1.15 * Math.sin(h), h + Math.PI / 2);
    g.input.setVirtual('KeyE', 1);
    window.video.frame = look;
  });
  await page.evaluate(() => { window.game.input.setVirtual('KeyE', 0); });
  await waitForSim(page, 0.3, 30_000);
  await runInPage(page, ({ id }) => {
    window.__pageJob.start(id);
    window.ems.until('push').then((value) => window.__pageJob.ok(id, value), (error) => window.__pageJob.fail(id, error));
  });
  await shot('4-nositka', 8, () => {
    const g = window.game, goal = g.ambulance.call.places.loading, bed = g.ambulance.scene.bed;
    const h = Math.atan2(goal.x - bed.x, goal.z - bed.z), length = Math.hypot(goal.x - bed.x, goal.z - bed.z);
    const from = { x: bed.x - 1.45 * Math.sin(h), z: bed.z - 1.45 * Math.cos(h) };
    g.player.spawn(from.x, from.z, h);
    const look = window.video.orbit({ x: (bed.x + goal.x) / 2, z: (bed.z + goal.z) / 2 }, 5.5, 2.2, 0.8);
    window.video.frame = t => {
      const d = Math.min(length, t * 1.1 * length), x = from.x + d * Math.sin(h), z = from.z + d * Math.cos(h);
      g.player.pos.set(x, g.collision.groundAt(x, z).y, z); g.player.heading = h; look(t);
    };
  });
  await page.evaluate(async () => { await window.ems.until('transport'); });
  await ride(200, 14);
  await shot('5-prevoz', 7, cruise);
  await page.evaluate(async () => { await window.ems.until('handover'); });
  await shot('6-predani', 7, () => {
    const g = window.game, p = g.ambulance.call.places.desk, look = window.video.orbit(p, 4.5, 2, 0.9);
    g.player.spawn(p.x + 1.6, p.z, -Math.PI / 2);
    g.input.setVirtual('KeyE', 1);
    window.video.frame = look;
  });
  await page.evaluate(() => { window.game.input.setVirtual('KeyE', 0); window.video.pump(false); });
  if (encoder) await encoder.finish();
  assert.deepEqual(errors, []);
  console.log(`Video výjezdu: ${frames} snímků, ${Math.round((Date.now() - started) / 1000)} s, ${out}`);
} finally { await browser.close(); }
