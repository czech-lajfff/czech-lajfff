// Auta ve skutečné ulici ze stejných kamer před změnou a po ní: auto zblízka zepředu, zezadu a z boku, ulice
// s parkováním a jízda za vozem; den, noc a déšť. Místo určují data parkování, takže je v obou verzích stejné.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ultra-car-shots.mjs [složka] [filtr] [--quality=ultra]
//   [--states=den,soumrak,noc,dest,noc-dest] [--at=50.0777,14.442] [--side=1 = na kterou stranu od řady je vozovka]
//   [--body=police|ambulance|fire|responseVan|estate…]; bez GPU PW_GL=mesa pod xvfb-run
import { mkdirSync, writeFileSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { arg, pos } from './lib/fixed-views.mjs';
import { installQuiet } from './lib/quiet.mjs';

const quality = arg('quality', 'ultra'), out = pos[0] ?? `test-results/ultra-car-shots/${quality}`, only = pos[1]?.split(',');
const [lat, lon] = arg('at', '50.07777,14.442').split(',').map(Number), [ax, az] = toLocal(lat, lon);
const STATES = { den: { hour: 13, weather: 'clear', wet: 0 }, soumrak: { hour: 18.1, weather: 'clear', wet: 0 }, noc: { hour: 21, weather: 'clear', wet: 0 }, dest: { hour: 15, weather: 'rain', wet: 1 }, 'noc-dest': { hour: 21, weather: 'rain', wet: 1 } };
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
const anchor = await page.evaluate(async ([x, z, side, body]) => {
  const g = window.game;
  window.__quiet = true;
  g.hud.notify = () => {}; g.roads.traffic.emergencyAt = Infinity;
  document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
  g.time.setDate(2026, 10, 10); g.time.seconds = 13 * 3600; g.city.weather.force('clear', 999, true);
  g.player.spawn(x, z, 0);
  for (let i = 0; i < 1800 && !g.world.isAreaLoaded(x, z, 300); i++) await new Promise((r) => setTimeout(r, 100));
  await g.waitSim(2);
  const s = g.parking.slotsNear(x, z, 60).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z) || a.x - b.x)[0];
  const rx = Math.cos(s.heading), rz = -Math.sin(s.heading), V = g.vehicles.vehicles[0].constructor;
  const service = ['police', 'ambulance', 'fire', 'responseVan'].includes(body), v = new V(service ? body : 'car', s.x + rx * side * 2.9, s.z + rz * side * 2.9, s.heading, '#1f4f86', true, body);
  g.vehicles.addVehicle(v); v.pos.y = g.collision.groundAt(v.pos.x, v.pos.z).y; g.vehicles.place?.(v);
  window.__car = v; window.__side = side;
  g.player.setVisible(false);
  await window.game.waitSim(2);
  return { x: v.pos.x, z: v.pos.z, h: s.heading, side };
}, [ax, az, Number(arg('side', '1')), arg('body', 'estate')]);
console.log('místo', anchor);
if (quality === 'ultra') await page.waitForFunction(() => !!window.game.scene.getObjectByName('ultra-cars'), null, { timeout: 120_000 }).catch(() => console.log('auta Ultra v této verzi nejsou'));
// kamera v souřadnicích auta: vlevo (+) / vpravo, výška, dopředu
const VIEWS = {
  predek: { from: [3.1, 1.45, 5.0], to: [0, 0.62, 0.4], fov: 42 }, zadek: { from: [3.3, 1.5, -5.2], to: [0, 0.65, -0.4], fov: 42 },
  detail: { from: [1.7, 0.95, 3.7], to: [0.45, 0.6, 1.9], fov: 40 }, ulice: { from: [1.2, 1.7, -9], to: [-1.0, 0.8, 12], fov: 60 },
  kolo: { from: [2.3, 0.55, 3.3], to: [0.85, 0.32, 1.35], fov: 26 }, sloupek: { from: [2.7, 1.5, 3.1], to: [0.6, 1.05, 0.7], fov: 34 },
  // auto z provozu 8 m před kamerou, kamera jede s ním
  provoz: { follow: true, fov: 50 }, jizda: { drive: true }, kabina: { drive: true, seat: true },
};
const metrics = [];
for (const [state, s] of Object.entries(STATES)) {
  if (!arg('states', 'den,noc,dest').split(',').includes(state)) continue;
  for (const [name, view] of Object.entries(VIEWS)) {
    if (only && !only.includes(name)) continue;
    await page.evaluate(async ([s, view, side]) => {
      const g = window.game, v = window.__car, w = g.city.weather, V3 = v.pos.constructor;
      window.__quiet = true; window.__resume();
      g.time.seconds = s.hour * 3600; w.force(s.weather, 999, true); w.wet = s.wet;
      delete g.rig.update;
      if (view.drive) {
        g.player.spawn(v.pos.x + Math.cos(v.heading) * side * 1.7, v.pos.z - Math.sin(v.heading) * side * 1.7, 0); g.player.setVisible(true); v.paid = true;
        if (g.vehicles.current !== v) g.vehicles.enter(v);
        if ('beacons' in v && ['police', 'ambulance', 'fire', 'responseVan'].includes(v.kind)) { v.beacons = true; Object.defineProperty(v, 'beaconTime', { get: () => 0.01, set: () => {}, configurable: true }); } // maják svítí, na snímku neblikne do tmy
        g.rig.firstPerson = !!view.seat; g.rig.setMode?.(6.5, 1.6, true); g.rig.snap?.(); if (view.seat) { g.rig.yaw = v.heading; g.rig.pitch = 0.1; }
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w' }));
        await g.waitSim(2.2);
      } else if (view.follow) {
        const cars = () => g.roads.traffic.cars.filter((c) => !c.izs);
        g.player.spawn(v.pos.x + Math.cos(v.heading) * side * 3, v.pos.z - Math.sin(v.heading) * side * 3, v.heading); g.player.setVisible(false);
        // provoz dojede bez kreslení, softwarové vykreslení by na něj čekalo desítky minut
        for (let i = 0; i < 1200 && !cars().some((c) => Math.hypot(c.x - v.pos.x, c.z - v.pos.z) < 60); i++) g.roads.traffic.update(0.1);
        const c = cars().sort((a, b) => Math.hypot(a.x - v.pos.x, a.z - v.pos.z) - Math.hypot(b.x - v.pos.x, b.z - v.pos.z))[0];
        g.rig.update = () => { const n = Math.sin(c.h), k = Math.cos(c.h); g.camera.position.set(c.x - n * 8 + k * 1.6, c.y + 1.7, c.z - k * 8 - n * 1.6); g.camera.lookAt(c.x, c.y + 0.7, c.z); g.camera.fov = view.fov; g.camera.updateProjectionMatrix(); };
        await g.waitSim(1);
      } else {
        const c = Math.cos(v.heading), n = Math.sin(v.heading), at = (p) => new V3(v.pos.x + p[0] * side * c + p[2] * n, v.pos.y + p[1], v.pos.z - p[0] * side * n + p[2] * c);
        const from = at(view.from), to = at(view.to);
        g.player.spawn(from.x, from.z, v.heading); g.player.setVisible(false);
        g.rig.update = () => { g.camera.position.copy(from); g.camera.lookAt(to); if (g.camera.fov !== view.fov) { g.camera.fov = view.fov; g.camera.updateProjectionMatrix(); } };
        await g.waitSim(1.2);
      }
      // lampy se rozmísťují po částech podle volného času snímku, bez GPU to trvá i desítky sekund
      const L = g.city.lamps, busy = () => L.queue.size || L.initialQueue.size || L.parkingQueue.size || L.job || (L.on.value > 0.02 && L.unlit?.length !== 0);
      for (let i = 0; i < 3000 && busy(); i++) await new Promise((r) => setTimeout(r, 100));
      await g.waitSim(0.5);
      await window.__shot();
    }, [s, view, anchor.side]);
    await page.screenshot({ path: `${out}/${name}-${state}.jpg`, type: 'jpeg', quality: 93, timeout: 180_000 });
    const info = await page.evaluate((drive) => {
      const g = window.game, r = g.renderer.info.render, o = { calls: r.calls, triangles: r.triangles };
      // auta provozu do 110 m, která nedostala karoserii Ultra (bez vozidel IZS)
      const t = g.roads.traffic, near = t.cars.filter((c) => !c.izs && Math.hypot(c.x - g.camera.position.x, c.y - g.camera.position.y, c.z - g.camera.position.z) < 108);
      o.traffic = near.length; o.boxy = Math.max(0, near.length - (t.view.source?.count ?? 0));
      if (drive) {
        g.rig.firstPerson = false;
        window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w' }));
        const v = window.__car, h = v.home; v.speed = 0; g.vehicles.tryExit(); v.pos.set(h.x, g.collision.groundAt(h.x, h.z).y, h.z); v.heading = h.h; g.vehicles.place(v); g.player.setVisible(false);
      }
      return o;
    }, !!view.drive);
    metrics.push({ name, state, ...info });
    console.log(`${name} ${state}: ${(info.triangles / 1000).toFixed(0)}k trojúhelníků, ${info.calls} draw callů, provoz do 108 m: ${info.traffic} aut, z toho ve starém tvaru ${info.boxy}`);
  }
}
writeFileSync(`${out}/mereni.json`, JSON.stringify({ metrics, errors }, null, 2) + '\n');
await browser.close();
if (errors.length) { console.error([...new Set(errors)].slice(0, 6).join('\n').slice(0, 5000)); process.exit(1); }
console.log('✓ bez chyb v konzoli');
