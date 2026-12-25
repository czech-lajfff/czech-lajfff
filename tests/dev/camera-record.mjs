// Záznam kamery ze stejných tras pro srovnání dvou verzí: centrum, úzká ulice, schody, auto, tramvaj.
// Simulace se krokuje pevným časem 1/30 s, takže klip je plynulý i na softwarovém vykreslování a trasa nezávisí na stroji.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/camera-record.mjs <výstup> [--scenes=centrum,auto] [--seconds=12] [--quality=low] [--dry]
// --dry projede trasy bez vykreslování a vypíše jen ujetou vzdálenost (ověření nové trasy za pár sekund).
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const option = (name, fallback) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const out = process.argv[2]?.startsWith('--') || !process.argv[2] ? 'test-results/camera-record' : process.argv[2];
const seconds = Number(option('seconds', 12)), FPS = 30;
const SCENES = {
  centrum: { from: [50.0868, 14.4212], to: [50.0846, 14.4229] },
  ulice: { from: [50.0868, 14.4207], to: [50.0851, 14.4212], run: true },
  svah: { from: [50.08905, 14.4022], to: [50.0893, 14.3988] },
  // schody z Kampy na Karlův most (KAMPA_STAIRS), kudy silniční graf nevede
  schody: { from: [50.0867432, 14.4088821], stairs: true, ahead: 1 },
  auto: { from: [50.0762, 14.4141], to: [50.0816, 14.4185], car: true },
  tramvaj: { from: [50.0815, 14.4145], tram: true },
};
const dry = process.argv.includes('--dry');
const chosen = option('scenes', Object.keys(SCENES).join(',')).split(',');

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page);
  // stejná náhoda v obou verzích: chodci a provoz začínají stejně
  await page.addInitScript(() => { let s = 1421; Math.random = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0) >>> 0) / 4294967296; });
  const url = gameUrl();
  url.searchParams.set('quality', option('quality', 'low'));
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 * T });
  await startGame(page);
  await clearWeather(page);
  for (const name of chosen) {
    const scene = SCENES[name], dir = `${out}/${name}`;
    if (!dry) mkdirSync(dir, { recursive: true });
    const from = toLocal(...scene.from), to = scene.to ? toLocal(...scene.to) : null;
    await page.evaluate(([x, z]) => window.game.player.spawn(x, z, 0), from);
    await page.waitForFunction(([x, z]) => { const g = window.game; return !g.world.missingAround(x, z).missing && !g.world.pendingApply && g.roads.graph; }, from, { timeout: 180_000 * T });
    const info = await page.evaluate(async ({ scene, from, to }) => {
      const g = window.game, { Polyline } = await import('/src/core/util.ts');
      const state = window.__record = { scene, path: null, at: 0, time: 0 };
      if (scene.stairs) {
        const st = g.bridges.kampaStairs, end = r => [r.bx, r.bz];
        state.path = new Polyline([st[0].ax, st[0].az + 6, st[0].ax, st[0].az, ...end(st[0]), ...end(st[1]), ...end(st[2]), ...end(st[6])]);
        const [x, z, heading] = state.path.sample(0);
        g.player.spawn(x, z, heading); g.rig.yaw = heading;
      }
      if (to) {
        const route = g.roads.graph.routeXZ(from[0], from[1], to[0], to[1], scene.car ? 'car' : 'foot');
        if (!route) throw new Error('trasa nenalezena');
        state.path = new Polyline(route.points);
        const [x, z, heading] = state.path.sample(1);
        g.player.spawn(x, z, heading);
        g.rig.yaw = heading;
        if (scene.car) {
// vždy stejný vůz v obou verzích, ne první, který zrovna stojí v seznamu
          const Vehicle = g.vehicles.vehicles[0].constructor;
          const car = new Vehicle('car', x, z, heading, '#2f5f9e', true);
          car.paid = true;
          g.vehicles.addVehicle(car);
          car.pos.set(x, g.collision.groundAt(x, z).y, z); car.heading = heading; car.speed = 0;
          g.player.spawn(x + Math.cos(heading) * 2, z - Math.sin(heading) * 2, heading + 1.5);
          g.rig.yaw = heading + 1.5;
          state.car = car;
        }
      }
      if (scene.tram) {
        const near = g.transitSys.cars.filter(c => c.kind === 'tram' && c.mesh.visible)
          .sort((a, b) => a.mesh.position.distanceTo(g.player.pos) - b.mesh.position.distanceTo(g.player.pos))[0];
        if (!near) throw new Error('tramvaj nenalezena');
        g.transitSys.board(near);
      }
      g.rig.target.copy(g.player.pos); g.rig.snap();
      await g.waitSim(1);
      g.renderer.setAnimationLoop(null);
      return { length: state.path?.length ?? 0 };
    }, { scene, from, to });
    if (dry) await page.evaluate(() => { const g = window.game; g.__render ??= g.renderer.render; g.renderer.render = () => {}; });
    const track = [];
    for (let i = 0; i < seconds * FPS; i++) {
      const shot = await page.evaluate(([dt, dry]) => {
        const g = window.game, s = window.__record, key = (k, v) => g.input.setVirtual(k, v);
        const turn = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
        s.time += dt;
        if (s.path && !s.car) {
          const { x, z } = g.player.pos;
          s.at = Math.max(s.at, s.path.project(x, z).s);
          const [tx, tz] = s.path.sample(s.at + (s.scene.ahead ?? 3));
          const error = turn(g.rig.yaw, Math.atan2(tx - x, tz - z));
          g.rig.yaw += Math.max(-1.8 * dt, Math.min(1.8 * dt, error * 4 * dt));
          key('KeyW', 1); key('ShiftLeft', s.scene.run ? 1 : 0);
        } else if (s.car) {
          if (s.time > 1 && !g.vehicles.current) g.vehicles.enter(s.car);
          if (g.vehicles.current) {
            const { x, z } = s.car.pos, back = s.time > 11;
            s.at = Math.max(s.at, s.path.project(x, z).s);
            const [tx, tz] = s.path.sample(s.at + 6 + Math.abs(s.car.speed) * 0.6), error = turn(s.car.heading, Math.atan2(tx - x, tz - z));
            const [, , ahead] = s.path.sample(s.at + 22), want = Math.abs(turn(s.car.heading, ahead)) > 0.4 ? 6 : 14;
            key('KeyW', !back && s.time > 2 && s.car.speed < want ? 1 : 0);
            key('KeyS', back || s.car.speed > want + 1.5 ? 1 : 0);
            key('KeyA', back ? 0 : Math.max(0, Math.min(1, error * 2))); key('KeyD', back ? 0 : Math.max(0, Math.min(1, -error * 2)));
          }
        } else if (s.scene.tram && s.time > 6 && !s.outside) { s.outside = true; g.input.press('KeyV'); }
        g.frame(performance.now(), dt);
        const { x, z } = g.player.pos;
        return { x, y: g.player.pos.y, z, image: dry ? null : g.renderer.domElement.toDataURL('image/jpeg', 0.86).split(',')[1] };
      }, [1 / FPS, dry]);
      track.push([shot.x, shot.z, shot.y]);
      if (!dry) writeFileSync(`${dir}/${String(i).padStart(4, '0')}.jpg`, Buffer.from(shot.image, 'base64'));
    }
    const moved = [];
    for (let i = FPS; i < track.length; i += FPS) moved.push(Math.hypot(track[i][0] - track[i - FPS][0], track[i][1] - track[i - FPS][1]).toFixed(1));
    console.log(name, `trasa ${info.length.toFixed(0)} m, posun po sekundách:`, moved.join(' '), `výška ${track[0][2].toFixed(1)} → ${track.at(-1)[2].toFixed(1)} m`);
    await page.evaluate(() => {
      const g = window.game;
      if (g.__render) g.renderer.render = g.__render;
      for (const k of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ShiftLeft']) g.input.setVirtual(k, 0);
      if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
      if (g.transitSys.riding) g.transitSys.exit(g.transitSys.riding);
      g.renderer.setAnimationLoop(t => { g.frame(t); });
    });
  }
  console.log(errors.length ? `Chyby v konzoli:\n${errors.join('\n')}` : 'bez chyb v konzoli');
  if (errors.length) process.exitCode = 1;
} finally { await browser.close(); }
