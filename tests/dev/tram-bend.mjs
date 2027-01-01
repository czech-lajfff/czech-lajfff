// Tramvaj v ostrém oblouku: podvozky do 10 cm od koleje, články drží u sebe, cestující, pohled ze sedadla i řízený vůz.
// Snímky zblízka shora. GAME_URL=… PW_GL=mesa xvfb-run -a node tests/dev/tram-bend.mjs [složka] [--quality=ultra]
// [--foto] = jen snímky bez kontroly (srovnání se starší verzí)
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { checkRenderer, launchBrowser } from '../lib/browser.mjs';
import { clearWeather, fixClock } from '../lib/fixed-scene.mjs';
import { waitForUltra } from './lib/ultra-ready.mjs';
import { checkQuality, startGame } from '../lib/start-game.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2]?.startsWith('--') ? 'test-results/tram-bend' : process.argv[2] ?? 'test-results/tram-bend';
const quality = process.argv.find((a) => a.startsWith('--quality='))?.slice(10) ?? 'medium', photo = process.argv.includes('--foto');
mkdirSync(out, { recursive: true });
// linka, směr, typ vozu a místo středu vozu
const PLACES = [
  ['klarov-modern', '18', 1, 'modern', -1070, -600], ['karlovo-modern', '9', 1, 'modern', -157.6, 579.6], ['klarov-t3', '23', 1, 'short', -1079.6, -607.2], ['divadlo-modern', '18', 1, 'modern', -587.9, 669],
];
const browser = await launchBrowser(), errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await fixClock(page, [2026, 6, 15]);
  await page.goto(new URL(`?quality=${quality}`, process.env.GAME_URL ?? 'http://localhost:5173').href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 300_000, timeout: 600_000 });
  await checkQuality(page, quality);
  if (quality === 'ultra') console.log('Chybí v Ultra:', await waitForUltra(page, { timeoutMs: 400_000 }));
  await clearWeather(page);
  await page.evaluate(() => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.time.paused = true;
    g.city.realWeather = false; g.roads.traffic.enabled = false;
    document.querySelectorAll('#hud,#minimap,.hud').forEach((e) => { e.style.visibility = 'hidden'; });
  });
  const ready = () => page.waitForFunction(() => { const g = window.game, p = g.player.pos; return !g.world.missingAround(p.x, p.z).missing && !g.world.lodPending && !g.terrain.uploading; }, null, { timeout: 240_000 });
  /** odchylky podvozků od kolejí podle nakreslených článků */
  const measure = () => page.evaluate(() => {
    const g = window.game, wires = [...g.transitSys.overhead.nearby.values()].flat(), car = window.bendCar, seen = [];
    const near = (x, z) => Math.min(...wires.map(({ a, b }) => { const dx = b[0] - a[0], dz = b[2] - a[2], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - a[0] - t * dx, z - a[2] - t * dz); }));
    for (const node of [car.mesh, ...(car.extra ?? [])]) {
      const seat = node.userData.seat;
      if (!seat) return null;
      seat.poses.forEach((p, i) => { const s = seat.plan.sections[i]; for (const b of s.bogies) { const d = b - (s.z0 + s.z1) / 2; seen.push(near(p.x + Math.sin(p.h) * d, p.z + Math.cos(p.h) * d)); } });
    }
    return { bogies: seen.map((v) => +v.toFixed(3)), bent: car.mesh.userData.seat.bent, ultra: !!g.transitSys.ultra?.draws(car.mesh) };
  });
  for (const [name, line, dir, tram, x, z] of PLACES) {
    await page.evaluate(({ line, dir, tram, x, z }) => {
      const g = window.game, sys = g.transitSys;
      const l = sys.lines.find((v) => v.route.mode === 'tram' && v.route.short === line && v.variant.dir === dir);
      const car = sys.cars.find((c) => c.line === l && c.tram === tram) ?? sys.cars.find((c) => c.line === l);
      if (!car) throw Error(`Chybí vůz linky ${line}`);
      if (car.tram !== tram) throw Error(`Linka ${line} jede vozem ${car.tram}, ne ${tram}`);
      const nearest = l.track.project(x, z);
      window.bendCar = car; window.bendS = nearest.s + car.length / 2;
      for (const c of sys.cars) if (c !== car && c.kind === 'tram') c.s = c.line.track.length / 2 + 4000; // ostatní tramvaje mimo záběr
      g.player.spawn(x + 14, z + 4); g.player.avatar.root.visible = false;
      window.hold = () => { car.s = window.bendS; car.speed = 0; car.dwell = 999; car.stoppedAt = -1; };
      if (!window.holding) { const update = sys.update.bind(sys); sys.update = (dt) => { window.hold(); update(dt); }; window.holding = true; }
      g.rig.update = () => { const p = car.mesh.position; g.camera.up.set(0, 1, 0); g.camera.position.set(p.x + 7, p.y + 21, p.z + 7); g.camera.lookAt(p.x, p.y, p.z); g.roads.updateCull(g.camera.position); };
    }, { line, dir, tram, x, z });
    await page.waitForTimeout(400); await ready();
    await waitForSim(page, 2, Math.max(30_000, (2) * 6000));
    const m = photo ? null : await measure();
    await page.screenshot({ path: `${out}/${name}-${quality}.jpg`, quality: 90, timeout: 600_000 });
    console.log(name, JSON.stringify(m));
    if (photo) continue;
    assert.ok(m, `${name}: vůz není usazený`);
    assert.ok(Math.max(...m.bogies) < 0.1, `${name}: podvozek mimo kolej ${m.bogies}`);
    if (tram !== 'short') assert.ok(m.bent, `${name}: článkový vůz se neláme`);
    // průjezd obloukem: podvozky zůstanou na koleji, poloha neskáče
    const drive = await page.evaluate(async () => {
      const g = window.game, sys = g.transitSys, car = window.bendCar, s0 = window.bendS;
      let last = null, jump = 0;
      for (let d = -30; d <= 30; d += 0.5) { car.s = s0 + d; sys.place(car, g.player.pos); const p = car.mesh.position; if (last) jump = Math.max(jump, Math.hypot(p.x - last.x, p.z - last.z)); last = { x: p.x, z: p.z }; }
      car.s = s0; sys.place(car, g.player.pos);
      return jump;
    });
    assert.ok(drive < 0.9, `${name}: vůz v oblouku poskočil o ${drive.toFixed(2)} m`);
  }
  if (!photo) {
    // jízda ve voze: kamera ze sedadla a lidé ve článcích
    await page.evaluate(() => {
      const g = window.game, sys = g.transitSys, l = sys.lines.find((v) => v.route.short === '18' && v.variant.dir === 1 && v.route.mode === 'tram'), car = sys.cars.find((c) => c.line === l);
      delete g.rig.update;
      window.bendCar = car; window.bendS = l.track.project(-1070, -600).s + car.length / 2;
      window.hold = () => { car.s = window.bendS; car.speed = 0; car.dwell = 999; car.stoppedAt = -1; };
      g.player.spawn(-1056, -596);
      sys.update(1 / 60); g.economy.money = Math.max(g.economy.money, 1000);
      sys.board(car); sys.inside = true;
    });
    await page.waitForTimeout(1500); await ready(); await waitForSim(page, 2, Math.max(30_000, (2) * 6000));
    const eye = await page.evaluate(() => { const g = window.game, c = g.camera.position, seat = window.bendCar.mesh.userData.seat, p = seat.local(c.x, c.z); return { riding: g.transitSys.riding === window.bendCar, x: p.x, z: p.z, bent: seat.bent }; });
    await page.screenshot({ path: `${out}/sedadlo-${quality}.jpg`, quality: 90, timeout: 600_000 });
    console.log('sedadlo', JSON.stringify(eye));
    assert.ok(eye.riding && eye.bent && Math.abs(eye.x) < 1.1 && Math.abs(eye.z) < 15.5, 'kamera ze sedadla není uvnitř vozu');
    // vůz řízený hráčem
    await page.evaluate(() => {
      const g = window.game, sys = g.transitSys;
      sys.exit(sys.riding); window.hold = () => {};
      g.tramDriver.rank = () => 99; // všechny linky bez ohledu na praxi
      const l = g.tramDriver.lines().find((v) => v.track.project(-1079.6, -607.2).d < 4);
      if (sys.riding || !g.canTravel || !l) throw Error(`Směna nejde začít: ${JSON.stringify({ veze: !!sys.riding, venku: g.canTravel, linka: g.tramDriver.lines().map((v) => `${v.route.short}/${v.variant.dir} ${v.track.project(-1079.6, -607.2).d.toFixed(0)}`) })}`);
      g.tramDriver.start(l, 0);
    });
    await page.waitForFunction(() => window.game.tramDriver.shift, null, { timeout: 60_000 });
    await page.evaluate(() => {
      const g = window.game, sh = g.tramDriver.shift;
      sh.s = sh.line.track.project(-1079.6, -607.2).s + 15.5; sh.next = sh.line.stopS.findIndex((s) => s > sh.s + 30); sh.speed = 0;
      window.bendCar = { mesh: sh.mesh };
      g.rig.update = () => { const p = sh.mesh.position; g.camera.up.set(0, 1, 0); g.camera.position.set(p.x + 7, p.y + 21, p.z + 7); g.camera.lookAt(p.x, p.y, p.z); g.roads.updateCull(g.camera.position); };
    });
    await page.waitForTimeout(1500); await ready(); await waitForSim(page, 2, Math.max(30_000, (2) * 6000));
    const own = await measure(), layer = await page.evaluate(() => window.bendCar.mesh.layers.mask);
    await page.screenshot({ path: `${out}/rizeny-${quality}.jpg`, quality: 90, timeout: 600_000 });
    console.log('řízený vůz', JSON.stringify(own));
    assert.ok(own?.bent && Math.max(...own.bogies) < 0.1 && layer !== 1, 'řízený vůz není rozložený na článcích');
  }
  assert.deepEqual(errors, [], 'chyby v konzoli');
  console.log('OK');
} finally {
  await browser.close();
}
