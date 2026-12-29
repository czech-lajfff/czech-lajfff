// Vzdálený provoz v noci (F5 A4): snímky (Letná, Hrad, Vyšehrad a průlet v noci, Letná ve dne), draw cally vrstvy
// v noci a ve dne, CPU čas update(), příprava dat, žádný nový program shaderu při prvním zobrazení (warmup) a chyby
// v konzoli. Kontrola „bez světel ve vzduchu“: vybrané úseky v načtených dlaždicích leží na zemi nebo mostě
// (collision.groundAt), nejvýš pár decimetrů od vozovky.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/night-traffic.mjs [výstupní složka] [--only=letna,castle,vysehrad,flight,day]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { loadavg } from 'node:os';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const out = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'test-results/night-traffic';
mkdirSync(out, { recursive: true });
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const want = (k) => !only || only.includes(k);
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', 'medium');
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
const ev = (f, a) => page.evaluate(f, a);
const wait = (ms) => page.waitForTimeout(ms);
console.log(`load average: ${loadavg().map((v) => v.toFixed(2)).join(' ')}`);

await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page);
await page.waitForFunction(() => window.game?.roads?.nightTraffic?.ready, null, { timeout: 120_000 });
const prep = await ev(() => ({ ...window.game.roads.nightTraffic.perf, far: window.game.roads.loadPerf.prep?.far, via: window.game.roads.loadPerf.via }));
console.log(`příprava: úseky a mřížka ${prep.far?.toFixed(1)} ms (${prep.via}), výšky ${prep.heightMs.toFixed(1)} ms v ${prep.heightFrames} snímcích (nejvíc ${prep.heightMaxMs.toFixed(2)} ms), vrcholů ${prep.vertices}`);

const setHour = (h) => ev((h) => {
  const g = window.game;
  g.time.setDate(2026, 12, 10); g.time.seconds = h * 3600; g.time.paused = true;
  g.city.weather.force('clear', 48, true);
}, h);
/** pěšky na (lat, lon), pohled z první osoby na (tlat, tlon) */
const view = async (lat, lon, tlat, tlon, pitch = 0.04, dist = 3) => {
  const [x, z] = toLocal(lat, lon), [tx, tz] = toLocal(tlat, tlon);
  await ev(([x, z, yaw, pitch, dist]) => {
    const g = window.game;
    if (g.vehicles.current) { const v = g.vehicles.current; v.vel.set(0, 0, 0); v.speed = 0; v.airborne = false; g.vehicles.tryExit(); }
    g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = pitch;
    g.rig.targetDistance = dist; g.rig.distance = dist; g.rig.firstPerson = true; g.rig.target.copy(g.player.pos); g.rig.snap();
  }, [x, z, Math.atan2(tx - x, tz - z), pitch, dist]);
  await page.waitForFunction(() => { const w = window.game.world, p = window.game.player.pos; return w.isAreaLoaded(p.x, p.z, 600) && w.lodPending === 0; }, null, { timeout: 60_000 }).catch(() => {});
  await wait(2500);
};
const shot = async (n) => { await ev(() => { document.getElementById('hud-notify').innerHTML = ''; }); await page.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 85 }); console.log('  snímek', `${out}/${n}.jpg`); };

/** draw cally vrstvy (přímo její kreslení: celkový počet mezi snímky mění dočítání okolí a chodci), CPU čas update() a počet vybraných vrcholů */
const measure = () => ev(async () => {
  const g = window.game, nt = g.roads.nightTraffic, pts = nt.points;
  const frames = (n) => new Promise((r) => { const f = () => (--n ? requestAnimationFrame(f) : r()); requestAnimationFrame(f); });
  await frames(3);
  let drawn = 0, rendered = 0;
  // jmenovatel jsou vykreslení hlavní scény: info.render.frame roste i s pomocnými průchody (mapa světla lamp)
  const orig = pts.onAfterRender, before = g.scene.onBeforeRender;
  pts.onAfterRender = () => { drawn++; };
  g.scene.onBeforeRender = (...args) => { rendered++; before.apply(g.scene, args); };
  await frames(4);
  pts.onAfterRender = orig;
  g.scene.onBeforeRender = before;
  return { on: pts.visible, calls: g.renderer.info.render.calls, layerCalls: drawn / Math.max(1, rendered), avgMs: nt.perf.avgMs, maxMs: nt.perf.maxMs, selected: nt.perf.selected, refreshMs: nt.perf.refreshMs };
});

/** vybrané úseky v načtených dlaždicích: výška světla proti vozovce (terén nebo most) */
const airCheck = () => ev(() => {
  const g = window.game, nt = g.roads.nightTraffic;
  const buf = nt.points.geometry.attributes.position.data, a = buf.array, S = buf.stride;
  const n = nt.points.geometry.drawRange.count;
  let tested = 0, high = 0, low = 0, worst = 0;
  for (let v = 0; v < n; v += 2) {
    const x = a[v * S], y = a[v * S + 1], z = a[v * S + 2];
    if (!g.world.isAreaLoaded(x, z, 1)) continue;
    const gr = g.collision.groundAt(x, z, y).y;
    const d = y - 0.65 - gr;
    tested++;
    if (d > 0.5) { high++; worst = Math.max(worst, d); }
    if (d < -0.5) low++;
  }
  return { tested, high, low, worst };
});

const programs = () => ev(() => window.game.renderer.info.programs.length);

if (want('letna')) {
  // Letná (Hanavský pavilon) s výhledem na Staré Město a nábřeží
  await setHour(12);
  await view(50.09445, 14.41545, 50.0870, 14.4210, 0.06, 3);
  const p0 = await programs();
  const day = await measure();
  check(!day.on && day.layerCalls === 0, `Letná ve dne: vrstva ${day.on ? 'viditelná' : 'skrytá'}, ${day.layerCalls} draw callů`);
  await shot('letna-day');
  await setHour(21);
  await wait(1500);
  const night = await measure();
  const p1 = await programs();
  check(night.on && night.layerCalls === 1, `Letná ve 21:00: ${night.layerCalls} draw call vrstvy, celkem ${night.calls}, vybraných vrcholů ${night.selected}, výběr ${night.refreshMs.toFixed(2)} ms`);
  console.log(`  výběr: ${await ev(() => { const p = window.game.roads.nightTraffic.perf; return `${p.refreshes}×, poslední ${p.refreshMs.toFixed(2)} ms, nejvíc ${p.refreshMaxMs.toFixed(2)} ms`; })}`);
  check(p1 === p0, `bez nového programu při prvním zobrazení (${p0} → ${p1})`);
  check(night.avgMs < 0.1, `CPU vrstvy ${night.avgMs.toFixed(3)} ms na snímek (max ${night.maxMs.toFixed(3)} ms)`);
  const air = await airCheck();
  check(air.high === 0, `světla ve vzduchu: ${air.high} z ${air.tested} úseků nad vozovkou o víc než 0,5 m (nejvíc ${air.worst.toFixed(2)} m), pod vozovkou ${air.low}`);
  await shot('letna-night');
}
if (want('castle')) {
  await setHour(21);
  // vyhlídka ze Strahovské zahrady pod Hradem k Malé Straně a Starému Městu
  await view(50.08680, 14.39200, 50.0870, 14.4210, 0.12, 3);
  const m = await measure();
  check(m.layerCalls === 1, `Hrad ve 21:00: ${m.layerCalls} draw call vrstvy, celkem ${m.calls}`);
  await shot('castle-night');
}
if (want('vysehrad')) {
  await setHour(21);
  // Vyšehrad (západní hradby nad Podskalím) k nábřeží a Novému Městu
  await view(50.06330, 14.41700, 50.0760, 14.4150, 0.08, 3);
  const m = await measure();
  check(m.layerCalls === 1, `Vyšehrad ve 21:00: ${m.layerCalls} draw call vrstvy, celkem ${m.calls}`);
  await shot('vysehrad-night');
}
if (want('flight')) {
  await setHour(21);
  for (const alt of [250, 600]) {
    // nad Letnou s pohledem na jih přes Staré Město
    const [x, z] = toLocal(50.0975, 14.42);
    await ev(({ x, z, alt }) => {
      const g = window.game;
      const v = g.vehicles.current ?? g.vehicles.vehicles.find((v) => v.kind === 'plane');
      if (!g.vehicles.current) { g.rig.firstPerson = false; g.player.spawn(v.pos.x + 3, v.pos.z); g.vehicles.enter(v); }
      // letadlo zastavené ve vzduchu (snímek a měření bez pádu)
      g.vehicles.update = () => {};
      v.heading = 0; v.pos.set(x, alt, z); v.quat.setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, Math.PI);
      v.vel.set(0, 0, 0); v.airborne = true; v.throttle = 0; g.rig.target.copy(v.pos); g.rig.yaw = 0; g.rig.pitch = 0.3; g.rig.snap();
    }, { x, z, alt });
    await wait(4000);
    const m = await measure();
    check(m.layerCalls === 1, `průlet ${alt} m ve 21:00: ${m.layerCalls} draw call vrstvy, celkem ${m.calls}, vybraných vrcholů ${m.selected}`);
    await shot(`flight-${alt}-night`);
  }
}
if (want('day')) {
  await setHour(13);
  await wait(500);
  const m = await measure();
  check(!m.on && m.layerCalls === 0, `ve 13:00: vrstva ${m.on ? 'viditelná' : 'skrytá'}, ${m.layerCalls} draw callů`);
}
check(errors.length === 0, `chyby v konzoli: ${errors.length}${errors.length ? '\n  ' + errors.slice(0, 5).join('\n  ') : ''}`);
console.log(`load average: ${loadavg().map((v) => v.toFixed(2)).join(' ')}`);
await browser.close();
process.exit(failed ? 1 : 0);
