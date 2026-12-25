// Vrstva kol hráčova auta (#1347) na skutečných ulicích: rovné úseky kolem hráče projede ve vlastním světě Rapieru
// s kolizemi města, bez kreslení a bez napojení na hru. Každý úsek jede dvakrát: karoserie mimo výškové pole (jak to má být)
// a s ním. GAME_URL=http://localhost:5174/ node tests/dev/car-city.mjs [--body=estate] [--kmh=40] [--at=x,z]
import { launchBrowser } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const browser = await launchBrowser(), errors = [], page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.setDefaultTimeout(0);
page.on('pageerror', (e) => errors.push(e.message));
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/'); url.searchParams.set('quality', 'medium');
await page.goto(url.href);
await startGame(page, { buttonTimeout: 300_000 });
await page.waitForFunction(() => window.game.roads.graph);
const res = await page.evaluate(async ({ body, kmh, at }) => {
  window.requestAnimationFrame = () => 0;
  const load = (p) => import(/* @vite-ignore */ p);
  const [{ PhysicsWorld }, { CityColliders }, { CarWheels }, { HullContact, createCarBody }, { carFromSpec }, { cityProbe }, { GRIP }, { BODY_SPECS }] = await Promise.all([
    'PhysicsWorld', 'CityColliders', 'car/CarWheels', 'car/carBody', 'car/carFromSpec', 'car/cityProbe', 'car/carModel'].map((f) => load(`/src/physics/${f}.ts`)).concat(load('/src/vehicles/carSpecs.ts')));
  const g = window.game, col = g.collision, graph = g.roads.graph, model = carFromSpec(BODY_SPECS[body]), speed = kmh / 3.6;
  const c = at ?? [g.player.pos.x, g.player.pos.z];
  for (let i = 0; i < 200; i++) { g.world.update(c[0], c[1], 50); await new Promise((r) => setTimeout(r, 10)); }
  const ph = new PhysicsWorld(() => true); await ph.load();
  const city = new CityColliders(ph, () => col), probe = cityProbe((x, z, y, o) => col.groundAt(x, z, y, o), () => GRIP.asphaltDry);
  const cost = [];
  function ride(pts, heading, length, groups) {
    const [x0, z0] = pts, y0 = col.groundAt(x0, z0).y;
    for (let i = 0; i < 400; i++) city.update(x0, y0, z0, 50);
    const b = createCarBody(ph.R, ph.world, model, x0, y0 + model.cg, z0), car = new CarWheels(model, b, probe), hull = new HullContact(model, b, probe);
    if (groups !== undefined) b.collider(0).setCollisionGroups(groups);
    b.setRotation({ x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) }, true);
    b.setLinvel({ x: Math.sin(heading) * speed, y: 0, z: Math.cos(heading) * speed }, true); car.reset(speed);
    const out = { along: 0, side: 0, tilt: 0, scrape: 0, impact: 0 }, fx = Math.sin(heading), fz = Math.cos(heading);
    for (let i = 0; i < (length / speed + 1.5) * 60 && out.along < length; i++) {
      const p = b.translation(), q = b.rotation(), dx = p.x - x0, dz = p.z - z0, side = dx * fz - dz * fx, yaw = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
      city.update(p.x, p.y - model.cg, p.z, 50);
      const err = Math.atan2(Math.sin(yaw - heading), Math.cos(yaw - heading));
      const t = performance.now();
      car.step({ pedal: Math.max(-1, Math.min(1, speed - car.forward)), handbrake: false, steer: Math.max(-1, Math.min(1, -(side * 0.15 + err) * 2)), device: 'gamepad' }, 1 / 60); hull.step(1 / 60);
      cost.push(performance.now() - t);
      ph.world.step();
      out.along = Math.max(out.along, dx * fx + dz * fz); out.side = Math.max(out.side, Math.abs(side));
      out.tilt = Math.max(out.tilt, Math.acos(Math.min(1, 1 - 2 * (q.x * q.x + q.z * q.z))) * 57.3);
      if (hull.touching) out.scrape++; out.impact = Math.max(out.impact, hull.impact);
    }
    ph.world.removeRigidBody(b);
    out.done = out.along >= length;
    return out;
  }
  const rides = [];
  for (const e of graph.edgesNear(c[0], c[1], 650, (e) => graph.allowed(e, true, 'car'))) {
    const p = graph.edgePoints(e), x1 = p[p.length - 2], z1 = p[p.length - 1], length = Math.hypot(x1 - p[0], z1 - p[1]);
    if (length < 45 || length > 200) continue;
    let straight = true, steep = 0, last = null;
    const h = Math.atan2(x1 - p[0], z1 - p[1]);
    for (let i = 0; i < p.length; i += 2) if (Math.abs((p[i] - p[0]) * Math.cos(h) - (p[i + 1] - p[1]) * Math.sin(h)) > 1) straight = false;
    if (!straight) continue;
    for (let s = 0; s <= length; s += 1) { const y = col.groundAt(p[0] + Math.sin(h) * s, p[1] + Math.cos(h) * s).y; if (last !== null) steep = Math.max(steep, Math.abs(y - last)); last = y; }
    const off = ride(p, h, length), on = ride(p, h, length, 0xffffffff);
    rides.push({ e, x: Math.round(p[0]), z: Math.round(p[1]), length: Math.round(length), steep: +steep.toFixed(2), name: graph.nameOf(e), off, on });
  }
  cost.sort((a, b) => a - b);
  return { rides, median: cost[cost.length >> 1], p95: cost[Math.floor(cost.length * 0.95)] };
}, { body: arg('body') ?? 'estate', kmh: Number(arg('kmh') ?? 40), at: arg('at')?.split(',').map(Number) });
await browser.close();
const { rides } = res, r1 = (o) => `${o.done ? 'dojelo' : 'STÁLO  '} náklon ${o.tilt.toFixed(1)}° bokem ${o.side.toFixed(2)} m, dotyků ${o.scrape}, náraz ${o.impact.toFixed(1)} m/s`;
for (const r of rides) if (!r.off.done || !r.on.done || r.off.tilt > 12 || r.off.impact > 1) console.log(`${r.name ?? '–'} [${r.x}, ${r.z}] ${r.length} m, nejvyšší schod ${r.steep} m\n   bez pole: ${r1(r.off)}\n   s polem:  ${r1(r.on)}`);
const count = (k, f) => rides.filter((r) => f(r[k])).length;
console.log(`úseků ${rides.length}; dojelo bez pole ${count('off', (o) => o.done)}, s polem ${count('on', (o) => o.done)}; kola a karoserie i s dotazy na zem: medián ${res.median.toFixed(2)} ms, p95 ${res.p95.toFixed(2)} ms`);
if (errors.length) console.log('CHYBY:\n' + errors.join('\n'));
const lost = rides.filter((r) => r.on.done && !r.off.done);
if (!rides.length || errors.length || lost.length) { console.log('NEPROŠLO'); process.exit(1); }
