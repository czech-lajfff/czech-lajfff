// Půlhodinová jízda hráče (simulovaný čas): vlastním autem, na kole a v MHD přes mosty a tunely, s couváním.
// Autopilot drží virtuální klávesy podle trasy silničního grafu; hlídá zaseknutí, propadnutí a chyby v konzoli.
// GAME_URL=http://localhost:5173/ node tests/dev/player-drive.mjs [výstup] [--car=900] [--bike=480] [--transit=420]
import { mkdirSync, writeFileSync } from 'node:fs';
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { launchBrowser, scenarioUrl, T } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const out = process.argv[2]?.startsWith('--') ? 'test-results/player-drive' : process.argv[2] ?? 'test-results/player-drive';
const arg = (k, d) => Number(process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d);
const seconds = { car: arg('car', 900), bike: arg('bike', 480), transit: arg('transit', 420) };
mkdirSync(out, { recursive: true });

// Okruh: Staré Město, Mánesův a Čechův most, Letenský tunel, Blanka, Strahovský tunel, mosty na jihu, Nuselský most.
const TOUR = [
  [50.0870, 14.4130], [50.0905, 14.4050], [50.0948, 14.4165], [50.0985, 14.4230], [50.0985, 14.4050], [50.0870, 14.3800],
  [50.1110, 14.4280], [50.0990, 14.4340], [50.0880, 14.3800], [50.0720, 14.3900], [50.0725, 14.4140], [50.0650, 14.4180],
  [50.0560, 14.4190], [50.0630, 14.4300], [50.0700, 14.4310], [50.0810, 14.4280],
].map(([a, b]) => toLocal(a, b));

const browser = await launchBrowser({ longRun: true });
let page;
const errors = [];
try {
page = await browser.newPage({ viewport: { width: arg('width', 480), height: Math.round(arg('width', 480) * 9 / 16) }, locale: 'cs-CZ', reducedMotion: 'reduce' });
page.setDefaultTimeout(120_000 * T);
const waitSim = (s) => waitForSim(page, s, Math.max(10_000, s * 3_000) * T);
const note = (m) => { errors.push(m); console.log('CHYBA', m); };
page.on('pageerror', (e) => note(`${e.message}\n${e.stack?.split('\n').slice(0, 6).join('\n')}`));
page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID/.test(m.text())) note(m.text().slice(0, 400)); });
await page.goto(scenarioUrl(`${process.env.GAME_URL ?? 'http://localhost:5173/'}?quality=low`).href);
await startGame(page, { timeout: 600_000, buttonTimeout: 600_000 });
await waitGameProgress(page, { timeout: 300_000 });

await page.evaluate(([x, z]) => {
  const g = window.game;
  g.onboarding.skip?.(); g.time.setDate(2026, 12, 15); g.city.weather.force('clear', 999, true); g.economy.money = 1e6;
  g.player.spawn(x, z, 0);
}, TOUR[0]);

// Pilot v stránce: běží před fyzikou vozidel v každém snímku.
await page.evaluate((tour) => {
  const g = window.game, clamp = (v) => Math.max(-1, Math.min(1, v));
  const P = window.__pilot = {
    mode: null, events: [], stats: {}, route: null, i: 0, leg: 0, slow: 0, reverse: 0, nextReverse: 90, stuckAt: [],
    prev: null, t: 0, below: 0, log(type, extra = {}) {
      const p = g.player.pos, c = g.vehicles.current?.pos ?? p;
      this.events.push({ type, mode: this.mode, t: +this.t.toFixed(1), at: [+c.x.toFixed(1), +c.y.toFixed(2), +c.z.toFixed(1)], ...extra });
    },
  };
  const release = () => { for (const k of ['KeyW', 'KeyS', 'KeyA', 'KeyD']) g.input.setVirtual(k, 0); };
  P.release = release;
  function plan(v) {
    for (let n = 0; n < tour.length; n++) {
      const [x, z] = tour[P.leg++ % tour.length];
      if (Math.hypot(x - v.pos.x, z - v.pos.z) < 150) continue;
      const r = g.roads.graph.routeXZ(v.pos.x, v.pos.z, x, z, P.mode === 'bike' ? 'bike' : 'car', 400);
      if (r && r.length > 100) { P.route = r; P.i = 0; return true; }
    }
    return false;
  }
  function at(r, s) {
    let i = 0;
    while (i < r.cum.length - 2 && r.cum[i + 1] < s) i++;
    const t = Math.max(0, Math.min(1, (s - r.cum[i]) / (r.cum[i + 1] - r.cum[i] || 1))), a = 2 * i;
    return { x: r.points[a] + (r.points[a + 2] - r.points[a]) * t, z: r.points[a + 1] + (r.points[a + 3] - r.points[a + 1]) * t };
  }
  function progress(v) {
    const r = P.route;
    let best = 1e9, s = 0, idx = P.i;
    for (let i = Math.max(0, P.i - 2); i < r.cum.length - 1 && r.cum[i] < r.cum[P.i] + 60; i++) {
      const ax = r.points[2 * i], az = r.points[2 * i + 1], dx = r.points[2 * i + 2] - ax, dz = r.points[2 * i + 3] - az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((v.pos.x - ax) * dx + (v.pos.z - az) * dz) / l2)), d = Math.hypot(v.pos.x - ax - dx * t, v.pos.z - az - dz * t);
      if (d < best) { best = d; s = r.cum[i] + Math.sqrt(l2) * t; idx = i; }
    }
    P.i = idx;
    return { s, off: best };
  }
  function drive(dt) {
    const v = g.vehicles.current;
    if (!v) return release();
    if (!P.route && !plan(v)) { P.log('bez-trasy'); P.leg++; return release(); }
    const { s, off } = progress(v), r = P.route, speed = Math.abs(v.speed);
    const st = P.stats[P.mode] ??= { dist: 0, bridge: 0, under: 0, reverse: 0, max: 0 };
    if (P.prev) {
      const step = Math.hypot(v.pos.x - P.prev.x, v.pos.z - P.prev.z);
      st.dist += step; st.max = Math.max(st.max, speed);
      if (step > Math.max(4, speed * dt * 3)) P.log('skok', { m: +step.toFixed(1) });
      if (Math.abs(v.pos.y - P.prev.y) > 0.8 + step) P.log('skok-vysky', { m: +(v.pos.y - P.prev.y).toFixed(2) });
    }
    P.prev = { x: v.pos.x, y: v.pos.y, z: v.pos.z };
    // Zem pod vozem ve stejné výškové vrstvě; v tunelu je správná podlaha trouby.
    const ground = g.collision.groundAt(v.pos.x, v.pos.z, v.pos.y + 0.8), r0 = P.route;
    if (ground.bridge) st.bridge += speed * dt;
    const under = !!v.bore || !!r0?.underground?.has(P.i);
    if (under) st.under += speed * dt;
    const below = !under && ground.y - v.pos.y > 0.5;
    P.below = below || v.pos.y < -15 ? P.below + dt : 0;
    if (P.below > 0.5) { P.log('pod-zemi', { zem: +ground.y.toFixed(2) }); P.below = -30; }
    if (s > r.length - 12 || off > 30) { P.route = null; if (off > 30) P.log('mimo-trasu', { m: +off.toFixed(0) }); return release(); }

    const look = 5 + speed * 0.7, a = at(r, s + look), far = at(r, s + look + 20);
    const heading = Math.atan2(a.x - v.pos.x, a.z - v.pos.z);
    let err = Math.atan2(Math.sin(heading - v.heading), Math.cos(heading - v.heading));
    const bend = Math.atan2(far.x - a.x, far.z - a.z) - heading;
    const want = Math.max(3, (P.mode === 'bike' ? 6 : 13) * (1 - Math.min(0.75, Math.abs(Math.atan2(Math.sin(bend), Math.cos(bend))) + Math.abs(err) * 0.7)));

    if (P.t > P.nextReverse && !P.reverse) { P.reverse = 4; P.nextReverse = P.t + 90; }
    if (P.reverse > 0) {
      P.reverse -= dt;
      if (v.speed < 0) st.reverse += speed * dt;
      g.input.setVirtual('KeyW', 0); g.input.setVirtual('KeyS', 1);
      g.input.setVirtual('KeyA', P.slow > 0 ? 0.5 : 0); g.input.setVirtual('KeyD', 0);
      if (P.reverse <= 0) { P.reverse = 0; P.slow = 0; }
      return;
    }
    g.input.setVirtual('KeyW', v.speed < want ? 1 : 0);
    g.input.setVirtual('KeyS', v.speed > want + 2 ? 0.7 : 0);
    g.input.setVirtual('KeyA', Math.max(0, clamp(err * 2))); g.input.setVirtual('KeyD', Math.max(0, clamp(-err * 2)));
    P.slow = speed < 0.6 ? P.slow + dt : 0;
    if (P.slow > 6) {
      const near = P.stuckAt.filter((q) => Math.hypot(q.x - v.pos.x, q.z - v.pos.z) < 8).length;
      P.stuckAt.push({ x: v.pos.x, z: v.pos.z });
      const profil = [];
      for (let k = -2; k <= 8; k += 1) {
        const x = v.pos.x + Math.sin(v.heading) * k, z = v.pos.z + Math.cos(v.heading) * k, at = g.collision.groundAt(x, z, v.pos.y + 0.8), top = g.collision.groundAt(x, z, 1e9);
        profil.push([k, +at.y.toFixed(2), +top.y.toFixed(2), at.bridge ? 'm' : '', at.water ? 'v' : ''].join(' ').trim());
      }
      P.log(near >= 2 ? 'zaseknuti' : 'zastaveni', { pokus: near + 1, smer: +v.heading.toFixed(2), trasa: +off.toFixed(1), profil });
      P.reverse = 3 + near;
      if (near >= 3) { // dál to nejde: přesun na pokračování trasy, ať jízda neskončí na jednom místě
        const n = at(r, s + 30), h = Math.atan2(at(r, s + 35).x - n.x, at(r, s + 35).z - n.z);
        v.pos.set(n.x, g.collision.groundAt(n.x, n.z, v.pos.y + 3).y, n.z); v.heading = h; v.speed = 0;
        P.prev = null; P.stuckAt.length = 0; P.reverse = 0; P.slow = 0; P.log('presun'); P.route = null; // jiný cíl, ať se jízda na místě netočí
      }
    }
  }
  const update = g.vehicles.update.bind(g.vehicles);
  g.vehicles.update = (dt, energy) => {
    if (P.mode && P.mode !== 'transit') { P.t += dt; drive(dt); }
    return update(dt, energy);
  };
}, TOUR);

const state = () => page.evaluate(() => {
  const g = window.game, P = window.__pilot, p = g.vehicles.current?.pos ?? g.player.pos;
  return { mode: g.player.mode, ui: g.input.uiOpen, current: g.vehicles.current?.kind ?? null, t: +P.t.toFixed(0), events: P.events.length,
    stats: P.stats[P.mode] && Object.fromEntries(Object.entries(P.stats[P.mode]).map(([k, v]) => [k, Math.round(v)])),
    at: [Math.round(p.x), Math.round(p.y * 10) / 10, Math.round(p.z)] };
});
const area = () => page.evaluate(async () => { const g = window.game; for (let i = 0; i < 1500 && !g.world.isAreaLoaded(g.player.pos.x, g.player.pos.z, 200); i++) await new Promise((r) => setTimeout(r, 200)); });
const enterCar = async () => {
  await page.evaluate(() => { const g = window.game; if (!g.ownCar.car) { g.ownCar.act('ownBuy', 'estate'); g.ownCar.act('ownConfirm'); } });
  await page.waitForFunction(() => !!window.game.ownCar.car, null, { timeout: 60_000 * T });
  await page.evaluate(() => { const g = window.game, v = g.ownCar.car, s = g.collision.freeSpot(v.pos.x + Math.cos(v.heading) * 2, v.pos.z - Math.sin(v.heading) * 2, 0.4, 6); if (s) g.player.spawn(s.x, s.z); g.vehicles.enter(v); });
};
const enterBike = async () => {
  await page.evaluate(() => { const g = window.game, c = g.vehicles.current; if (c) { c.speed = 0; g.player.spawn(c.pos.x + 3, c.pos.z); g.vehicles.current = null; g.player.mode = 'foot'; g.player.setVisible(true); } });
  await area();
  await page.waitForFunction(() => window.game.vehicles.vehicles.some((v) => ['bike', 'ebike'].includes(v.kind)), null, { timeout: 120_000 });
  await page.evaluate(() => { const g = window.game, p = g.player.pos, v = g.vehicles.vehicles.filter((v) => ['bike', 'ebike'].includes(v.kind)).sort((a, c) => Math.hypot(a.pos.x - p.x, a.pos.z - p.z) - Math.hypot(c.pos.x - p.x, c.pos.z - p.z))[0];
    const s = g.collision.freeSpot(v.pos.x + 1.5, v.pos.z, 0.4, 6); if (s) g.player.spawn(s.x, s.z); g.vehicles.enter(v); });
};

async function ride(mode, enter) {
  await area();
  await enter();
  await page.evaluate((mode) => { const P = window.__pilot; P.mode = mode; P.route = null; P.prev = null; P.t = 0; P.nextReverse = 60; P.stuckAt = []; }, mode);
  let lastEvents = await page.evaluate(() => window.__pilot.events.length), shots = 0, idle = 0, t = 0;
  while (t < seconds[mode]) {
    await waitSim(20);
    const now = await state();
    idle = now.t > t ? 0 : idle + 1; t = now.t;
    console.log(mode, JSON.stringify(now));
    if (now.events > lastEvents) {
      const fresh = await page.evaluate((n) => window.__pilot.events.slice(n), lastEvents);
      for (const e of fresh) console.log('  událost', JSON.stringify(e));
      if (fresh.some((e) => e.type !== 'zastaveni') && shots++ < 25) await page.screenshot({ path: `${out}/${mode}-${shots}.png` });
      lastEvents = now.events;
    }
    if (now.current === null || now.ui || idle) {
      // pokuta, zadržení, dialog: zapsat, zavřít a nasednout znovu
      await page.screenshot({ path: `${out}/${mode}-preruseni-${t}.png` });
      await page.evaluate(() => window.__pilot.log('preruseni', { mode_: window.game.player.mode, ui: window.game.input.uiOpen }));
      await page.keyboard.press('Escape');
      if (now.current === null) { await area(); await enter(); }
      if (idle > 3) { console.log(mode, 'jízda nepokračuje, konec části'); break; }
    }
  }
  await page.evaluate(() => { const P = window.__pilot; P.release(); P.mode = null; });
  await page.screenshot({ path: `${out}/${mode}-konec.png` });
}

async function transit() {
  await page.evaluate(() => { const g = window.game, c = g.vehicles.current; if (c) { c.speed = 0; g.vehicles.current = null; g.player.mode = 'foot'; g.player.setVisible(true); } });
  let t = 0, rides = 0;
  const lines = new Set();
  while (t < seconds.transit) {
    // nejbližší vůz MHD (pokaždé jiný druh linky), jinak přesun k další zastávce okruhu
    const got = await page.evaluate((used) => {
      const g = window.game, p = g.player.pos;
      const cars = g.transitSys.cars.filter((c) => c.mesh.visible && !c.temp && c.kind !== 'ferry' && !used.includes(c.line.route.short))
        .map((c) => ({ c, d: g.transitSys.distToCar(c, p.x, p.z) })).sort((a, b) => a.d - b.d);
      if (!cars.length) return null;
      g.transitSys.board(cars[0].c);
      return { kind: cars[0].c.kind, line: cars[0].c.line.route.short };
    }, [...lines]);
    if (!got) {
      const [x, z] = TOUR[++rides % TOUR.length];
      await page.evaluate(([x, z]) => window.game.player.spawn(x, z, 0), [x, z]);
      await area(); await waitSim(5); t += 5; lines.clear();
      continue;
    }
    lines.add(got.line);
    console.log('MHD nástup', JSON.stringify(got));
    for (let i = 0; i < 6 && t < seconds.transit; i++) {
      if (i === 2) await page.keyboard.press('KeyV');
      await waitSim(20); t += 20;
      console.log('transit', JSON.stringify(await state()));
    }
    await page.screenshot({ path: `${out}/transit-${++rides}.png` });
    await page.evaluate(() => {
      const g = window.game, car = g.transitSys.riding;
      if (car) g.transitSys.exit(car);
    });
    await waitSim(3);
    const after = await page.evaluate(() => {
      const g = window.game, p = g.player.pos, ground = g.collision.groundAt(p.x, p.z, p.y + 0.8);
      return { mode: g.player.mode, riding: !!g.transitSys.riding, dy: +(p.y - ground.y).toFixed(2), at: [Math.round(p.x), +p.y.toFixed(1), Math.round(p.z)] };
    });
    t += 3;
    console.log('MHD výstup', JSON.stringify(after));
    if (!after.riding && (after.mode !== 'foot' || after.dy < -0.5 || after.dy > 1.5)) await page.evaluate((a) => window.__pilot.log('mhd-vystup', a), after);
    if (after.riding) await page.evaluate(() => { const g = window.game; g.transitSys.riding && g.transitSys.exit(g.transitSys.riding, true); });
  }
}

  if (seconds.car) await ride('car', enterCar);
  if (seconds.bike) await ride('bike', enterBike);
  if (seconds.transit) await transit();
} catch (e) {
  errors.push(`skript: ${e.message}`);
  await page?.screenshot({ path: `${out}/chyba.png` }).catch(() => {});
} finally {
  const report = page
    ? await page.evaluate(() => ({ events: window.__pilot?.events ?? [], stats: window.__pilot?.stats ?? {} })).catch(() => ({ events: [], stats: {} }))
    : { events: [], stats: {} };
  writeFileSync(`${out}/report.json`, JSON.stringify({ ...report, errors }, null, 1));
  const count = {};
  for (const e of report.events) count[`${e.mode}:${e.type}`] = (count[`${e.mode}:${e.type}`] ?? 0) + 1;
  console.log('SOUHRN', JSON.stringify({ stats: report.stats, události: count, chybVKonzoli: errors.length }));
  await browser.close();
}
