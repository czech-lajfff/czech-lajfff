// Výjezd hasičů ze stanice: GAME_URL=… node tests/dev/station-exit.mjs [složka] [--station=id,id] [--quality=medium]
// Před vraty se neparkuje a cisterna po nástupu vyjede s majáky a sirénou jen dopředu nejkratší cestou na ulici; od zaparkovaných aut drží aspoň 0,5 m,
// auta v provozu jí dají přednost: žádného se nedotkne a vyjede do 100 s. Řidič zastaví jen před autem, které mu stojí v cestě.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { setQuality } from './lib/quality.mjs';
import { exitPath, gap, turnRadius } from './lib/station-path.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = (name, value) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? value;
const dir = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'test-results/station-exit', quality = arg('quality', 'medium');
/** hasičské stanice, před jejichž vraty jsou v datech stání */
const stations = arg('station', 'way/1130880048,way/364692590').split(',');
mkdirSync(dir, { recursive: true });
const browser = await launchBrowser({ longRun: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
  url.searchParams.set('quality', quality);
  await page.goto(url.href);
  await startGame(page, { buttonTimeout: 180000 });
  await checkRenderer(page);
  await clearWeather(page);
  await page.waitForFunction(() => window.game.roads.graph && window.game.duty.sites.length, null, { timeout: 120000 });
  await setQuality(page, quality);
  await page.addStyleTag({ content: '#first-start, #first-start-night, #toasts { display: none !important }' });
  await page.evaluate(() => { const g = window.game; g.time.seconds = 13 * 3600; g.player.fallEmergencyProtected = true; });
  /** pohled z pevného místa vůči stanici */
  const shot = async (name, at, dx, up, dz) => {
    await page.evaluate(async v => {
      const g = window.game;
      window.rigUpdate ??= g.rig.update;
      g.rig.update = () => { g.camera.position.set(v.at.x + v.dx, v.at.y + v.up, v.at.z + v.dz); g.camera.lookAt(v.at.x, v.at.y, v.at.z); };
      await g.waitSim(0.5);
    }, { at, dx, up, dz });
    await page.screenshot({ path: `${dir}/${quality}-${name}.jpg` });
    await page.evaluate(() => { window.game.rig.update = window.rigUpdate; });
  };
  for (const [index, id] of stations.entries()) {
    const name = `vyjezd-${index + 1}`;
    await page.evaluate(id => { const g = window.game, s = window.station = g.duty.sites.find(s => s.id === id); g.player.spawn(...s.door); }, id);
    await page.waitForFunction(() => window.game.world.travelReady(...window.station.door, 150), null, { timeout: 120000 });
    await page.evaluate(async () => {
      const g = window.game, [x, z] = window.station.door;
      for (let r = 0; r < 6; r += 0.5) for (let a = 0; a < 16; a++) {
        const px = x + Math.sin(a * Math.PI / 8) * r, pz = z + Math.cos(a * Math.PI / 8) * r, y = g.collision.streetAt(px, pz).y;
        if (g.collision.inside(px, pz, y + 0.5) || g.collision.resolve(px, pz, 0.4, y, 1.8).hit) continue;
        g.player.spawn(px, pz); await g.waitSim(1); return;
      }
    });
    await page.keyboard.press('e');
    await page.waitForFunction(() => window.game.duty.kind === 'fire', null, { timeout: 15000 });
    const scene = await page.evaluate(async () => {
      const g = window.game;
      await g.waitSim(1);
      const t = window.truck = g.fireCall.post.truck, { x, z } = t.pos, site = window.station, near = (a, b, r) => Math.hypot(a - x, b - z) < r;
      const { atStationGate } = await import('/src/vehicles/stationGates.ts');
      const cars = [...g.parking.slotsNear(x, z, 60).map(s => ({ x: s.x, z: s.z, h: s.heading, length: 5, width: 1.92 })),
        ...g.vehicles.vehicles.filter(v => v !== t && v.carSpec && near(v.pos.x, v.pos.z, 60)).map(v => ({ x: v.pos.x, z: v.pos.z, h: v.heading, length: v.carSpec.length, width: v.carSpec.width }))];
      const walls = [], roads = [];
      g.world.forEachTile(({ data }) => {
        for (const { p } of data.buildings) for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; if (near(p[i], p[i + 1], 90)) walls.push([p[i], p[i + 1], p[j], p[j + 1]]); }
        for (const { t: kind, p, w } of data.roads) if (/^(residential|living_street|unclassified|tertiary|secondary|primary)$/.test(kind))
          for (let i = 2; i < p.length; i += 2) if (near(p[i], p[i + 1], 200)) roads.push([p[i - 2], p[i - 1], p[i], p[i + 1], w]);
      });
      const drive = site.drive;
      return { truck: { x, z, h: t.heading, length: t.carSpec.length, width: t.carSpec.width, wheelbase: t.spec.wheelbase, maxSteerAngleRad: t.carSpec.maxSteerAngleRad }, y: t.pos.y, cars, walls, roads,
        drive: { x: drive.x, y: t.pos.y, z: drive.z }, blocked: cars.filter(c => atStationGate(c.x, c.z)).length,
        beside: cars.filter(c => Math.hypot(c.x - drive.x, c.z - drive.z) < 25).length };
    });
    const { truck, cars } = scene, side = { x: Math.sin(truck.h), z: Math.cos(truck.h) };
    const standing = Math.min(...cars.map(c => gap(truck, c)), Infinity);
    console.log(name, id, JSON.stringify({ blocked: scene.blocked, beside: scene.beside, standing, truck }));
    assert.equal(scene.blocked, 0, 'Před vraty stojí auto');
    assert.ok(standing >= 0.5, `Vůz stojí ${standing.toFixed(2)} m od auta`);
    const path = exitPath(truck, cars, scene.walls, scene.roads, { radius: turnRadius(truck) * 1.04 });
    assert.ok(path, 'Vůz jen dopředu na ulici nevyjede');
    assert.ok(path.length / 2 <= 25, `Vůz objíždí ${path.length / 2} m, výjezd před vraty nepoužije`);
    await shot(`${name}-pred`, scene.drive, side.x * 12 - side.z * 9, 26, side.z * 12 + side.x * 9);
    await shot(`${name}-z-dalky`, scene.drive, side.x * 90 - side.z * 60, 170, side.z * 90 + side.x * 60);
    await page.evaluate(() => { const g = window.game, t = window.truck; g.vehicles.enter(t); t.beacons = t.siren = true; });
    await waitForSim(page, 2, 30_000);
    let near = Infinity, waited = 0, sim = 0, awaited = new Set(), at = 0, lights = true, least = Infinity, half = false, done = false, pose;
    for (; sim < 100 && !done; sim += 0.1) {
      const stop = awaited.size > 0;
      pose = await page.evaluate(async ({ path, radius, stop }) => {
        const g = window.game, t = window.truck, p = t.pos;
        let k = 0;
        path.forEach((q, i) => { if (Math.hypot(q.x - p.x, q.z - p.z) < Math.hypot(path[k].x - p.x, path[k].z - p.z)) k = i; });
        const at = path[Math.min(path.length - 1, k + 4)], end = path[path.length - 1];
        // za koncem dráhy se vůz srovná podle posledního směru
        const ahead = Math.hypot(at.x - p.x, at.z - p.z), want = k + 4 < path.length ? Math.atan2(at.x - p.x, at.z - p.z) : end.h, off = Math.atan2(Math.sin(want - t.heading), Math.cos(want - t.heading));
        // oblouk do bodu před vozem jako díl plného rejdu
        const steer = k + 4 < path.length ? 2 * Math.sin(off) / ahead * radius : off * 5;
        g.input.setVirtual('KeyA', Math.max(0, Math.min(1, steer))); g.input.setVirtual('KeyD', Math.max(0, Math.min(1, -steer)));
        g.input.setVirtual('KeyW', !stop && t.speed < 2.2 ? 0.5 : 0); g.input.setVirtual('KeyS', stop && t.speed > 0.3 ? 0.6 : 0);
        await g.waitSim(0.1);
        return { x: p.x, z: p.z, h: t.heading, speed: t.speed, dent: t.damage.strength, k, lit: t.beacons && t.siren,
          traffic: g.roads.traffic.cars.filter(c => Math.hypot(c.x - p.x, c.z - p.z) < 15).map(c => ({ id: c.id, v: c.v, x: c.x, z: c.z, h: c.h, length: c.spec.length, width: c.spec.width })), end: k >= path.length - 2, half: k > path.length * 0.55 };
      }, { path, radius: turnRadius(truck), stop });
      least = Math.min(least, ...cars.map(c => gap({ ...truck, x: pose.x, z: pose.z, h: pose.h }, c)));
      near = Math.min(near, ...pose.traffic.map(c => gap({ ...truck, x: pose.x, z: pose.z, h: pose.h }, c)));
      lights &&= pose.lit; at = pose.k; if (stop) waited += 0.1;
      // stojící auto v cestě do 2,5 m; řidič na něj počká, dokud cestu neuvolní
      awaited = new Set(pose.traffic.filter(c => (c.v < 0.5 || awaited.has(c.id)) && path.slice(at + 1, at + 6).some(q => gap({ ...truck, ...q }, c) < 0.4)).map(c => c.id));
      if (pose.half && !half) { half = true; await shot(`${name}-jizda`, scene.drive, side.x * 12 - side.z * 9, 26, side.z * 12 + side.x * 9); }
      done = pose.end;
    }
    await page.evaluate(() => { for (const k of ['KeyA', 'KeyD', 'KeyW', 'KeyS']) window.game.input.setVirtual(k, 0); });
    await shot(`${name}-ulice`, scene.drive, side.x * 12 - side.z * 9, 26, side.z * 12 + side.x * 9);
    console.log(name, JSON.stringify({ done, seconds: +sim.toFixed(1), waited: +waited.toFixed(1), least, near, meters: path.length / 2, pose: { ...pose, traffic: pose.traffic.length } }));
    assert.ok(done, 'Vůz na ulici do 100 s nedojel');
    assert.ok(lights, 'Majáky a siréna při výjezdu zhasly');
    assert.ok(near > 0, 'Vůz se dotkl auta v provozu');
    assert.equal(pose.dent, 0, 'Vůz při výjezdu narazil');
    assert.ok(least >= 0.5, `Nejmenší mezera při výjezdu ${least.toFixed(2)} m`);
    await page.evaluate(() => { window.game.vehicles.tryExit(); });
    await waitForSim(page, 1, 30_000);
    await page.evaluate(() => { window.game.duty.finish(); });
    await page.waitForFunction(() => !window.game.duty.state, null, { timeout: 30000 });
    await page.evaluate(() => window.game.hud.closeDialog());
  }
  assert.deepEqual(errors, []);
  console.log('Výjezd bez chyb.');
} finally { await browser.close(); }
