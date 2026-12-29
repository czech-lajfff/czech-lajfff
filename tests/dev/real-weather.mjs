// Skutečné počasí (#176) nad uloženými odpověďmi Open-Meteo (tests/fixtures/weather), bez volání sítě: hra se spustí
// v uložené chvíli (posun Date.now), obloha, srážky, teplota, vítr a sníh odpovídají datům, aplikace Počasí ukazuje
// hodnoty v jednotkách, předpověď a zdroj. Bez sítě a s neodpovídajícím serverem běží klimatický model bez chyb,
// nastavení ho přepne a v automatizovaném prohlížeči se hra sítě sama neptá.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/real-weather.mjs [adresář pro snímky] [--only=snow,rain]
//          (PW_SWIFTSHADER=1 = softwarový WebGL; PW_BROWSER=firefox|webkit = jiný engine, Firefox pod xvfb-run)
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { firefox, webkit } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { engine, launchBrowser, soft } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'test-results/real-weather';
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
mkdirSync(out, { recursive: true });
const T = soft ? 5 : 1;
const b = engine === 'firefox' ? await firefox.launch({ firefoxUserPrefs: { 'webgl.force-enabled': true } })
  : engine === 'webkit' ? await webkit.launch()
  : await launchBrowser();
console.log('prohlížeč:', engine, b.version());
const base = process.env.GAME_URL ?? 'http://localhost:5174/';
const fails = [];
const check = (name, ok, info = '') => { console.log(`${ok ? '✔' : '✘'} ${name}${info ? ': ' + info : ''}`); if (!ok) fails.push(name); };
const API = (url) => url.origin === 'https://api.open-meteo.com';

/** spustí hru v chvíli `when` (s od 1. 1. 1970, null = teď) s odpovědí `reply` (objekt, 'hang' = server neodpoví) */
async function open({ when = null, reply = null, query = '?weather=real', offline = false }) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const page = await ctx.newPage();
  const errs = [], calls = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.route(API, (r) => {
    calls.push(r.request().url());
    if (reply && reply !== 'hang') return r.fulfill({ json: reply, headers: { 'access-control-allow-origin': '*' } });
  });
  await page.addInitScript(({ when, offline }) => {
    const now = Date.now.bind(Date), skew = when === null ? 0 : when * 1000 - now();
    Date.now = () => now() + skew;
    // WebKit bez plochy (Linux) hlásí offline i s funkční sítí, proto stav připojení určuje test
    Object.defineProperty(Navigator.prototype, 'onLine', { get: () => !offline });
  }, { when, offline });
  await page.goto(base + query);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  const t0 = Date.now();
  await startGame(page);
  await waitGameProgress(page, { timeout: 60000 * T });
  const g = {
    page, errs, calls, startMs: Date.now() - t0,
    ev: (fn, arg) => page.evaluate(fn, arg),
    sim: (s) => waitForSim(page, s, Math.max(30_000, (s) * 6000) * T),
    state: () => page.evaluate(() => {
      const w = window.game.city.weather;
      return { real: !!w.sample, kind: w.kind, p: { ...w.p }, temp: w.temp, wet: w.wet, snow: w.snowCover, dir: [w.windDir.x, w.windDir.y], view: window.game.scene.fog.far, cloudTh: window.game.sky.skyUniforms.uCover.value, sun: w.sunVisible, hemi: window.game.sky.hemi.intensity, hud: document.getElementById('hud-weather').textContent, date: window.game.time.today };
    }),
    phone: async () => {
      await page.evaluate(() => { const g = window.game; g.phone.toggle(true); document.querySelector('#phone [data-a="weather"]').click(); });
      const text = await page.evaluate(() => document.getElementById('phone').innerText);
      return text;
    },
    closePhone: () => page.evaluate(() => window.game.phone.toggle(false)),
    close: () => ctx.close(),
  };
  return g;
}

// snímky z nábřeží u Novotného lávky přes Vltavu na Karlův most a Hrad (VIEW = [x, z] hráče a cíle pohledu)
const VIEW = [-579, 392, -1500, -250];
// `vis` = dohlednost přepsaná v uložené odpovědi (husté mlhy se zachytit nepodařilo)
// úhrny se mezi hodinami plynule mění a na pomalém stroji se telefon otevře o minuty později: proto rozsahy
const SCENES = [
  { name: 'clear', hour: 17, kind: ['clear', 'partly'], ok: (s) => s.p.cloud < 0.3 && s.p.rain === 0 && s.p.fog === 0 && s.temp > 30, text: ['Open-Meteo.com', 'sucho'] },
  { name: 'rain', hour: 9, kind: ['rain'], ok: (s) => s.p.cloud > 0.95 && s.p.rain > 0.45 && s.p.rain < 0.7 && s.wet > 0.8 && Math.abs(s.temp - 10.1) < 0.6, text: [/déšť 2,[2-6] mm\/h/, 'mokré silnice', '(SZ)'] },
  { name: 'snow', hour: 9, kind: ['snow'], ok: (s) => s.p.snow > 0.4 && s.p.rain === 0 && s.snow === 1 && s.temp < -2, text: ['sněžení 0,5 cm/h', '14 cm sněhu', 'dohlednost'] },
  { name: 'storm-wind', hour: 10.5, kind: ['wind'], ok: (s) => s.p.wind > 0.8 && s.dir[0] > 0.5 && s.dir[1] < -0.3 && s.p.snow === 0, text: ['Vítr 7 m/s (JZ), nárazy 18 m/s'] },
  { name: 'overcast', hour: 10, vis: 250, kind: ['fog'], ok: (s) => s.p.fog > 0.9 && s.p.rain === 0 && s.view > 200 && s.view < 300, text: ['Mlha', 'dohlednost'] },
  { name: 'thunder', hour: 15, kind: ['thunder'], ok: (s) => s.p.rain > 0.95 && s.temp < 23, text: ['Bouřka', /déšť 1[3-5](,\d)? mm\/h/] },
];
for (const sc of SCENES.filter((s) => !only || only.includes(s.name))) {
  const reply = JSON.parse(readFileSync(new URL(`../fixtures/weather/${sc.name}.json`, import.meta.url), 'utf8'));
  if (sc.vis) { reply.current.visibility = sc.vis; reply.hourly.visibility.fill(sc.vis); }
  const g = await open({ when: reply.hourly.time[0] + sc.hour * 3600, reply });
  await g.sim(2);
  const s = await g.state();
  check(`${sc.name}: hra odpovídá datům`, s.real && sc.kind.includes(s.kind) && sc.ok(s), JSON.stringify({ kind: s.kind, ...Object.fromEntries(Object.entries(s.p).map(([k, v]) => [k, +v.toFixed(2)])), temp: +s.temp.toFixed(1), wet: +s.wet.toFixed(2), cover: +s.snow.toFixed(2) }));
  check(`${sc.name}: teplota v HUD`, s.hud.includes(`${Math.round(s.temp)} °C`), s.hud);
  check(`${sc.name}: mraky a světlo podle oblačnosti`, s.p.cloud > 0.95 ? s.cloudTh < 0.01 && s.sun < 0.1 && s.hemi > 1.4 : s.cloudTh > 0.7 && s.sun > 0.9, JSON.stringify({ th: +s.cloudTh.toFixed(2), sun: +s.sun.toFixed(2), hemi: +s.hemi.toFixed(2) }));
  const fx = await g.ev(() => {
    const w = window.game.city.weather, v = window.game.vehicles.wind, wave = window.game.water.uniforms.uWave.value;
    return { mean: w.windSpeed, gust: w.gustSpeed, now: w.windNow, vehicle: v.z, dir: [v.x, v.y], wave: wave.z, caps: wave.w };
  });
  check(`${sc.name}: vítr ve hře odpovídá datům (poryvy, vozidla, vlny)`, fx.now >= fx.mean * 0.7 && fx.now <= Math.max(fx.mean * 1.15, fx.gust + 0.5) && Math.abs(fx.vehicle - fx.now) < 0.5
    && Math.abs(fx.dir[0] - s.dir[0]) < 0.05 && Math.abs(fx.wave - 0.26 - fx.mean * 0.03) < 0.01 && (sc.name === 'storm-wind' ? fx.caps > 0.2 : fx.gust > 14 || fx.caps === 0), JSON.stringify(fx, (_, x) => (typeof x === 'number' ? +x.toFixed(2) : x)));
  if (sc.name === 'thunder') {
    // blesky přicházejí samy; pauzu do dalšího zkrátit a sledovat záblesk na obloze
    const flash = await g.ev(() => new Promise((done) => {
      const w = window.game.city.weather, u = window.game.sky.skyUniforms, end = performance.now() + 20000;
      let dist = 0, max = 0;
      const on = w.onStrike;
      w.onStrike = (k) => { dist = k.dist; on(k); };
      w.strikeIn = 0.05;
      const tick = () => { max = Math.max(max, u.uFlash.value); if ((dist && max > 0 && u.uFlash.value === 0) || performance.now() > end) { w.onStrike = on; done({ dist: Math.round(dist), max: +max.toFixed(2), after: u.uFlash.value }); } else requestAnimationFrame(tick); };
      tick();
    }));
    check('thunder: blesk se zábleskem, který pohasne', flash.dist >= 600 && flash.max > 0 && flash.after === 0, JSON.stringify(flash));
  }
  await g.ev(([x, z, tx, tz]) => {
    const G = window.game, yaw = Math.atan2(tx - x, tz - z);
    G.player.spawn(x, z, yaw); G.rig.yaw = yaw; G.rig.pitch = -0.04; G.rig.targetDistance = G.rig.distance = 4.5; G.rig.target.copy(G.player.pos); G.rig.snap();
    document.getElementById('hud-notify').innerHTML = '';
  }, VIEW);
  await g.page.waitForFunction(() => { const G = window.game; return G.world.missingAround(G.player.pos.x, G.player.pos.z).missing === 0 && G.world.lodPending === 0; }, null, { timeout: 120000 }).catch(() => {});
  await g.sim(1.5);
  await g.page.screenshot({ path: `${out}/${sc.name}.jpg`, quality: 88 });
  // Česká typografie (#438) dává mezi číslo a jednotku nezlomitelnou mezeru.
  const text = (await g.phone()).replace(/\s+/g, ' ');
  check(`${sc.name}: aplikace Počasí v jednotkách a se zdrojem`, [...sc.text, 'aktualizováno v'].every((t) => (t instanceof RegExp ? t.test(text) : text.includes(t))), text.replace(/\s+/g, ' ').slice(0, 330));
  await g.page.screenshot({ path: `${out}/${sc.name}-phone.jpg`, quality: 88 });
  check(`${sc.name}: jediný dotaz s pevnými souřadnicemi, bez chyb v konzoli`, g.calls.length === 1 && g.calls[0].includes('latitude=50.0875&longitude=14.4213') && !g.errs.length, g.errs.slice(0, 3).join(' | '));
  await g.close();
}

if (!only || only.includes('fallback')) {
  // bez sítě: žádný dotaz, klimatický model, aplikace to řekne
  let g = await open({ offline: true });
  await g.sim(1);
  check('bez sítě: klimatický model bez dotazu a chyb', !(await g.state()).real && !g.calls.length && !g.errs.length, g.errs.slice(0, 3).join(' | '));
  check('bez sítě: aplikace Počasí to řekne', (await g.phone()).includes('není dostupné'));
  await g.close();

  // server neodpovídá: start hry nečeká, dotaz se po 8 s zruší bez chyby
  g = await open({ reply: 'hang' });
  await g.page.waitForTimeout(10000);
  check('server neodpovídá: hra nečeká a běží dál', !(await g.state()).real && g.calls.length === 1 && !g.errs.length, `start ${g.startMs} ms, ${g.errs.slice(0, 3).join(' | ')}`);
  await g.close();

  // nastavení: podle klimatu a zpět
  const reply = JSON.parse(readFileSync(new URL('../fixtures/weather/snow.json', import.meta.url), 'utf8'));
  g = await open({ when: reply.hourly.time[0] + 9 * 3600, reply });
  const mode = async (m) => {
    await g.ev(() => window.game.openSettings());
    await g.page.selectOption('#set-weather', m);
    if (m === 'climate') await g.page.screenshot({ path: `${out}/settings.jpg`, quality: 88 });
    await g.page.click('#settings [data-act="close"]');
    await g.ev(() => window.game.setPaused(false));
    await g.sim(0.5);
    return (await g.state()).real;
  };
  const before = (await g.state()).real, climate = await mode('climate'), saved = await g.ev(() => JSON.parse(localStorage.getItem('prague-life-settings')).weather), back = await mode('real');
  check('nastavení přepne skutečné počasí a podle klimatu', before && !climate && saved === 'climate' && back, JSON.stringify({ before, climate, saved, back }));
  check('po přepnutí zpět stačí mezipaměť', g.calls.length === 1);
  // ručně nastavené hodiny (testy, ladění): klimatický model
  await g.ev(() => { window.game.time.setDate(2026, 7, 1); });
  await g.sim(0.5);
  check('ručně nastavené hodiny: klimatický model', !(await g.state()).real);
  check('nastavení: bez chyb v konzoli', !g.errs.length, g.errs.slice(0, 3).join(' | '));
  await g.close();

  g = await open({ query: '' });
  await g.sim(1);
  check('automatizovaný prohlížeč (testy, CI) sám síť nevolá', !g.calls.length && !(await g.state()).real);
  await g.close();
}

if (!only || only.includes('oznameni')) {
  // první návštěva: oznámení je vidět dřív, než odejde dotaz; po volbě „Podle klimatu“ neodejde žádný ani po obnovení
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ', reducedMotion: 'reduce' });
  const page = await ctx.newPage(), calls = [];
  await page.route(API, (r) => { calls.push(r.request().url()); return r.abort(); });
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'onLine', { get: () => true }));
  const ready = async (url) => {
    await page.goto(url);
    await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
    await page.waitForTimeout(3000);
  };
  const title = base + '?weather=real&title=1&quality=low';
  await ready(title);
  const note = page.locator('#weather-note');
  check('první návštěva: oznámení v nabídce, zatím bez dotazu', await note.isVisible() && /(?:^|\s)Open-Meteo\.com\.(?:\s|$)/.test(await note.innerText()) && !calls.length, String(calls.length));
  await page.screenshot({ path: `${out}/oznameni.jpg`, quality: 88 });
  await page.click('#settings-btn');
  await page.selectOption('#set-weather', 'climate');
  await page.click('#settings [data-act="close"]');
  check('podle klimatu: oznámení zmizí', !await note.isVisible());
  await ready(title);
  await startGame(page);
  await waitGameProgress(page, { timeout: 60000 * T });
  await page.waitForTimeout(3000);
  check('podle klimatu: žádný dotaz ani po obnovení a spuštění', !calls.length, String(calls.length));
  await page.evaluate(() => { const g = window.game; g.setSettings({ ...g.settings, weather: 'real' }); });
  await page.waitForTimeout(1000);
  check('výslovná volba skutečného počasí dotaz pošle', calls.length === 1, String(calls.length));
  await ctx.close();
}

await b.close();
if (fails.length) { console.error(`\nneprošlo: ${fails.join('; ')}`); process.exit(1); }
