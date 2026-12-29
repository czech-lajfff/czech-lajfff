// Služební i osobní vozy z místa řidiče: nástup a výstup klávesou, pohled z kabiny za jízdy, náraz do stojícího auta a poškození.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/izs-cabin.mjs [složka] [--quality=ultra] [--body=police,fire,estate…]
//   [--states=den,noc]; bez GPU PW_GL=mesa pod xvfb-run
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { arg, pos } from './lib/fixed-views.mjs';
import { installQuiet } from './lib/quiet.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const quality = arg('quality', 'ultra'), out = pos[0] ?? `test-results/izs-cabin/${quality}`, [ax, az] = toLocal(50.07777, 14.442);
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true }), page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' }), errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID|WebGL: /.test(m.text())) errors.push(m.text()); });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', quality);
await page.goto(url.href);
await checkRenderer(page);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
await startGame(page, { buttonTimeout: 60_000 * T });
await installQuiet(page);
await page.evaluate(async ([x, z]) => {
  const g = window.game;
  window.__quiet = true;
  g.hud.notify = () => {}; g.roads.traffic.emergencyAt = Infinity;
  document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
  g.time.setDate(2026, 10, 13); g.time.seconds = 13 * 3600; g.city.weather.force('clear', 999, true);
  g.player.spawn(x, z, 0);
  for (let i = 0; i < 1800 && !g.world.isAreaLoaded(x, z, 300); i++) await new Promise((r) => setTimeout(r, 100));
  await g.waitSim(2);
  window.__slot = g.parking.slotsNear(x, z, 60).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z) || a.x - b.x)[0];
  const press = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code.slice(3).toLowerCase() }));
  window.__hold = (code, on) => press(on ? 'keydown' : 'keyup', code);
  // klávesa se čte jednou za snímek
  window.__tap = async (code) => { press('keydown', code); await g.waitSim(0.2); press('keyup', code); await g.waitSim(0.4); };
}, [ax, az]);
if (quality === 'ultra') await page.waitForFunction(() => !!window.game.scene.getObjectByName('ultra-cars'), null, { timeout: 120_000 * T });

// `pin`: vůz těsně před snímkem zpátky na stejné místo, aby šly porovnat snímky dvou verzí
const shot = async (name, pin) => { await page.evaluate(async (pin) => {
  if (pin) { const v = window.__car, s = window.__slot, g = window.game; v.pos.set(s.x + Math.cos(s.heading) * 2.9 + Math.sin(s.heading) * 3, v.pos.y, s.z - Math.sin(s.heading) * 2.9 + Math.cos(s.heading) * 3); v.heading = s.heading; v.speed = 8; g.rig.yaw = v.heading + pin[0]; g.rig.pitch = pin[1]; }
  await window.__shot();
}, pin); await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 92, timeout: 180_000 }); await page.evaluate(() => { window.__quiet = true; window.__resume(); }); };
for (const body of arg('body', 'police,ambulance,responseVan,fire').split(',')) {
  const inside = await page.evaluate(async (body) => {
    const g = window.game, s = window.__slot, rx = Math.cos(s.heading), rz = -Math.sin(s.heading), V = g.vehicles.vehicles[0].constructor;
    const service = ['police', 'ambulance', 'fire', 'responseVan'].includes(body), v = new V(service ? body : body === 'taxi' ? 'taxi' : body === 'van' ? 'van' : 'car', s.x + rx * 2.9, s.z + rz * 2.9, s.heading, '#1f4f86', true, body);
    g.vehicles.addVehicle(v); v.pos.y = g.collision.groundAt(v.pos.x, v.pos.z).y; g.vehicles.place(v); v.paid = true;
    window.__car = v; g.time.seconds = 13 * 3600;
    g.player.spawn(v.pos.x + rx * (v.spec.radius + 1), v.pos.z + rz * (v.spec.radius + 1), 0); g.player.setVisible(true);
    await g.waitSim(0.6);
    await window.__tap('KeyF');
    const entered = g.vehicles.current === v;
    await window.__tap('KeyV');
    g.rig.yaw = v.heading;
    window.__hold('KeyW', true); await g.waitSim(2.6);
    return { entered, first: g.rig.firstPerson, old: !!v.cockpit?.visible, speed: v.speed * 3.6 };
  }, body);
  assert.ok(inside.entered, `${body}: F nenastoupí`); assert.ok(inside.first, `${body}: V nepřepne do kabiny`); assert.ok(inside.speed > 5, `${body}: nejede`);
  if (quality === 'ultra') assert.equal(inside.old, false, `${body}: v Ultra se kreslí jednoduchá kabina`);
  console.log(body, `v kabině, ${inside.speed.toFixed(0)} km/h`);
  for (const state of arg('states', 'den,noc').split(',')) {
    for (const [view, yaw, pitch] of [['kabina', 0, 0.02], ['deska', -0.35, 0.42]]) {
      await page.evaluate(async ([night, yaw, pitch]) => {
        const g = window.game, v = window.__car, s = window.__slot;
        g.time.seconds = (night ? 21 : 13) * 3600;
        // jízda začne pokaždé znovu na stejném místě, aby vůz nedojel na konec ulice
        v.pos.set(s.x + Math.cos(s.heading) * 2.9, v.pos.y, s.z - Math.sin(s.heading) * 2.9); v.heading = s.heading; v.speed = 6;
        window.__hold('KeyA', true); await g.waitSim(0.25); window.__hold('KeyA', false);
        await g.waitSim(0.5);
        g.rig.yaw = v.heading + yaw; g.rig.pitch = pitch;
        const L = g.city.lamps, busy = () => L.queue.size || L.initialQueue.size || L.parkingQueue.size || L.job || (L.on.value > 0.02 && L.unlit?.length !== 0);
        window.__hold('KeyW', false); v.speed = Math.max(v.speed, 8);
        if (night) for (let i = 0; i < 1200 && busy(); i++) { v.pos.set(s.x + Math.cos(s.heading) * 2.9, v.pos.y, s.z - Math.sin(s.heading) * 2.9); v.heading = s.heading; v.speed = 8; await new Promise((r) => setTimeout(r, 100)); }
        // pohled na desku je v zatáčce: volant musí být natočený
        if (pitch > 0.2) window.__hold('KeyA', true);
        await g.waitSim(0.3); g.rig.yaw = v.heading + yaw; g.rig.pitch = pitch; await g.waitSim(0.1);
        if (pitch > 0.2 && Math.abs(v.steerAngle) < 0.02) throw new Error('volant se v zatáčce nenatočil');
      }, [state === 'noc', yaw, pitch]);
      await shot(`${body}-${view}-${state}`, [yaw, pitch]);
      await page.evaluate(() => window.__hold('KeyA', false));
    }
  }
  // skutečný náraz do stojícího auta, výstup klávesou a pohled na čelo
  const crash = await page.evaluate(async () => {
    const g = window.game, v = window.__car, s = window.__slot, V = v.constructor, rx = Math.cos(s.heading), rz = -Math.sin(s.heading), fx = Math.sin(s.heading), fz = Math.cos(s.heading);
    g.time.seconds = 13 * 3600; v.speed = 0;
    v.pos.set(s.x + rx * 2.9, v.pos.y, s.z + rz * 2.9); v.heading = s.heading;
    const before = JSON.stringify(v.damage), at = v.carSpec.length / 2 + 9;
    const wall = new V('car', v.pos.x + fx * at, v.pos.z + fz * at, s.heading, '#7a2222', true, 'estate');
    g.vehicles.addVehicle(wall); wall.pos.y = g.collision.groundAt(wall.pos.x, wall.pos.z).y; g.vehicles.place(wall);
    v.speed = 9; window.__hold('KeyW', true); await g.waitSim(1.6); window.__hold('KeyW', false);
    const hit = JSON.stringify(v.damage) !== before;
    v.speed = 0; await g.waitSim(0.5);
    await window.__tap('KeyF');
    const p = g.player.pos, out = { hit, left: !g.vehicles.current && g.player.mode === 'foot', away: Math.hypot(p.x - v.pos.x, p.z - v.pos.z), third: !g.rig.firstPerson };
    g.vehicles.removeVehicle(wall);
    const h = v.carSpec.length / 2; window.__rig = g.rig.update;
    g.rig.update = () => { g.camera.position.set(v.pos.x + fx * (h + 3.6) + rx * 2.4, v.pos.y + 1.7, v.pos.z + fz * (h + 3.6) + rz * 2.4); g.camera.lookAt(v.pos.x + fx * h * 0.7, v.pos.y + 0.9, v.pos.z + fz * h * 0.7); g.camera.fov = 45; g.camera.updateProjectionMatrix(); };
    await g.waitSim(0.6);
    return out;
  });
  await shot(`${body}-poskozeni`);
  assert.ok(crash.hit, `${body}: náraz nezanechal poškození`); assert.ok(crash.left && crash.away > 0.8 && crash.away < 6, `${body}: F nevystoupí vedle vozu (${JSON.stringify(crash)})`);
  console.log(body, `náraz poškodil vůz, výstup ${crash.away.toFixed(1)} m od středu`);
  await page.evaluate(() => { const g = window.game; g.rig.update = window.__rig; g.vehicles.removeVehicle(window.__car); });
    await waitForSim(page, 0.3, Math.max(30_000, (0.3) * 6000));
}
await browser.close();
if (errors.length) { console.error([...new Set(errors)].slice(0, 6).join('\n').slice(0, 5000)); process.exit(1); }
console.log('✓ bez chyb v konzoli');
