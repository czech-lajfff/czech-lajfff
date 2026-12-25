// Lidé na náměstích (#213): náměstí z relací OSM (Staroměstské, Václavské, Karlovo) mají v poledne chodce i uprostřed,
// chodci na hranici náměstí nechodí po vozovce. Mediány z nezávislých vzorků po 25 s simulace, 15. 6. ve 13 h, jasno.
// Použití: npm run verify:browser -- squares
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';

const DATE = [2026, 6, 15];
const SAMPLES = 9;
const TILE_RADIUS = 400;
// [místo, šířka, délka, nejméně chodců do 60 m, z toho z tras náměstí, volitelný počet vzorků]
// Původní minima jsou ve čtvrtém sloupci. Půlka váhy náměstí všechna ještě splní
// díky okolním chodníkům; pátý sloupec hlídá přímo trasy z ploch square/plaza.
const PLACES = [
  ['Staroměstské nám.', 50.0873, 14.4208, 35, 20],
  ['Karlovo nám.', 50.0755, 14.4195, 20, 8],
  // Na Václavském náměstí jednotlivé vzorky kolísají široce kolem minima 19.
  ['Václavské nám.', 50.0815, 14.4270, 15, 19, 31],
  ['Mánesova', 50.0778, 14.4420, 8],
  ['Dělnická', 50.1032, 14.4500, 8],
];

const median = (ns) => [...ns].sort((a, b) => a - b)[Math.floor(ns.length / 2)];
const b = await launchBrowser({ longRun: true });
try {
  const page = await b.newPage({ viewport: { width: 480, height: 270 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const check = (ok, msg) => {
    console.log(`${ok ? '✔' : '✘'} ${msg}`);
    if (!ok) process.exitCode = 1;
  };
  await fixClock(page, DATE);
  const url = gameUrl();
  url.searchParams.set('quality', 'medium');
  await page.goto(url.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
  await startGame(page, { buttonTimeout: 60000 * T });
  await page.waitForFunction(() => window.game.started, null, { timeout: 60000 * T });
  await page.evaluate((date) => {
    const g = window.game;
    g.time.setDate(...date); g.time.seconds = 13 * 3600; g.time.paused = true;
    g.city.weather.force('clear', 999, true);
  }, DATE);

  for (const [name, lat, lon, min, minSquare, samples = SAMPLES] of PLACES) {
    const [x, z] = toLocal(lat, lon);
    await page.evaluate(([x, z]) => window.game.player.spawn(x, z, 0), [x, z]);
    await page.waitForFunction(({ x, z, tileRadius }) => {
      const g = window.game, P = g.city.peds;
      return P.dress && P.roads && !g.world.pendingApply && g.world.isAreaLoaded(x, z, tileRadius);
    }, { x, z, tileRadius: TILE_RADIUS }, { timeout: 60000 * T });
    const results = await page.evaluate(async (options) => {
      const { x, z } = options;
      const { samplePedestrians } = await import('/tests/dev/lib/ped-samples.mjs');
      const { EDGE, WAY } = await import('/src/data/roadCodec.mjs');
      const g = window.game;
      g.player.spawn(x, z, 0); // přesná poloha a výška po načtení kolizí
      const gr = g.roads.graph, d = gr.d;
      const isCarRoad = (e) => (d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) !== 0
        && (d.ways.flags[d.edges.way[e]] & WAY.AI) !== 0;
      return samplePedestrians(g, options, (P) => {
        let n30 = 0, n60 = 0, n120 = 0, onRoad = 0, square60 = 0;
        for (const q of P.list) {
          const r = Math.hypot(q.x - x, q.z - z);
          if (r < 30) n30++;
          if (r < 60) {
            n60++;
            const kind = q.path.src.area?.k;
            if (kind === 'square' || kind === 'plaza') square60++;
          }
          if (r < 120) n120++;
          if (q.xing) continue;
          // Chodci mimo přechod blíž ose vozovky s provozem než polovina její šířky.
          for (const e of gr.edgesNear(q.x, q.z, 20, isCarRoad)) {
            let hit = false;
            gr.forEachSeg(e, (ax, az, bx, bz) => {
              const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1;
              const t = Math.max(0, Math.min(1, ((q.x - ax) * ex + (q.z - az) * ez) / l2));
              if (Math.hypot(ax + ex * t - q.x, az + ez * t - q.z) < d.ways.w[d.edges.way[e]] / 2 - 0.5) hit = true;
            });
            if (hit) { onRoad++; break; }
          }
        }
        return { total: P.list.length, n30, n60, n120, onRoad, square60 };
      });
    }, { x, z, tileRadius: TILE_RADIUS, samples, seconds: 25 });
    const counts = (k) => results.map((r) => r[k]);
    const n60 = median(counts('n60')), square60 = median(counts('square60'));
    console.log(`${name}: ${JSON.stringify({
      total: median(counts('total')), n30: median(counts('n30')), n60, n120: median(counts('n120')),
      samples60: counts('n60'), samplesSquare60: counts('square60'),
    })}`);
    check(n60 >= min, `${name}: medián do 60 m ${n60} chodců (nejméně ${min})`);
    if (minSquare !== undefined) {
      check(square60 >= minSquare, `${name}: medián do 60 m z tras náměstí ${square60} (nejméně ${minSquare})`);
    }
    const onRoad = Math.max(...counts('onRoad'));
    check(onRoad <= 1, `${name}: na vozovce mimo přechod nejvýš ${onRoad}`);
  }
  const kinds = await page.evaluate(() => [...new Set(window.game.world.areas.map((a) => a.k))]);
  check(kinds.includes('plaza'), 'hranice náměstí z relací v datech (plaza)');
  check(!errs.length, errs.length ? `chyby v konzoli: ${errs.slice(0, 5).join(' | ')}` : 'bez chyb v konzoli');
} finally {
  await b.close();
}
