// Auta C4b v prohlížeči: všechny karoserie zblízka (LOD0) i z dálky (LOD1) jako zaparkovaná auta stejné barvy
// (dávka `vehicles.parkedCars`), noční provoz se světly a majáky IZS, z letadla jen LOD1 (provoz i zaparkovaná),
// parkování → nástup → jízda (otáčení a natočení kol) → výstup, rozpočet aut provozu (≤ 15k trojúhelníků,
// LOD0 ≤ 16) v centru. Na konci chyby z konzole.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/car-shots.mjs [--out=test-results/cars] [--quality=medium]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', arg('quality') ?? 'medium');
const out = arg('out') ?? 'test-results/cars';
mkdirSync(out, { recursive: true });

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page);
await page.waitForFunction(() => !!window.game?.roads?.graph, null, { timeout: 120_000 });
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${info ? ' — ' + info : ''}`); if (!ok) failed++; };
const stats = () => page.evaluate(() => { const r = window.game.renderer.info.render; return `draw ${r.calls}, tris ${(r.triangles / 1000).toFixed(0)}k`; });
const settle = async (ms = 2000) => {
  await page.waitForFunction(() => { const g = window.game; return g.world.isAreaLoaded(g.player.pos.x, g.player.pos.z, 300); }, null, { timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(ms);
};
await page.evaluate(() => {
  const g = window.game;
  g.time.seconds = 12 * 3600; g.city.weather.force('clear', 48, true); g.economy.money = 100000; g.roads.nav.voice = false;
  g.roads.traffic.emergencyAt = Infinity;
  document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
});

// ---------- řada zaparkovaných aut všech karoserií (stejná barva) na Letenské pláni ----------
const BODIES = [['hatchback', 'car'], ['sedan', 'car'], ['estate', 'car'], ['suv', 'car'], ['van', 'van'], ['taxi', 'taxi'], ['police', 'van'], ['ambulance', 'van'], ['fire', 'van'], ['coupe', 'car']];
const row = await page.evaluate(async ({ BODIES }) => {
  const g = window.game, vm = g.vehicles;
  const V = vm.vehicles[0].constructor;
  // rovná volná plocha západně od letiště na Letné (bez budov a stromů do 40 m)
  const plane = vm.vehicles.find((v) => v.kind === 'plane');
  const rx = plane.home.x - 280, rz = plane.home.z + 370;
  g.player.spawn(rx, rz, 0);
  for (let k = 0; k < 300 && !g.world.isAreaLoaded(rx, rz, 300); k++) await new Promise((r) => setTimeout(r, 100));
  g.player.setVisible(false);
  window.__row = BODIES.map(([body, kind], i) => {
    const v = new V(kind, rx + (i - (BODIES.length - 1) / 2) * 3.0, rz, 0, '#2a6fb0', true, body);
    vm.addVehicle(v);
    return v;
  });
  return window.__row.map((v) => v.carSpec.body);
}, { BODIES });
check('řada aut: všechny karoserie', row.join() === BODIES.map((b) => b[0]).join(), row.join(', '));

const frame = async (name, { dist, yaw, pitch, target = [0, 0], night = false, wait = 1800 }) => {
  await page.evaluate(({ dist, yaw, pitch, target, night }) => {
    const g = window.game;
    g.time.seconds = (night ? 22 : 12) * 3600;
    const c = window.__row[Math.floor(window.__row.length / 2)];
    g.player.spawn(c.pos.x + target[0], c.pos.z + target[1], 0);
    g.player.setVisible(false);
    g.rig.setMode(dist, 1.0, false);
    g.rig.yaw = yaw; g.rig.pitch = pitch; g.rig.snap();
  }, { dist, yaw, pitch, target, night });
  await settle(wait);
  await page.screenshot({ path: `${out}/${name}.png` });
  const info = await page.evaluate(() => { const B = window.game.vehicles.parkedCars; return { n: B.count, lod0: B.lod0, tris: B.tris }; });
  console.log(`${name}: zaparkovaná ${info.n} (LOD0 ${info.lod0}), ${info.tris} trojúhelníků, ${await stats()}`);
  return info;
};

await frame('row-front', { dist: 16, yaw: Math.PI + 0.55, pitch: 0.18 });
await frame('row-rear', { dist: 16, yaw: 0.55, pitch: 0.18 });
const far = await frame('row-far-lod1', { dist: 55, yaw: Math.PI + 0.5, pitch: 0.3 });
check('z dálky (> 40 m) jen LOD1', far.lod0 === 0, `LOD0 ${far.lod0}`);
// zblízka každá karoserie (3/4 zepředu)
for (let i = 0; i < BODIES.length; i++) {
  await page.evaluate((i) => {
    const g = window.game, v = window.__row[i];
    g.player.spawn(v.pos.x, v.pos.z, 0); g.player.setVisible(false);
    g.rig.setMode(v.carSpec.length > 5.5 ? 10 : 7.5, 0.8, false);
    g.rig.yaw = Math.PI + 0.7; g.rig.pitch = 0.12; g.rig.snap();
  }, i);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/body-${BODIES[i][0]}.png` });
}
// dvě auta stejné barvy, různá karoserie: v dávce různé geometrie a různý obrys
const shape = await page.evaluate(() => {
  const B = window.game.vehicles.parkedCars, row = window.__row;
  const ids = row.slice(0, 4).map((v) => B.geometryId(v.carSpec.body, 0));
  const vis = [];
  for (let i = 0; i < B.count; i++) vis.push(B.bodyAt(i)?.body);
  return { ids, inBatch: row.every((v) => vis.includes(v.carSpec.body)), paint: row.slice(0, 4).every((v) => v.paint.getHexString() === row[0].paint.getHexString()) };
});
check('stejná barva, různé karoserie → různé geometrie v dávce', new Set(shape.ids).size === 4 && shape.paint && shape.inBatch, JSON.stringify(shape.ids));

// noc: řada aut s majáky v provozu (IZS) a světly aut na hlavní silnici
await frame('row-night', { dist: 16, yaw: Math.PI + 0.55, pitch: 0.18, night: true });

// ---------- parkování → nástup → jízda → výstup ----------
const drive = await page.evaluate(async () => {
  const g = window.game, vm = g.vehicles, v = window.__row[1];
  g.time.seconds = 12 * 3600;
  g.player.setVisible(true);
  g.player.spawn(v.pos.x - 2.5, v.pos.z, 0);
  await new Promise((r) => setTimeout(r, 300));
  const before = vm.parkedCars.count;
  g.rig.setMode(8, 2.2, true);
  vm.enter(v);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  // instance dávky na místě auta
  const m = new v.pos.constructor(), M = new (vm.parkedCars.mesh.matrixWorld.constructor)();
  const at = () => { let n = 0; for (let i = 0; i < vm.parkedCars.count; i++) { vm.parkedCars.mesh.getMatrixAt(vm.parkedCars.ids[i], M); m.setFromMatrixPosition(M); if (m.distanceTo(v.pos) < 0.05) n++; } return n; };
  return { before, inBatch: at(), detailed: v.isDetailed, current: vm.current === v, body: v.carSpec.body, wb: v.spec.wheelbase, seat: v.spec.seatY };
});
check('nástup: auto z dávky zmizí, ukáže se plný model', drive.current && drive.detailed && drive.inBatch === 0, JSON.stringify(drive));
await page.evaluate(() => { const g = window.game; g.rig.setMode(8, 2.2, true); });
await page.keyboard.down('KeyW');
await page.keyboard.down('KeyA');
await page.waitForTimeout(1600);
await page.screenshot({ path: `${out}/drive.png` });
const moving = await page.evaluate(() => {
  const v = window.game.vehicles.current, w = v.model.wheels;
  return { speed: v.speed, spin: w[2].rotation.x, steer: w[0].rotation.y, rearSteer: w[2].rotation.y, order: w[0].rotation.order, x: v.pos.x, z: v.pos.z };
});
await page.keyboard.up('KeyA');
await page.keyboard.up('KeyW');
check('jízda: kola se otáčejí, přední natočená, zadní ne', moving.speed > 3 && Math.abs(moving.spin) > 1 && Math.abs(moving.steer) > 0.05 && moving.rearSteer === 0 && moving.order === 'YXZ', JSON.stringify(moving));
await page.keyboard.down('Space');
await page.waitForFunction(() => Math.abs(window.game.vehicles.current?.speed ?? 0) < 1, null, { timeout: 15_000 }).catch(() => {});
await page.keyboard.up('Space');
const exit = await page.evaluate(async () => {
  const g = window.game, vm = g.vehicles, v = window.__row[1];
  vm.tryExit();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  let inBatch = false;
  for (let i = 0; i < vm.parkedCars.count; i++) if (vm.parkedCars.bodyAt(i)?.body === 'sedan') inBatch = true;
  return { mode: g.player.mode, current: !!vm.current, detailed: v.isDetailed, inBatch };
});
check('výstup: hráč pěšky, auto znovu v dávce zaparkovaných', exit.mode === 'foot' && !exit.current && !exit.detailed && exit.inBatch, JSON.stringify(exit));

// ---------- provoz v centru: rozpočet aut, noc se světly, IZS ----------
const [cx, cz] = toLocal(50.0790, 14.4300); // Wilsonova / Václavské nám. horní
const traffic = await page.evaluate(async ({ cx, cz }) => {
  const g = window.game, tr = g.roads.traffic;
  for (const v of window.__row) g.vehicles.removeVehicle(v);
  g.player.spawn(cx, cz, 0);
  g.player.setVisible(true);
  g.rig.setMode(6, 1.7, false);
  for (let k = 0; k < 300 && !g.world.isAreaLoaded(cx, cz, 400); k++) await new Promise((r) => setTimeout(r, 100));
  let maxTris = 0, maxLod0 = 0, maxN = 0;
  const bodies = new Set();
  for (let k = 0; k < 60; k++) {
    await new Promise((r) => setTimeout(r, 200));
    const B = tr.view.cars;
    maxTris = Math.max(maxTris, B.tris); maxLod0 = Math.max(maxLod0, B.lod0); maxN = Math.max(maxN, B.count);
    for (let i = 0; i < B.count; i++) bodies.add(B.bodyAt(i).body);
  }
  return { maxTris, maxLod0, maxN, bodies: [...bodies].sort() };
}, { cx, cz });
check('auta provozu: ≤ 15k trojúhelníků, LOD0 ≤ 16', traffic.maxTris <= 15000 && traffic.maxLod0 <= 16, JSON.stringify(traffic));
check('provoz: víc karoserií', traffic.bodies.length >= 4, traffic.bodies.join(', '));
await page.screenshot({ path: `${out}/traffic-day.png` });
console.log(`provoz ve dne: ${await stats()}`);
// noc: stojící auta různých karoserií a IZS s majáky na nejbližší silnici, pohled proti světlometům
const nightRow = await page.evaluate(async () => {
  const g = window.game, tr = g.roads.traffic, gr = g.roads.graph, p = g.player.pos;
  g.time.seconds = 22 * 3600;
  tr.view.beaconPhase = 0.05;
  const edges = gr.edgesNear(p.x, p.z, 250, (e) => (gr.d.edges.flags[e] & 1) !== 0 && gr.d.edges.len[e] > 75);
  if (!edges.length) return null;
  const e = edges[0], made = [];
  for (const [i, body] of ['hatchback', 'sedan', 'suv', 'estate', 'van', 'taxi'].entries()) {
    const c = tr.spawnAt(e, true, 8 + i * 7.5, 0, 0, body);
    if (c) { c.stunned = 1e9; c.brake = 1; made.push(c.spec.body); }
  }
  if (tr.izsCar) tr.izsCar.x += 5000;
  await new Promise((r) => setTimeout(r, 300));
  const z = tr.spawnEmergency('police', { edge: e, forward: true, s: 56, v: 0 });
  if (z) z.stunned = 1e9;
  const pt = { x: 0, z: 0, h: 0 };
  gr.pointAt(e, Math.min(gr.d.edges.len[e] - 2, 66), pt);
  const rx = -Math.cos(pt.h), rz = Math.sin(pt.h);
  g.player.spawn(pt.x + rx * 3, pt.z + rz * 3, 0);
  g.player.setVisible(false);
  g.rig.setMode(5, 1.6, false);
  g.rig.yaw = pt.h + Math.PI + 0.3; g.rig.pitch = 0.14; g.rig.snap();
  return { made, izs: !!z };
});
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/traffic-night.png` });
const night = await page.evaluate(() => { const tr = window.game.roads.traffic; return { lights: tr.view.carLights.count, izs: tr.izsCar?.izs ?? null, izsVisible: tr.view.izsVisible }; });
check('noc: světla aut a majáky IZS', night.lights > 0 && night.izsVisible, JSON.stringify({ ...night, row: nightRow }));
console.log(`provoz v noci: ${await stats()}`);
await page.evaluate(() => { const g = window.game, tr = g.roads.traffic; for (const c of tr.cars) c.stunned = 0; if (tr.izsCar) tr.izsCar.x += 5000; tr.view.beaconPhase = null; g.player.setVisible(true); });

// ---------- z letadla: provoz i zaparkovaná auta jen v LOD1 ----------
const air = await page.evaluate(async () => {
  const g = window.game, vm = g.vehicles, tr = g.roads.traffic;
  g.time.seconds = 12 * 3600;
  const p = vm.vehicles.find((v) => v.kind === 'plane');
  g.player.spawn(p.pos.x + 3, p.pos.z); vm.enter(p);
  // průlet nízko nad centrem (letadlo stojí ve vzduchu, simulace aut běží)
  p.airborne = true; p.pos.set(300, 120, 300); p.vel.set(0, 0, 0);
  let maxLod0 = 0, parkedLod0 = 0, n = 0;
  for (let k = 0; k < 15; k++) {
    await new Promise((r) => setTimeout(r, 150));
    p.pos.set(300, 120, 300); p.vel.set(0, 0, 0);
    maxLod0 = Math.max(maxLod0, tr.view.cars.lod0); parkedLod0 = Math.max(parkedLod0, vm.parkedCars.lod0); n = Math.max(n, tr.view.cars.count);
  }
  p.airborne = false; p.pos.set(p.home.x, 0, p.home.z); p.vel.set(0, 0, 0); p.speed = 0;
  vm.tryExit();
  return { maxLod0, parkedLod0, n };
});
check('z letadla jen LOD1 (provoz i zaparkovaná)', air.maxLod0 === 0 && air.parkedLod0 === 0, JSON.stringify(air));

if (errors.length) { console.log('chyby:\n  ' + errors.join('\n  ')); failed++; } else console.log('bez chyb v konzoli');
console.log(failed ? `✗ ${failed} kontrol selhalo` : '✓ vše v pořádku');
await browser.close();
process.exit(failed ? 1 : 0);
