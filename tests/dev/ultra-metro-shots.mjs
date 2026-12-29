// Vůz metra zevnitř při jízdě: snímky z pohledu cestujícího a měření scény.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ultra-metro-shots.mjs [složka] [--quality=ultra] [--lines=A,C] [--hours=8,22] [--date=2026-10-13]; bez GPU PW_GL=mesa pod xvfb-run
import { mkdirSync, writeFileSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { arg, pos } from './lib/fixed-views.mjs';
import { installQuiet } from './lib/quiet.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const quality = arg('quality', 'ultra'), out = pos[0] ?? `test-results/ultra-metro-shots/${quality}`;
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true }), page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' }), errors = [], metrics = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID|WebGL: /.test(m.text())) errors.push(m.text()); });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', quality);
await page.goto(url.href);
await checkRenderer(page);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
await startGame(page, { buttonTimeout: 60_000 * T });
// město se nekreslí: se softwarovým vykreslením by na něj čekání před nástupem trvalo desítky minut
await installQuiet(page); await page.evaluate(() => { window.__quiet = true; });
// počasí a oblečení lidí se po skoku data ustálí až v dalších snímcích
await page.evaluate((d) => { const g = window.game; g.time.setDate(...d); g.economy.buyTicket('24h'); g.hud.notify = () => {}; }, arg('date', '2026-10-13').split('-').map(Number));
await waitForSim(page, 5, 60_000);
if (quality === 'ultra') await page.waitForFunction(() => window.game.metro.ultraCar, null, { timeout: 120_000 }).catch(() => console.log('metro Ultra v této verzi není'));
// pohledy: cestující ze hry, podél vozu dopředu a dozadu, detail lavice a dveří
const VIEWS = { hra: null, 'hra-3s': null, vuz: [[-0.25, 1.65, 3.2], [0.1, 1.25, -4]], dozadu: [[0.3, 1.6, -3.4], [-0.2, 1.3, 6]], lavice: [[-0.5, 1.35, 0.9], [1.1, 0.75, -0.9]], dvere: [[-0.7, 1.5, -1.2], [1.3, 1.25, -2.4]] };
for (const line of arg('lines', 'A,C').split(',')) for (const hour of arg('hours', '8,22').split(',').map(Number)) {
  await page.evaluate(([l, h]) => {
    const g = window.game, st = g.transit.metroStations, from = st.find((s) => s.lines[0] === l), to = st.find((s) => s !== from && s.lines.includes(l));
    g.time.seconds = h * 3600; g.metro.start(from, to, g.metro.route(from, to));
  }, [line, hour]);
  await page.waitForFunction(() => !!window.game.metro.ride, null, { timeout: 60_000 });
  for (const [name, view] of Object.entries(VIEWS)) {
    const m = await page.evaluate(async ([v, wait]) => {
      const g = window.game, metro = g.metro, r = metro.ride, V3 = g.player.pos.constructor;
      document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
      // jízda stojí uprostřed tubusu; vůz dál žije (postavy, poloha)
      metro.updateRide = function (dt) {
        r.t = r.dur * 0.45 - dt; Object.getPrototypeOf(this).updateRide.call(this, dt);
        if (!v) return;
        const c = r.carriage.position; this.camera.position.set(c.x + v[0][0], c.y + v[0][1], c.z + v[0][2]); this.camera.lookAt(new V3(c.x + v[1][0], c.y + v[1][1], c.z + v[1][2]));
      };
      if (wait) await g.waitSim(3); else await new Promise((res) => setTimeout(res, 2500));
      const i = g.renderer.info.render; return { temp: g.city.weather.temp, calls: i.calls, triangles: i.triangles, people: metro.scene.userData.metroSections.passengerCount };
    }, [view, name === 'hra-3s']);
    await page.screenshot({ path: `${out}/metro-${line}-${hour}-${name}.jpg`, type: 'jpeg', quality: 93, timeout: 180_000 });
    metrics.push({ line, hour, name, ...m });
    console.log(`${line} ${hour} h ${name}: ${m.temp.toFixed(1)} °C, ${m.people} lidí, ${(m.triangles / 1000).toFixed(0)}k trojúhelníků, ${m.calls} draw callů`);
  }
  await page.evaluate(() => { const m = window.game.metro; delete m.updateRide; m.ride.t = m.ride.dur; });
  await page.waitForFunction(() => !window.game.metro.scene && !window.game.fading, null, { timeout: 60_000 });
}
writeFileSync(`${out}/mereni.json`, JSON.stringify({ metrics, errors }, null, 2) + '\n');
await browser.close();
if (errors.length) { console.error([...new Set(errors)].slice(0, 6).join('\n').slice(0, 5000)); process.exit(1); }
console.log('✓ bez chyb v konzoli');
