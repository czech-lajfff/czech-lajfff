// Hráčovo auto na vlastní vrstvě kol ve hře (#1347, `?carphys=1`): rozjezd, brzda, zatáčka, ruční brzda, zeď, předmět,
// vystoupení. `--arcade` totéž s dnešní jízdou, `--tunnel` navíc Letenský tunel oběma směry (na Mese asi 5 minut).
// GAME_URL=http://localhost:5174/ node tests/dev/car-drive.mjs [--arcade] [--tunnel] [--shots=složka]
import { launchBrowser } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arcade = process.argv.includes('--arcade'), shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const browser = await launchBrowser({ longRun: false }), errors = [], fails = [];
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.setDefaultTimeout(0);
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/'); url.searchParams.set('quality', 'medium');
if (!arcade) url.searchParams.set('carphys', '1');
await page.goto(url.href);
await startGame(page, { buttonTimeout: 300_000 });
await page.waitForFunction(() => window.game.physics.ready && window.game.roads.graph && window.game.vehicles.bores.length);
const check = (ok, text) => { console.log(`${ok ? 'OK ' : 'CHYBA'} ${text}`); if (!ok) fails.push(text); };
const sim = (s) => waitForSim(page, s, Math.max(30_000, (s) * 6000));
const state = () => page.evaluate(() => {
  const g = window.game, v = g.vehicles.current ?? window.car, own = g.vehicles.physicalCar;
  return { x: v.pos.x, y: v.pos.y, z: v.pos.z, h: v.heading, speed: v.speed, pitch: v.pitch, lean: v.lean, own: !!own, slide: own?.wheels.slide ?? 0, mode: g.player.mode,
    ground: g.collision.groundAt(v.pos.x, v.pos.z, v.pos.y + 0.3).y, broken: v.damage.zones ? JSON.stringify(v.damage.zones) : JSON.stringify(v.damage) };
});
const hold = async (keys, s) => { for (const k of keys) await page.keyboard.down(k); await sim(s); for (const k of keys) await page.keyboard.up(k); return state(); };
// provoz a chodci by měření rušili
await page.evaluate(async () => {
  const g = window.game, graph = g.roads.graph, p = g.player.pos, col = g.collision;
  g.roads.traffic.maxCars = 0; g.roads.traffic.update = () => {};
  // nejdelší rovná ulice poblízku bez překážek
  let best = null;
  for (const e of graph.edgesNear(p.x, p.z, 700, (e) => graph.allowed(e, true, 'car'))) {
    const q = graph.edgePoints(e), x1 = q[q.length - 2], z1 = q[q.length - 1], len = Math.hypot(x1 - q[0], z1 - q[1]), h = Math.atan2(x1 - q[0], z1 - q[1]);
    let ok = len > 60;
    for (let s = 0; ok && s < len; s += 2) { const x = q[0] + Math.sin(h) * s, z = q[1] + Math.cos(h) * s, y = col.groundAt(x, z); ok = !y.bridge && !y.water && !col.resolve(x, z, 1.6, y.y + 0.5).hit; }
    if (ok && (!best || len > best.len)) best = { x: q[0], z: q[1], h, len };
  }
  window.street = best;
  g.player.spawn(best.x, best.z, best.h);
  await g.waitSim(0.5);
  const { Vehicle } = await import(/* @vite-ignore */ '/src/vehicles/Vehicles.ts');
  window.putCar = (x, z, h) => {
    if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
    if (window.car) g.vehicles.removeVehicle(window.car); // odstavené auto by překáželo
    const v = new Vehicle('car', x, z, h, '#7a2230', false, 'estate'); v.paid = true; v.owned = true;
    g.vehicles.addVehicle(v, col.groundAt(x, z).y); g.player.spawn(x + 1.8, z, h); g.vehicles.enter(v); window.car = v;
  };
  window.putCar(best.x + Math.sin(best.h) * 6, best.z + Math.cos(best.h) * 6, best.h);
});
console.log('ulice', JSON.stringify(await page.evaluate(() => window.street)));
await sim(1);
let a = await state();
check(a.mode === 'vehicle' && a.own === !arcade, `v autě, ${a.own ? 'vlastní fyzika' : 'arkáda'}`);
check(Math.abs(a.y - a.ground) < 0.06 && Math.abs(a.speed) < 0.1, `stojí na vozovce (rozdíl ${(a.y - a.ground).toFixed(3)} m)`);
let b = await hold(['KeyW'], 3);
check(b.speed > 6 && b.speed < 18, `rozjezd 3 s: ${(b.speed * 3.6).toFixed(0)} km/h, odchylka výšky ${(b.y - b.ground).toFixed(3)} m`);
if (shots) await page.screenshot({ path: `${shots}/auto-jizda.png` });
a = await hold(['KeyS'], 0.6); check(a.speed < b.speed - 2.5, `brzda 0,6 s: ${(a.speed * 3.6).toFixed(0)} km/h, klopení ${(a.pitch * 57.3).toFixed(1)}°`);
await sim(0.1);
await page.evaluate(() => { window.car.speed = 0; });
await sim(0.5); a = await state(); check(Math.abs(a.speed) < 0.5, `zastavení zvenčí: ${a.speed.toFixed(2)} m/s`);
b = await hold(['KeyS'], 2); check(b.speed < -1.5 && b.speed > -9, `couvání: ${(b.speed * 3.6).toFixed(0)} km/h`);
await page.evaluate(() => { const s = window.street; window.putCar(s.x + Math.sin(s.h) * 6, s.z + Math.cos(s.h) * 6, s.h); });
await sim(0.5); await hold(['KeyW'], 2.2); a = await state(); b = await hold(['KeyW', 'KeyA'], 0.7);
check(Math.sin(b.h - a.h) > 0.08, `zatáčka vlevo o ${(Math.asin(Math.sin(b.h - a.h)) * 57.3).toFixed(0)}°, náklon ${(b.lean * 57.3).toFixed(1)}°`);
// ruční brzda: zadní kola stojí, přední se točí dál (arkáda točí všemi stejně podle rychlosti a zastaví dřív)
await page.keyboard.down('Space'); await sim(0.2);
const turned = await page.evaluate(async () => {
  const w = window.car.model.wheels, a = w.map((o) => o.rotation.x); await window.game.waitSim(0.25);
  return w.map((o, i) => o.rotation.x - a[i]);
});
await sim(1); await page.keyboard.up('Space');
check(arcade ? Math.abs(turned[0] - turned[2]) < 0.05 : turned[0] > 1 && Math.abs(turned[2]) < 0.2, `ruční brzda: přední kolo se otočilo o ${turned[0].toFixed(1)} rad, zadní o ${turned[2].toFixed(1)} rad`);
// čelně do nejbližší zdi
const wall = await page.evaluate(async () => {
  const g = window.game, col = g.collision, s = window.street;
  for (let d = 10; d < s.len - 5; d += 3) for (const side of [1, -1]) {
    const x = s.x + Math.sin(s.h) * d, z = s.z + Math.cos(s.h) * d, h = s.h + side * Math.PI / 2, y = col.groundAt(x, z).y, r = col.rayDistance(x, z, x + Math.sin(h) * 30, z + Math.cos(h) * 30, y + 1);
    if (r > 6 && r < 28) { window.putCar(x, z, h); await g.waitSim(0.3); g.vehicles.current.speed = 9; return { x, z, h, r }; }
  }
  return null;
});
if (wall) {
  const before = await state(); await hold(['KeyW'], 3); a = await state();
  const far = (a.x - wall.x) * Math.sin(wall.h) + (a.z - wall.z) * Math.cos(wall.h);
  check(far < wall.r + 0.6 && Math.abs(a.speed) < 5, `zeď ${wall.r.toFixed(1)} m daleko: auto urazilo ${far.toFixed(1)} m, rychlost ${a.speed.toFixed(1)} m/s`);
  check(a.broken !== before.broken, 'náraz auto poškodil');
  check(Math.abs(a.lean) < 0.3 && Math.abs(a.pitch) < 0.3, `po nárazu stojí na kolech (náklon ${(a.lean * 57.3).toFixed(1)}°)`);
  b = await hold(['KeyS'], 1.5); check(b.speed < -0.8, `od zdi vycouvá: ${b.speed.toFixed(1)} m/s`);
} else console.log('zeď poblízku ulice nenalezena');
// předmět v cestě
const prop = await page.evaluate(async () => {
  const g = window.game, s = window.street, col = g.collision;
  window.putCar(s.x + Math.sin(s.h) * 5, s.z + Math.cos(s.h) * 5, s.h);
  const q = g.physics.props.find((q) => q.kind === 'crate' || q.kind === 'cone'); if (!q) return null;
  q.x = s.x + Math.sin(s.h) * 20; q.z = s.z + Math.cos(s.h) * 20; q.pos.set(q.x, col.groundAt(q.x, q.z).y + 0.41, q.z); window.box = q; window.box0 = q.pos.clone();
  await g.waitSim(0.5); return q.kind;
});
if (prop) { await hold(['KeyW'], 4); const moved = await page.evaluate(() => window.box.pos.distanceTo(window.box0)); check(moved > 1, `${prop} odstrčen o ${moved.toFixed(1)} m`); }
// Letenským tunelem oběma směry: řidič míří na osu 12 m před sebou, řízení jde přes stejný vstup jako u páčky
if (process.argv.includes('--tunnel')) for (const back of [false, true]) {
  const r = await page.evaluate(async (back) => {
    const g = window.game, bore = g.vehicles.bores[0];
    const line = back ? [...bore.axis].reverse() : [...bore.axis], [p, q] = line, h = Math.atan2(q.x - p.x, q.z - p.z);
    const at = { x: p.x - Math.sin(h) * 9, z: p.z - Math.cos(h) * 9 }; // rozjezd z místa kousek před ústím
    g.player.spawn(at.x + 3, at.z, h);
    for (let i = 0; i < 60 && g.world.missingAround(at.x, at.z).missing; i++) await g.waitSim(0.5);
    window.putCar(at.x, at.z, h); await g.waitSim(0.5);
    const total = line.slice(1).reduce((l, b, i) => l + Math.hypot(b.x - line[i].x, b.z - line[i].z), 0);
    let inside = 0, high = 0, tilt = 0, next = 1, t = 0; const v = window.car, end = line[line.length - 1];
    for (; t < 90 && Math.hypot(v.pos.x - end.x, v.pos.z - end.z) > 8; t += 0.05) {
      while (next < line.length - 1 && Math.hypot(line[next].x - v.pos.x, line[next].z - v.pos.z) < 12) next++;
      const err = Math.atan2(line[next].x - v.pos.x, line[next].z - v.pos.z) - v.heading, steer = Math.max(-1, Math.min(1, Math.atan2(Math.sin(err), Math.cos(err)) * 2.5));
      g.input.setPad('KeyA', Math.max(0, steer)); g.input.setPad('KeyD', Math.max(0, -steer)); g.input.setPad('KeyW', v.speed < 12 ? 0.7 : 0);
      await g.waitSim(0.05);
      if (v.bore) { inside++; const c = v.bore.contact(v.pos.x, v.pos.z, 0); if (c) high = Math.max(high, Math.abs(v.pos.y - c.y)); }
      tilt = Math.max(tilt, Math.abs(v.pitch), Math.abs(v.lean));
    }
    for (const k of ['KeyA', 'KeyD', 'KeyW']) g.input.setPad(k, 0);
    return { total, inside, high, tilt: tilt * 57.3, t, done: t < 90 };
  }, back);
  check(r.done && r.inside > 50 && r.high < 0.4 && r.tilt < 12, `tunel ${back ? 'zpět' : 'tam'}: ${r.total.toFixed(0)} m za ${r.t.toFixed(0)} s, od podlahy nejvýš ${r.high.toFixed(2)} m, náklon ${r.tilt.toFixed(1)}°`);
}
await hold(['Space'], 4);
await page.evaluate(() => { window.car.speed = 0; });
await waitForSim(page, 0.2, 30_000);
await page.evaluate(() => { window.game.vehicles.tryExit(); });
await waitForSim(page, 0.3, 30_000);
a = await state(); check(a.mode === 'foot' && !a.own, 'vystoupení, těleso auta zmizelo'); check(Math.abs(a.y - a.ground) < 0.06, 'zaparkované auto stojí na zemi');
await browser.close();
check(!errors.length, 'bez chyb v konzoli' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
if (fails.length) { console.log('NEPROŠLO'); process.exit(1); }
