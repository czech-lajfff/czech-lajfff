// #991 · near-plane obstruction checks at fixed Prague views and dynamic traffic.
import { startGame } from '../lib/start-game.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, soft } from '../lib/browser.mjs';

const out = process.argv.find(a => a.startsWith('--out='))?.slice(6) ?? 'test-results/camera-obstruction';
mkdirSync(out, { recursive: true });
const b = await launchBrowser({ longRun: true });
const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'medium');
await page.goto(url.href);
await checkRenderer(page);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * (soft ? 4 : 1) });
await startGame(page);
await page.waitForTimeout(1500 * (soft ? 4 : 1));
await page.evaluate(async () => {
  window.__cameraObstruction = await import('/src/player/cameraObstruction.ts');
  window.__probeCamera = g => {
    const V = g.camera.position.constructor;
    const eye = { x: g.rig.target.x, y: g.rig.target.y + g.rig.height, z: g.rig.target.z };
    const halfH = Math.tan(g.camera.fov * Math.PI / 360) * g.camera.near;
    const halfW = halfH * g.camera.aspect;
    const samples = [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];
    const boxes = g.rig.cameraObstacles?.(eye.x, eye.z, g.rig.distance + 2) ?? [];
    const rays = samples.map(([sx, sy]) => {
      const end = g.camera.localToWorld(new V(sx * halfW, sy * halfH, -g.camera.near));
      const length = end.distanceTo(new V(eye.x, eye.y, eye.z));
      const staticHit = g.collision.rayDistance3d(eye.x, eye.y, eye.z, end.x, end.y, end.z);
      const dynamicHit = boxes.reduce((best, box) => {
        const hit = window.__cameraObstruction.cameraBoxHitDistance(eye, end, box);
        return hit === null ? best : best === null ? hit : Math.min(best, hit);
      }, null);
      return { length, hit: staticHit === null ? dynamicHit : dynamicHit === null ? staticHit : Math.min(staticHit, dynamicHit) };
    });
    return {
      arm: Math.hypot(g.camera.position.x - eye.x, g.camera.position.y - eye.y, g.camera.position.z - eye.z),
      resolved: g.rig.arm.arm, blockers: boxes.length,
      rays: rays.map(r => ({ ...r, clear: r.hit === null || r.hit >= r.length - 0.015 })),
    };
  };
});

const waitArea = async ([x, z]) => page.waitForFunction(([x, z]) => {
  const g = window.game;
  return !g.world.missingAround(x, z).missing && !g.world.pendingApply;
}, [x, z], { timeout: 120000 * (soft ? 4 : 1) });
const setCamera = async ({ x, z, yaw, pitch = 0.25, distance = 6 }) => {
  await page.evaluate(({ x, z, yaw }) => window.game.player.spawn(x, z, yaw), { x, z, yaw });
  await waitArea([x, z]);
  return page.evaluate(({ x, z, yaw, pitch, distance }) => {
    const g = window.game;
    g.time.paused = true;
    g.player.spawn(x, z, yaw);
    g.rig.target.copy(g.player.pos);
    g.rig.height = 1.7;
    g.rig.yaw = yaw;
    g.rig.pitch = pitch;
    g.rig.follow = false;
    g.rig.firstPerson = false;
    g.rig.distance = g.rig.targetDistance = distance;
    g.rig.snap();
    g.rig.update(1 / 60);
    g.camera.updateMatrixWorld(true);
    return window.__probeCamera(g);
  }, { x, z, yaw, pitch, distance });
};

const obstruction = async (label, setup, expectedBlocker) => {
  const result = await setCamera(setup);
  if (expectedBlocker) {
    assert.ok(result.blockers > 0, `${label}: v záběru není překážka`);
    assert.ok(result.arm < setup.distance - 0.1, `${label}: rameno se před překážkou nezkrátilo (${result.arm} m)`);
  }
  assert.ok(result.rays.every(r => r.clear), `${label}: roh blízké roviny je za překážkou: ${JSON.stringify(result)}`);
  assert.ok(result.arm >= 0.85, `${label}: kamera se dostala do hráče (${result.arm} m)`);
  await page.screenshot({ path: `${out}/${label}.png` });
  console.log(`✓ ${label}: rameno ${result.arm.toFixed(2)} m, ${result.blockers} okolních objemů, near-plane bez zásahu`);
  return result;
};

await page.evaluate(async () => { window.game.time.setDate(2026, 12, 18); window.game.city.weather.force('clear', 999, true); });
// Wall / inward corner: Anežský klášter, same fixed slice as the existing #550 camera audit.
const wall = await obstruction('zed', { x: 135, z: -561, yaw: 0, pitch: 0.78, distance: 27 });
assert.ok(wall.arm < 27, `zeď rameno nezkrátila (${wall.arm})`);

// Seasonal market booth on Old Town Square; use its actual placed model footprint.
const booth = await page.evaluate(() => {
  const g = window.game, huts = g.landmarks.cameraStalls();
  if (!huts.length) throw Error('Vánoční trh nemá kamerové obrysy stánků');
  const h = huts[0], dx = 1, dz = 0, distance = 4;
  return { x: h.x - dx * distance, z: h.z - dz * distance, yaw: Math.atan2(-dx, -dz) };
});
await obstruction('stanek', { ...booth, distance: 6 }, true);

// Covered arcade at the documented Týnská school passage; the five rays may hit a pier but not the open passage.
const arcade = await page.evaluate(() => {
  const g = window.game;
  const hasArcade = g.collision.footprints.query(45, -3, 25).some(f => f.info.arcades?.length);
  if (!hasArcade) throw Error('V pevném pohledu na Týnskou není podloubí');
  return { x: 52, z: -3, yaw: Math.PI / 2 };
});
await obstruction('podloubi', { ...arcade, distance: 6 });

// A persistent test van is inserted on Mánesova so the camera sees the same real-sized obstacle every run.
const vanSpot = toLocal(50.0778, 14.4420);
const van = await page.evaluate(async ([x, z]) => {
  const g = window.game, { Vehicle } = await import('/src/vehicles/Vehicles.ts');
  const v = new Vehicle('van', x, z, 0, '#657782', true);
  g.vehicles.addVehicle(v);
  return { x: v.pos.x, z: v.pos.z, yaw: Math.PI, id: v.model.root.name };
}, vanSpot);
const vanTarget = { x: van.x, z: van.z - 4, yaw: van.yaw };
await obstruction('dodavka', { ...vanTarget, distance: 6 }, true);
await page.evaluate(() => {
  const g = window.game, v = g.vehicles.vehicles.find(v => v.model.root.name === 'vehicle:van' && v.persistent);
  if (v) g.vehicles.removeVehicle(v);
});

// A live tram on Národní: place the camera on its approach side, then verify all five near-plane probes.
const narodni = toLocal(50.08163, 14.41608);
const tram = await page.evaluate(([x, z]) => {
  const g = window.game;
  let nearest = null;
  for (const line of g.transitSys.lines.filter(l => l.route.mode === 'tram')) {
    for (let s = 0; s <= line.track.length; s += 3) {
      const [px, pz] = line.track.sample(s), d = Math.hypot(px - x, pz - z);
      if (!nearest || d < nearest.d) nearest = { line, s, x: px, z: pz, d };
    }
  }
  if (!nearest || nearest.d > 25) throw Error(`Na Národní není kolej (nejbližší ${nearest?.d.toFixed(1)} m)`);
  const car = g.transitSys.cars.find(c => c.kind === 'tram' && c.line === nearest.line);
  if (!car) throw Error('Chybí vozidlo tramvaje v GTFS provozu');
  // Přistavíme skutečný model a polohu z místní GTFS trasy do pevného záběru; běžná update smyčka mu dá pohyb.
  car.s = nearest.s;
  car.next = car.line.stopS.findIndex(s => s > nearest.s);
  if (car.next < 0) car.next = car.line.stopS.length;
  car.dwell = 0; car.speed = 6.5; car.temp = true;
  g.time.seconds = 12 * 3600;
  g.player.spawn(x, z, 0);
  g.transitSys.update(1 / 30);
  const body = g.transitSys.roadBodies().find(c => c.id === car.mesh.uuid);
  if (!body) throw Error('GTFS tramvaj se po aktualizaci nevykreslila');
  g.transitSys.update = () => {}; // hold one moving frame in the fixed scene while the camera is measured
  const dx = Math.sin(body.h), dz = Math.cos(body.h);
  return { x: body.x - dx * 20, z: body.z - dz * 20, yaw: Math.atan2(-dx, -dz), tram: body.id, speed: body.speed };
}, narodni);
assert.ok(tram.speed > 0.1, 'tramvaj není v pohybu');
await page.evaluate(({ x, z }) => window.game.player.spawn(x, z, 0), tram);
const tramResult = await obstruction('tramvaj', { ...tram, distance: 30 }, true);
assert.ok(tramResult.arm < 30, 'tramvaj rameno kamery nezkrátila');

// Browser-level return-speed check with a deterministic temporary obstruction and no world segments.
const recovery = await page.evaluate(() => {
  const g = window.game, rig = g.rig, oldRay = rig.collision.rayDistance3d, oldBoxes = rig.cameraObstacles;
  rig.collision.rayDistance3d = () => null;
  const x = g.player.pos.x, z = g.player.pos.z, yaw = Math.PI;
  rig.target.copy(g.player.pos);
  rig.distance = rig.targetDistance = 6; rig.snap(); rig.pitch = 0.25; rig.yaw = yaw;
  rig.cameraObstacles = () => [{ x, y: g.player.pos.y, z: z + 3, heading: 0, length: 1.4, width: 3, bottom: g.player.pos.y, top: g.player.pos.y + 2.4 }];
  rig.update(1 / 60);
  const blocked = rig.arm.arm;
  rig.cameraObstacles = () => [];
  const deltas = [];
  for (let i = 0; i < 60; i++) { const before = rig.arm.arm; rig.update(1 / 60); deltas.push(rig.arm.arm - before); }
  rig.collision.rayDistance3d = oldRay;
  rig.cameraObstacles = oldBoxes;
  return { blocked, deltas, end: rig.arm.arm };
});
assert.ok(recovery.blocked < 3.2, `testovací překážka rameno nezkrátila: ${recovery.blocked}`);
assert.ok(recovery.deltas.every(d => d >= 0 && d <= 3.2 / 60 + 1e-8), `návrat ramene poskočil: ${JSON.stringify(recovery)}`);
assert.ok(recovery.end > recovery.blocked + 0.3, `rameno se nevrací: ${JSON.stringify(recovery)}`);
console.log(`✓ plynulý návrat: největší krok ${(Math.max(...recovery.deltas) * 100).toFixed(2)} cm/snímek`);

assert.deepEqual(errors, [], `Chyby v konzoli: ${errors.join('\n')}`);
console.log('✓ bez chyb v konzoli');
await b.close();
