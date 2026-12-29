// Hlavní nádraží: kolejiště a nástupiště shora, z perónu s vlakem, ze zhlaví a v noci. node tests/dev/rail-yard.mjs [složka] [seznam] --quality=
import { mkdirSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser, checkRenderer } from '../lib/browser.mjs';
import { captureScreenshot } from '../lib/screenshot.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { runInPage, waitForSim } from '../lib/sim-wait.mjs';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--')), quality = process.argv.find((a) => a.startsWith('--quality='))?.slice(10) ?? 'medium';
const out = args[0] ?? 'test-results/rail-yard'; mkdirSync(out, { recursive: true });
/** osa nádraží: s = podél na sever, o = napříč k Vinohradům */
const at = (s, o) => [1080 + 0.42 * s + 0.9075 * o, 480 - 0.9075 * s + 0.42 * o];
// [kamera s, o, výška nad terénem], [cíl s, o, výška], linka vlaku u nástupiště, hodina
const VIEWS = {
  shora: [[330, 30, 60], [130, 10, 0], 'S9', 13],
  peron: [[165, 14, 2.5], [60, 26, 1.6], 'S9', 13],
  hrana: [[40, 26.6, 2.3], [-20, 23.8, 1.4], 'S9', 13],
  vlak: [[45, 17, 2.2], [-12, 22.6, 1.1], 'S9', 13],
  zhlavi: [[-262, -6, 9], [-120, 0, 0], 'S9', 13],
  podchod: [[-14, 33.6, 2.6], [-36, 36.6, 0.9], 'S9', 8],
  noc: [[165, 14, 2.5], [60, 26, 1.6], 'S9', 22],
};
const browser = await launchBrowser(), page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' }), errors = [];
page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); else if (m.text().startsWith('u podchodu')) console.log(m.text()); });
await fixClock(page, [2026, 6, 15]);
await page.goto((process.env.GAME_URL ?? 'http://localhost:5173/') + '?quality=' + quality);
await checkRenderer(page);
await startGame(page, { buttonTimeout: 300000, timeout: 600000 });
await clearWeather(page);
await page.evaluate(() => { const g = window.game; g.time.setDate(2026, 6, 15); g.time.paused = true; g.city.realWeather = false; g.player.avatar.root.visible = false; document.querySelectorAll('#hud,#minimap,.hud').forEach((e) => { e.style.visibility = 'hidden'; }); });
for (const name of (args[1] ?? Object.keys(VIEWS).join()).split(',')) {
  const [cam, aim, line, hour] = VIEWS[name];
  const info = await page.evaluate(({ c, t, line, hour, h }) => {
    const g = window.game, tr = g.transitSys;
    g.time.seconds = hour * 3600;
    g.player.spawn(c[0], c[1]);
    // vlak linky stojí uprostřed nástupiště
    const l = tr.lines.find((q) => q.route.short === line && q.variant.dir === 0), i = l.variant.stops.findIndex((s) => s.name === 'Praha hlavní nádraží'), car = tr.cars.find((q) => q.line === l);
    if (car) { car.s = Math.min(l.track.length, l.stopS[i] + 39); car.speed = 0; car.dwell = 1e9; car.next = i + 1; car.placed = false; }
    g.rig.update = () => {
      const G = g.collision.terrain, y = G.heightAt(c[0], c[1]);
      g.camera.up.set(0, 1, 0); g.camera.position.set(c[0], y + h[0], c[1]); g.camera.lookAt(t[0], G.heightAt(t[0], t[1]) + h[1], t[1]); g.roads.updateCull(g.camera.position);
    };
    return { linka: l.route.short, stojiNa: l.track.sample(l.stopS[i]).map((v) => +v.toFixed(1)), vuz: !!car };
  }, { c: at(cam[0], cam[1]), t: at(aim[0], aim[1]), h: [cam[2], aim[2]], line, hour });
  await page.waitForFunction(() => { const g = window.game, p = g.player.pos; return !g.world.missingAround(p.x, p.z).missing && !g.terrain.uploading && g.world.pendingApply === 0; }, null, { timeout: 240000 });
  await page.evaluate(() => { window.game.city.lamps.pump(Infinity); });
  await runInPage(page, ({ id }) => {
    window.__pageJob.start(id);
    import('/src/render/ultraMode.ts').then(async ({ ultraMode }) => {
      if (ultraMode.active) await ultraMode.settled();
      window.__pageJob.ok(id, true);
    }, (error) => window.__pageJob.fail(id, error));
  });
  await waitForSim(page, 1, 60_000);
  await page.waitForTimeout(1500);
  // příchozí po jednom za sekundu, ať je na snímku celá cesta od podchodu (jinak chodí jednotlivě po desítkách sekund)
  if (name === 'podchod') await page.evaluate(async ([x, z]) => {
    const g = window.game, S = g.stopPeople, a = [...S.active.values()].filter((q) => q.pl.yard?.ref === '5').sort((p, q) => Math.hypot(p.pl.x - x, p.pl.z - z) - Math.hypot(q.pl.x - x, q.pl.z - z))[0];
    if (!a) { console.log('u podchodu žádné nástupiště'); return; }
    // všichni z podchodu, na který míří kamera (jinak vychází každý z toho nejblíž svému místu)
    const exits = a.pl.yard.exits, exit = [...exits].sort((p, q) => Math.hypot(p[0] - x, p[1] - z) - Math.hypot(q[0] - x, q[1] - z))[0], own = S.exitNear, first = S.group.list.length;
    S.exitNear = () => exit;
    for (let i = 0; i < 6; i++) { S.addWaiter(a, true); await g.waitSim(1.2); }
    S.exitNear = own;
    console.log('u podchodu', JSON.stringify({ exit, zastavka: [a.pl.x, a.pl.z], predtim: first, prichozi: S.group.list.filter((p) => p.arrive).map((p) => [+p.x.toFixed(1), +p.z.toFixed(1)]) }));
  }, at(-33.5, 36.3));
  const r = await page.evaluate(() => { const g = window.game, t = g.telemetry.snapshot(); return { kvalita: g.settings.quality, calls: t.calls, tris: t.triangles }; });
  await captureScreenshot(page, { path: `${out}/${name}.png` });
  console.log(name, JSON.stringify({ ...info, ...r }));
}
console.log(errors.length ? `CHYBY V KONZOLI:\n${errors.join('\n')}` : 'bez chyb v konzoli');
await browser.close();
process.exit(errors.length ? 1 : 0);
