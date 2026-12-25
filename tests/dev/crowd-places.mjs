// Hustota chodců podle místa (#213): na Královské cestě a u vstupů do metra je víc lidí než ve vedlejších ulicích.
// 15. 6. ve 13 h, jasno. Na každém místě: 32 samostatných vzorků běžných chodců do 30 a 60 m.
// Výpravy se do podílu nepřičítají: kontrolujeme hustotu danou váhou běžných tras, ne polohu výpravy.
// U vstupů do metra mimo centrum srovnání s ulicemi o 250 m dál (součet za čtyři stanice).
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/crowd-places.mjs [--no-check]; PW_SWIFTSHADER=1 → cloud
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';

const DATE = [2026, 6, 15];
const SAMPLES = 32;
const MIN_SHARE = 0.4;
const T95 = 1.696; // jednostranný kvantil t pro SAMPLES - 1 stupňů volnosti
// Očekávaná trasa nezávisí na seznamu, podle kterého hra přiděluje váhu.
const ROYAL = ['Celetná', 'Staroměstské náměstí', 'Malé náměstí', 'Karlova', 'Křižovnické náměstí', 'Karlův most',
  'Mostecká', 'Malostranské náměstí', 'Nerudova', 'Ke Hradu', 'Hradčanské náměstí'];
const noCheck = process.argv.includes('--no-check');
const b = await launchBrowser({ longRun: true });
const page = await b.newPage({ viewport: { width: 480, height: 270 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
let failed = false;
const check = (ok, msg) => { console.log(`${ok || noCheck ? '✔' : '✘'} ${msg}`); if (!ok && !noCheck) failed = true; };
await fixClock(page, DATE);
await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5173/').href);
await checkRenderer(page);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
await startGame(page, { buttonTimeout: 60000 * T });
await page.waitForFunction(() => window.game.started);

const measure = async (x, z) => {
  await page.evaluate(([x, z, date]) => {
    const g = window.game;
    g.time.setDate(...date); g.time.seconds = 13 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 999, true);
    g.player.spawn(x, z, 0);
  }, [x, z, DATE]);
  await page.waitForFunction(([x, z]) => {
    const g = window.game, P = g.city.peds;
    return P.dress && P.roads && !P.rebuildQueue.length
      && g.world.isAreaLoaded(x, z, 400) && !g.world.pendingApply;
  }, [x, z], { timeout: 60000 * T });
  return page.evaluate(async ({ x, z, date, samples, royal }) => {
    const { mulberry32 } = await import('/src/core/util.ts');
    const { Pedestrians } = await import('/src/city/Pedestrians.ts');
    const { weatherCrowdFactor } = await import('/src/city/weatherModel.ts');
    const { CrossingIndex } = await import('/src/roads/crossings.ts');
    const g = window.game, live = g.city.peds, traffic = g.roads.traffic;
    // Nový simulátor nad stejnými herními daty: trasy staví v pevném pořadí,
    // a proto výsledek nezávisí na pořadí příjezdu dlaždic ani na chodcích z minulé zastávky.
    g.player.spawn(x, z, 0);
    g.time.setDate(...date); g.time.seconds = 13 * 3600;
    g.city.weather.force('clear', 999, true);
    const clear = g.city.weather.p;
    const P = new Pedestrians(live.ctx, g.people);
    const umbrellas = P.view.umbrellas;
    g.scene.remove(umbrellas);
    umbrellas.geometry.dispose(); umbrellas.material.dispose();
    P.view.write = () => {}; // test počítá polohy, ne vykreslené postavy
    P.density = live.density;
    P.dress = { ...live.dress, month: date[1], rain: clear.rain, snow: clear.snow };
    P.rain = Math.max(clear.rain, clear.snow * 0.4);
    P.weatherFactor = weatherCrowdFactor(clear);
    // Semafory běží po časové ose vzorku, bez aut a MHD z jiného okamžiku v hlavní smyčce.
    const crossings = new CrossingIndex(live.roads.graph, traffic.carDegree, traffic.crossings.stops);
    P.setRoads({ ...live.roads, crossings, signalTime: () => P.now, cars: () => [], transit: () => [], siren: () => null });
    for (const tile of g.world.tilesNear(x, z, 400).sort((a, b) => a.tx - b.tx || a.tz - b.tz)) {
      crossings.ensureTile(tile.key);
      P.addChunk(tile.key, tile.data.roads, tile.data.areas);
    }
    for (const src of P.sources.query(x, z, 200)) P.build(src);
    const r = { total: 0, n30: 0, n60: 0, royal: 0, inRadius: [] };
    for (let k = 0; k < samples; k++) {
      P.peds = []; P.timer = 0; P.now = 0; P.hitTimer = 0; P.rnd = mulberry32(77 + k);
      for (let i = 0; i < 600; i++) P.update(0.05);
      r.total += P.peds.length;
      let n60 = 0, onRoute = 0;
      for (const q of P.peds) {
        const d = Math.hypot(q.x - x, q.z - z);
        if (d < 30) r.n30++;
        if (d < 60) {
          n60++;
          if (royal.includes(q.path.src.road?.name)) onRoute++;
        }
      }
      r.n60 += n60; r.royal += onRoute;
      r.inRadius.push([n60, onRoute]);
    }
    return r;
  }, { x, z, date: DATE, samples: SAMPLES, royal: ROYAL });
};

// Královská cesta: [místo, šířka, délka]
const ROUTE = [['Karlova', 50.08627, 14.41745], ['Celetná', 50.08695, 14.42430], ['Mostecká', 50.08745, 14.40650], ['Nerudova', 50.08822, 14.40110]];
for (const [name, lat, lon] of ROUTE) {
  const { inRadius, ...r } = await measure(...toLocal(lat, lon));
  const share = r.n60 ? r.royal / r.n60 : 0;
  // Testujeme přebytek nad 40 %. Rozptyl bereme mezi celými vzorky, ne mezi jednotlivci
  // téhož davu. Jednostranná 95% mez (Studentovo t, 31 stupňů volnosti) nepustí náhodný těsný průchod.
  const excess = inRadius.map(([n, onRoute]) => onRoute - MIN_SHARE * n);
  const mean = (r.royal - MIN_SHARE * r.n60) / SAMPLES;
  const se = Math.sqrt(excess.reduce((s, e) => s + (e - mean) ** 2, 0) / (SAMPLES * (SAMPLES - 1)));
  console.log(`${name}: ${JSON.stringify(r)} podíl Královské cesty ${(share * 100).toFixed(1)} %`);
  check(r.n60 > 0 && mean >= T95 * se,
    `${name}: na Královské cestě ${r.royal} z ${r.n60} chodců do 60 m (nejméně 40 %, přebytek po rezervě ${(mean - T95 * se).toFixed(2)} na vzorek)`);
}

// vstupy do metra mimo centrum: chodci do 30 m od vstupu vs. o 250 m dál
let sumAt = 0, sumAway = 0;
const STATIONS = ['Jiřího z Poděbrad', 'Náměstí Míru', 'Křižíkova', 'Vltavská'];
for (const st of STATIONS) {
  const e = await page.evaluate((n) => { const s = window.game.transit.metroStations.find((q) => q.name === n); return s?.entrances[0] ?? null; }, st);
  if (!e) { check(false, `${st}: stanice se vstupem v datech`); continue; }
  const { inRadius: _at, ...at } = await measure(e.x, e.z);
  // ulice o 250 m dál: první bod v osmi směrech, kde je chodník (zdroj tras chodců)
  const far = await page.evaluate(([x, z]) => {
    const P = window.game.city.peds;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, fx = x + Math.cos(a) * 250, fz = z + Math.sin(a) * 250;
      if (P['sources'].query(fx, fz, 15).some((s) => s.road)) return [fx, fz];
    }
    return [x + 250, z];
  }, [e.x, e.z]);
  const { inRadius: _away, ...away } = await measure(far[0], far[1]);
  console.log(`${st}: u vstupu ${JSON.stringify(at)}, o 250 m dál ${JSON.stringify(away)}`);
  sumAt += at.n30; sumAway += away.n30;
}
check(sumAt > sumAway * 1.3, `u vstupů do metra ${sumAt} chodců do 30 m, o 250 m dál ${sumAway} (víc než 1,3×)`);
check(!errs.length, errs.length ? `chyby v konzoli: ${errs.slice(0, 5).join(' | ')}` : 'bez chyb v konzoli');
await b.close();
process.exit(failed ? 1 : 0);
