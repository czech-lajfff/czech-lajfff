// Nárazy hráčova auta na vlastní fyzice do aut v provozu (#1347, `?carphys=1`): zezadu s návratem do pruhu, z boku, silný náraz a řada aut.
// GAME_URL=http://localhost:5174/ node tests/dev/car-crash.mjs [--bok] [--shots=složka]
import { mkdirSync } from 'node:fs';
import { launchBrowser } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
if (shots) mkdirSync(shots, { recursive: true });
const onlySide = process.argv.includes('--bok'); // jen náraz z boku
const browser = await launchBrowser({ longRun: false }), errors = [], fails = [];
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.setDefaultTimeout(0);
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/'); url.searchParams.set('quality', 'medium'); url.searchParams.set('carphys', '1');
await page.goto(url.href);
await startGame(page, { buttonTimeout: 300_000 });
await page.waitForFunction(() => window.game.physics.ready && window.game.roads.graph && window.game.vehicles.bores.length);
const check = (ok, text) => { console.log(`${ok ? 'OK ' : 'CHYBA'} ${text}`); if (!ok) fails.push(text); };
const shot = (name) => shots && page.screenshot({ path: `${shots}/${name}.png` });

await page.evaluate(async () => {
  const g = window.game, tr = g.roads.traffic, graph = g.roads.graph, p = g.player.pos, col = g.collision;
  tr.maxCars = 0;
  g.time.setDate?.(2026, 5, 10); g.time.seconds = 12 * 3600;
  let best = null;
  for (const e of graph.edgesNear(p.x, p.z, 700, (e) => graph.allowed(e, true, 'car'))) {
    const q = graph.edgePoints(e), x1 = q[q.length - 2], z1 = q[q.length - 1], len = Math.hypot(x1 - q[0], z1 - q[1]), h = Math.atan2(x1 - q[0], z1 - q[1]);
    let ok = len > 70;
    for (let s = 0; ok && s < len; s += 2) { const x = q[0] + Math.sin(h) * s, z = q[1] + Math.cos(h) * s, y = col.groundAt(x, z); ok = !y.bridge && !y.water && !col.resolve(x, z, 1.6, y.y + 0.5).hit; }
    if (ok && (!best || len > best.len)) best = { e, x: q[0], z: q[1], h, len };
  }
  window.street = best;
  g.player.spawn(best.x, best.z, best.h); await g.waitSim(0.5);
  const { Vehicle } = await import(/* @vite-ignore */ '/src/vehicles/Vehicles.ts');
  /** odklidí předchozí scénu, postaví stojící auta z provozu a hráčovo auto `back` metrů za první z nich */
  window.scene = async (at, back, speed, turn = 0) => {
    if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
    if (window.car) g.vehicles.removeVehicle(window.car);
    while (tr.cars.length) tr.removeCar(tr.cars.length - 1);
    window.hit = at.map((s) => tr.spawnAt(best.e, true, s, 0, 0, 'hatchback'));
    if (window.hit.some((c) => !c)) throw new Error('auto se nepostavilo');
    for (const c of window.hit) c.stunned = 60;
    await g.waitSim(0.1);
    const c = window.hit[0], h = c.h + turn, x = c.x - Math.sin(h) * back, z = c.z - Math.cos(h) * back;
    const v = new Vehicle('car', x, z, h, '#7a2230', false, 'estate'); v.paid = true; v.owned = true;
    g.vehicles.addVehicle(v, col.groundAt(x, z).y); g.player.spawn(x + 1.8, z, h); g.vehicles.enter(v); window.car = v;
    await g.waitSim(0.3); v.speed = speed;
    window.log = { most: 0, sink: 0 };
    clearInterval(window.timer);
    const watch = () => {
      window.log.most = Math.max(window.log.most, window.hit.filter((o) => o.crash?.body.alive).length);
      window.hit.forEach((o) => { window.log.sink = Math.max(window.log.sink, Math.abs(o.y - col.groundAt(o.x, o.z, o.y + 1).y)); });
    };
    window.timer = setInterval(watch, 50);
  };
  window.state = () => ({ log: window.log, own: !!g.vehicles.physicalCar, speed: window.car.speed, dmg: JSON.stringify(window.car.damage),
    cars: window.hit.map((c) => ({ x: +c.x.toFixed(2), z: +c.z.toFixed(2), y: +c.y.toFixed(2), v: +c.v.toFixed(2), phase: c.crash?.phase ?? null, live: !!c.crash?.body.alive, hit: +(c.crash?.hit ?? 0).toFixed(1), off: c.crash?.off, hazards: c.damage.hazards, here: tr.cars.includes(c) })) });
});
console.log('ulice', JSON.stringify(await page.evaluate(() => window.street)));
let b;
const scene = (...a) => page.evaluate((x) => window.scene(...x), a), sim = (s) => waitForSim(page, s, Math.max(30_000, (s) * 6000)), state = () => page.evaluate(() => window.state());
const report = (name, s) => console.log(name, JSON.stringify(s));

if (!onlySide) {
await scene([30], 11, 8); const a = await state();
check(a.own, 'hráčovo auto jede na vlastní fyzice');
await sim(1.2); b = await state(); report('zezadu', b); await shot('zezadu');
const moved = Math.hypot(b.cars[0].x - a.cars[0].x, b.cars[0].z - a.cars[0].z);
check(b.cars[0].phase === 'loose' && moved > 0.5, `náraz zezadu: auto odjelo o ${moved.toFixed(1)} m, náraz ${b.cars[0].hit} m/s`);
await page.keyboard.down('KeyS'); await sim(2); await page.keyboard.up('KeyS'); await sim(6); await shot('zezadu-navrat');
await sim(10); b = await state(); report('zezadu po 18 s', b);
check(!b.cars[0].here || (b.cars[0].phase === null && b.cars[0].v > 1), 'po střetu se vrátilo do pruhu a jede dál');
check(b.log.sink < 0.35, `auto drží na vozovce (nejvíc ${b.log.sink.toFixed(2)} m)`);

}
// zešikma zleva přes protější pruh; kolmo by v úzké ulici stálo hráčovo auto v parkujících
await scene([30], 7.5, 10, -0.5); await sim(1.2); b = await state(); report('z boku', b); await shot('z-boku');
check(!!b.cars[0].phase && Math.abs(b.cars[0].off?.side ?? 0) > 0.2, `náraz z boku zešikma: odstrčení do strany ${Math.abs(b.cars[0].off?.side ?? 0).toFixed(1)} m`);

if (!onlySide) {
await scene([42], 25, 19); await sim(5); b = await state(); report('silný', b); await shot('silny');
check(b.cars[0].phase === 'wreck' && b.cars[0].hazards, `silný náraz ${b.cars[0].hit} m/s: auto zůstalo stát s výstražnými světly`);

await scene([30, 35.5, 41, 46.5, 52, 57.5], 12, 20); await sim(3); b = await state(); report('řada', b); await shot('rada');
check(b.log.most >= 2 && b.log.most <= 4, `řada aut: najednou nejvýš ${b.log.most} dynamická`);
check(b.log.sink < 0.35, `auta drží na vozovce (nejvíc ${b.log.sink.toFixed(2)} m)`);
}
check(!errors.length, `konzole bez chyb ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
console.log(fails.length ? `Neprošlo ${fails.length}` : 'Hotovo');
process.exit(fails.length ? 1 : 0);
