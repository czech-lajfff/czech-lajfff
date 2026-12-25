// Život města: lampy v noci, déšť, sníh, mlha, chodci. Měří FPS, p95 snímku, draw cally a trojúhelníky.
// Použití: GAME_URL=http://localhost:5175/ node tests/dev/city.mjs [výstupní složka]
// Funguje i proti starší verzi bez window.game.city (scénáře počasí se pak přeskočí).
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results';
mkdirSync(out, { recursive: true });
const b = await launchBrowser();
const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message + '\n' + e.stack));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
await page.evaluate(() => { try { localStorage.clear(); } catch { /* ignore */ } });
await startGame(page);
await page.waitForTimeout(1500);

const ev = (fn, arg) => page.evaluate(fn, arg);
const log = (...a) => console.log(...a);

/** nastaví pozici, pohled, čas a počasí; pak změří */
async function scene(name, { lat, lon, yaw = 0, pitch = 0.05, hour = 12, weather = null, dist = null, wait = 2500 }) {
  const ok = await ev(({ lat, lon, yaw, pitch, hour, weather, dist }) => {
    const g = window.game;
    const M_LAT = 111132.954 - 559.822 * Math.cos(2 * 50.0875 * Math.PI / 180);
    const M_LON = 111412.84 * Math.cos(50.0875 * Math.PI / 180) - 93.5 * Math.cos(3 * 50.0875 * Math.PI / 180);
    const x = (lon - 14.4213) * M_LON, z = -(lat - 50.0875) * M_LAT;
    g.time.seconds = hour * 3600;
    g.player.spawn(x, z, yaw);
    g.rig.yaw = yaw;
    if ('pitch' in g.rig) g.rig.pitch = pitch;
    if (dist !== null && 'dist' in g.rig) g.rig.dist = dist;
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
    if (g.city && weather) g.city.weather.force(weather, 12, true);
    if (g.city && !weather) g.city.weather.force('clear', 12, true);
    if (g.city) g.city.lamps.on.value = g.city.lamps.on.value; // nech plynulé rozsvícení doběhnout
    return true;
  }, { lat, lon, yaw, pitch, hour, weather, dist });
  if (!ok) return null;
  await page.waitForTimeout(wait);
  const r = await ev(async () => {
    const g = window.game;
    const times = [];
    let last = performance.now();
    const t0 = last;
    await new Promise((res) => { const f = () => { const n = performance.now(); times.push(n - last); last = n; if (n - t0 < 3000) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
    times.sort((a, b) => a - b);
    const info = g.renderer.info.render;
    const c = g.city;
    return {
      fps: +(times.length / 3).toFixed(1),
      p95: +times[Math.floor(times.length * 0.95)].toFixed(1),
      calls: info.calls,
      tris: Math.round(info.triangles / 1000) + 'k',
      weather: c ? `${c.weather.type} ${c.weather.temp.toFixed(0)}°C wet ${c.weather.wet.toFixed(2)} snow ${c.weather.snowCover.toFixed(2)}` : '-',
      lamps: c ? { on: +c.lamps.on.value.toFixed(2), ...c.lamps.stats } : '-',
      peds: g.peds.count ?? g.peds.peds?.length,
      fog: Math.round(g.scene.fog.far),
      hud: document.getElementById('hud-weather')?.textContent ?? '',
    };
  });
  await page.screenshot({ path: `${out}/city-${name}.png` });
  log(name.padEnd(16), JSON.stringify(r));
  return r;
}

const OTS = { lat: 50.08745, lon: 14.42095 }; // Staroměstské náměstí
const KAR = { lat: 50.08627, lon: 14.41180 }; // Karlův most
const VAC = { lat: 50.08110, lon: 14.42790 }; // Václavské náměstí
const LET = { lat: 50.09550, lon: 14.42550 }; // Letná (moderní stožáry)

await scene('den-centrum', { ...OTS, yaw: Math.PI / 2, hour: 12 });
await scene('noc-centrum', { ...OTS, yaw: Math.PI / 2, hour: 21, wait: 5000 });
await scene('noc-most', { ...KAR, yaw: -Math.PI / 2 + 0.2, hour: 22, wait: 4000 });
await scene('noc-vaclavak', { ...VAC, yaw: 2.6, hour: 19, wait: 4000 });
await scene('noc-letna', { ...LET, yaw: Math.PI, hour: 23, wait: 4000 });
const hasCity = await ev(() => !!window.game.city);
if (hasCity) {
  await scene('dest-den', { ...VAC, yaw: 2.6, hour: 14, weather: 'rain', wait: 4000 });
  await scene('dest-noc', { ...VAC, yaw: 2.6, hour: 20, weather: 'rain', wait: 4000 });
  await scene('snih', { ...OTS, yaw: Math.PI / 2, hour: 10, weather: 'snow', wait: 6000 });
  await scene('mlha', { ...KAR, yaw: -Math.PI / 2 + 0.2, hour: 9, weather: 'fog', wait: 4000 });
  await scene('mlha-noc', { ...OTS, yaw: Math.PI / 2, hour: 18, weather: 'fog', wait: 4000 });
  // telefon: aplikace Počasí
  await ev(() => { const g = window.game; g.city.weather.force('cloudy', 12, true); });
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(300);
  await page.click('[data-a="weather"]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/city-telefon-pocasi.png` });
  const phone = await ev(() => document.getElementById('phone').innerText.split('\n').slice(0, 8).join(' | '));
  log('telefon', phone);
  await page.keyboard.press('Escape');
  // save a load počasí
  const sv = await ev(() => { const g = window.game; g.save(); const d = JSON.parse(localStorage.getItem('prague-life-save')); return d.weather ? { segs: d.weather.segs.length / 3, wet: d.weather.wet } : null; });
  log('save počasí', JSON.stringify(sv));
  // vozidla: přilnavost v dešti
  const grip = await ev(() => { const g = window.game; g.city.weather.force('rain', 12, true); g.city.weather.update(0.016, g.city.absHour); return { grip: +g.city.weather.grip.toFixed(2) }; });
  log('přilnavost v dešti', JSON.stringify(grip));
  // ambient: úrovně vrstev na různých místech
  for (const [n, p] of [['náměstí', OTS], ['most', KAR], ['letná', LET]]) {
    await ev((p) => { const g = window.game; const M_LAT = 111132.954 - 559.822 * Math.cos(2 * 50.0875 * Math.PI / 180); const M_LON = 111412.84 * Math.cos(50.0875 * Math.PI / 180) - 93.5 * Math.cos(3 * 50.0875 * Math.PI / 180); g.player.spawn((p.lon - 14.4213) * M_LON, -(p.lat - 50.0875) * M_LAT, 0); g.time.seconds = 13 * 3600; g.city.weather.force('clear', 6, true); }, p);
    await page.waitForTimeout(1200);
    const lv = await ev(() => { const a = window.game.city.ambience; const r = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +(+v).toFixed(2)])); return { env: r(a.env), levels: r(a.levels) }; });
    log('ambient ' + n, JSON.stringify(lv));
  }
}
log('chyby v konzoli:', errs.length ? errs.join('\n---\n') : 'žádné');
await b.close();
