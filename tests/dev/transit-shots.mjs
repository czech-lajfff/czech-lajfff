// Kontrolní snímky polohy MHD (#83): tramvaj na koleji u zastávky, autobus na zastávce, trolejbus pod vedením;
// zprava zezadu (strana dveří) a shora, čelo vozu u sloupku zastávky. Vůz se přesune na zvolenou zastávku a stojí. Bez chyb v konzoli.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/transit-shots.mjs [adresář pro snímky]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results';
mkdirSync(out, { recursive: true });
const b = await launchBrowser();
const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(process.env.GAME_URL ?? 'http://localhost:5174/');
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
await startGame(page);
await page.evaluate(() => { const g = window.game; g.time.setDate(g.time.today.y, 6, 10); g.time.day = 0; g.time.seconds = 13 * 3600; });

const scenes = [
  { name: 'tram', mode: 'tram', route: '22', stop: 'Národní divadlo' },
  { name: 'tram2', mode: 'tram', route: '17', stop: 'Staroměstská' },
  { name: 'bus', mode: 'bus', route: '176', stop: null },
  { name: 'trolleybus', mode: 'trolleybus', route: '58', stop: null },
];
for (const sc of scenes) {
  const info = await page.evaluate((sc) => {
    const g = window.game, T = g.transitSys;
    const lines = T.lines.filter((l) => l.route.mode === sc.mode && l.variant.dir === 0);
    const line = lines.find((l) => l.route.short === sc.route) ?? lines[0];
    let i = sc.stop ? line.variant.stops.findIndex((s) => s.name === sc.stop) : -1;
    if (i < 0) i = Math.floor(line.variant.stops.length / 2);
    const car = T.cars.find((c) => c.kind === (sc.mode === 'tram' ? 'tram' : sc.mode) && (sc.mode !== 'tram' || c.tram === 'short')) ?? T.cars.find((c) => c.kind === sc.mode);
    car.line = line; car.s = line.stopS[i]; car.speed = 0; car.dwell = 1e6; car.stoppedAt = i; car.next = i + 1;
    window.__car = car;
    // cíl kamery na čele vozu (u sloupku zastávky)
    const [x, z, h] = line.track.sample(car.s - 1);
    g.player.spawn(x, z, h);
    g.player.setVisible(false);
    return { line: line.route.short, stop: line.variant.stops[i].name, x, z, h };
  }, sc);
  await page.waitForFunction(([x, z]) => window.game.world.missingAround(x, z).missing === 0, [info.x, info.z], { timeout: 90000 });
  for (const [tag, dist, pitch, side] of [['side', 22, 0.3, 1.0], ['top', 40, 1.4, 0.0]]) {
    await page.evaluate(({ dist, pitch, side, info }) => {
      const g = window.game;
      g.player.spawn(info.x, info.z, info.h);
      g.rig.setMode(dist, 1.7, false);
      // kamera za vozem vpravo (strana dveří), dívá se dopředu; shora čelo nahoře
      g.rig.yaw = info.h + side; g.rig.pitch = pitch; g.rig.snap();
    }, { dist, pitch, side, info });
    await page.waitForTimeout(2500);
    await page.evaluate(({ dist }) => { window.game.rig.distance = dist; }, { dist });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${out}/${sc.name}-${tag}.png` });
  }
  console.log(`${sc.name}: linka ${info.line}, zastávka ${info.stop}`);
}
console.log(errs.length ? `✘ chyby v konzoli:\n${errs.join('\n')}` : '✔ bez chyb v konzoli');
await b.close();
process.exit(errs.length ? 1 : 0);
