// Ověření T1 nálezů z celoměstské sondy silnic skutečnou jízdou auta (bez rušivého provozu).
// Pro každé místo postaví auto nejvýš 40 m před překážku v ose jízdního pruhu, míří na 40 km/h (v zatáčce 17 na 15 km/h)
// po ose silnice a zaznamená průjezd / náraz / pád / uvíznutí (< 1 km/h déle než 5 s simulace).
// Oba povolené směry, 3 pokusy, průběžné ukládání a navázání po přerušení.
// Bez prohlížeče (Node 22.18+ s podporou TypeScriptu): node tests/dev/road-stuck.mjs --check-axis
// Použití:
//   PW_GL=mesa GAME_URL=http://localhost:5173/ xvfb-run -a -s "-screen 0 1280x720x24" \
//     node tests/dev/road-stuck.mjs [--out=test-results/road-stuck/results.json] [--report=cesta.md]
//     [--only=CTRL-MANES,01] [--attempts=3] [--carphys] [--fresh]
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { decodeRoads } from '../../src/data/roadCodec.mjs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { roadIndex, plansFor, at, roadMargin } from '../lib/road-axis.mjs';
import { runInPage } from '../lib/sim-wait.mjs';
import { dirname } from 'node:path';
import { checkQuality, checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { startGame } from '../lib/start-game.mjs';

const arg = (name, fallback = null) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const outPath = arg('out', 'test-results/road-stuck/results.json');
const reportPath = arg('report');
const onlyRaw = arg('only');
const onlySet = onlyRaw ? new Set(onlyRaw.split(',').map((s) => s.trim()).filter(Boolean)) : null;
const attempts = Number(arg('attempts', '3'));
if (!Number.isSafeInteger(attempts) || attempts < 1) throw Error('Neplatný počet pokusů');
const useCarphys = process.argv.includes('--carphys');
const fresh = process.argv.includes('--fresh');
const refLabel = arg('ref', '');

const DEFAULT_KMH = 40;
const START_BACK_M = 40;
const PASS_BEYOND_M = 12;
const STUCK_SPEED_MS = 1 / 3.6; // < 1 km/h
const STUCK_LIMIT_S = 5.0;
const MAX_SIM_S = 18.0;
const STEP_S = 0.1;

// Pozitivní kontrola (Mánesův most západ), 5 rovných negativních kontrol a 25 T1 míst ze silnice-2026-12-28/report.md, navíc 3 sondy na 5. května.
const SPOTS = [
  { id: 'CTRL-MANES', role: 'pos', wayId: 115784199, label: 'Mánesův most západ (kontrola)', x: -712.2, z: -253.9, laneOff: 1.60 },

  { id: 'NEG-1', role: 'neg', wayId: 4641285, label: 'Rovná kontrola: Dlážděná', x: 774.1, z: 91.5, laneOff: 0 },
  { id: 'NEG-2', role: 'neg', wayId: 24963879, label: 'Rovná kontrola: Italská', x: 1172.8, z: 856.0, laneOff: 0 },
  { id: 'NEG-3', role: 'neg', wayId: 4048703, label: 'Rovná kontrola: V Botanice', x: -1029.6, z: 1353.1, laneOff: 0 },
  { id: 'NEG-4', role: 'neg', wayId: 27334620, label: 'Rovná kontrola: Sokolovská', x: 1541.9, z: -516.8, laneOff: 0 },
  { id: 'NEG-5', role: 'neg', wayId: 492441131, label: 'Rovná kontrola: Svornosti', x: -870.5, z: 2010.1, laneOff: 0 },

  { id: '01', role: 'test', wayId: 26167754, label: 'Barrandovský most', x: -1061.5, z: 5316.1, laneOff: 1.50 },
  { id: '02', role: 'test', wayId: 761818111, label: 'Průběžná', x: 5940.5, z: 2806.7, laneOff: 0.00 },
  { id: '03', role: 'test', wayId: 189614050, label: 'Záběhlická', x: 4123.5, z: 3495.9, laneOff: 1.60 },
  { id: '04', role: 'test', wayId: 173751818, label: 'Trojský most', x: 1027.6, z: -2900.4, laneOff: 1.50 },
  { id: '05', role: 'test', wayId: 142816858, label: 'Hlávkův most (J)', x: 1128.8, z: -1134.0, laneOff: 1.50 },
  { id: '06', role: 'test', wayId: 995250142, label: 'Hlávkův most (hlavní)', x: 1124.2, z: -1123.4, laneOff: 1.50 },
  { id: '07', role: 'test', wayId: 40706224, label: 'Hlávkův most (rampa)', x: 1145.0, z: -1123.8, laneOff: 1.50 },
  { id: '08', role: 'test', wayId: 4700780, label: 'Smíchov / Plzeňská spojka A', x: -1641.5, z: 1821.2, laneOff: 1.50 },
  { id: '09', role: 'test', wayId: 1331094278, label: 'Smíchov / Plzeňská spojka B', x: -1659.4, z: 1818.0, laneOff: 1.50 },
  { id: '10', role: 'test', wayId: 172909891, label: 'Dienzenhoferovy sady', x: -865.1, z: 1344.1, laneOff: 1.50 },
  { id: '11', role: 'test', wayId: 983827579, label: 'Barrandovský most nájezd', x: -1076.6, z: 5289.6, laneOff: 1.50 },
  { id: '12', role: 'test', wayId: 962420209, label: 'K Barrandovu', x: -1844.9, z: 5748.7, laneOff: 1.50 },
  { id: '13', role: 'test', wayId: 25923940, label: 'Jižní spojka (schod)', x: 2907.6, z: 5560.4, laneOff: 1.50 },
  { id: '14', role: 'test', wayId: 353443658, label: '5. května (pád)', x: 3125.9, z: 5060.6, laneOff: 1.50 },
  { id: '14B', role: 'test', wayId: 913591235, label: '5. května zpět', x: 3145.54, z: 5059.24, laneOff: 0, beyond: 22 },
  // Východní čelo mostu přes Jižní spojku. Zahrň i konec přesahu za uzlem.
  { id: '14E', role: 'test', wayId: 913591234, label: '5. května (východ, ven z města)', exitWay: 24610909, x: 3189.7, z: 5102.6, laneOff: 0, onAxis: true, beyond: 22 },
  { id: '14F', role: 'test', wayId: 121679888, label: '5. května (východ, do centra)', exitWay: 913591235, x: 3200.9, z: 5094.8, laneOff: 0, onAxis: true, beyond: 22 },
  { id: '15', role: 'test', wayId: 27994517, label: 'Spojovací', x: 4532.3, z: -1655.9, laneOff: 1.50 },
  { id: '16', role: 'test', wayId: 349580751, label: 'Wilsonova', x: 947.0, z: 533.0, laneOff: 1.50 },
  // Původní bod leží u parapetu (viz narrowStreets.test.ts). V jednosměrné zatáčce
  // sleduj osu jediného pruhu a bližší bod, aby auto neřízlo oblouk přes zábradlí.
  { id: '17', role: 'test', wayId: 996102486, label: 'Palackého most', x: -538.7, z: 1620.2, laneOff: 1.50, onAxis: true, kmh: 15, lookAhead: 2.5 },
  // Po fitNarrowGraph kotvíme na nové ose. Odstup pruhu doplní at() v obou směrech.
  { id: '18', role: 'test', wayId: 215492982, label: 'Templová', x: 324.18, z: -5.95, laneOff: 1.23 },
  { id: '19', role: 'test', wayId: 30066191, label: 'Lodecká', x: 825.8, z: -480.7, laneOff: 1.13 },
  { id: '20', role: 'test', wayId: 485980913, label: 'Staroměstská náplavka', x: -83.9, z: -611.3, laneOff: 1.00 },
  { id: '21', role: 'test', wayId: 592437668, label: 'Dobříšská', x: -836.0, z: 4328.2, laneOff: 1.50 },
  { id: '22', role: 'test', wayId: 26167827, label: 'Jižní spojka (výška)', x: 3476.7, z: 5254.2, laneOff: 1.50 },
  { id: '23', role: 'test', wayId: 4648416, label: 'Strakonická', x: -1055.0, z: 5229.7, laneOff: 1.50 },
  { id: '24', role: 'test', wayId: 4078839, label: 'Patočkova', x: -4036.5, z: 231.6, laneOff: 1.50 },
  { id: '25', role: 'test', wayId: 1327925751, label: '5. května (výška)', x: 3744.2, z: 5312.9, laneOff: 1.50 },
];

const selected = SPOTS.filter(s => !onlySet || onlySet.has(s.id));
if (!selected.length) throw Error('Žádné vybrané místo');
const checkAxis = process.argv.includes('--check-axis');
const config = { version: 3, ref: refLabel, attempts, carphys: useCarphys };
const state = (!checkAxis && !fresh && existsSync(outPath))
  ? JSON.parse(readFileSync(outPath, 'utf8'))
  : { ...config, startedAt: new Date().toISOString(), results: {} };

const mismatch = Object.keys(config).filter(key => state[key] !== config[key]);
// Starší výsledek 17 vedl k parapetu. Ostatní uložené sondy v3 lze dál použít.
if (state.results['17'] && state.results['17'].targetKmh !== SPOTS.find(s => s.id === '17').kmh) mismatch.push('stopa 17');
if (mismatch.length) {
  throw Error('Neslučitelné výsledky (' + mismatch.join(', ') + '). Zvol --fresh nebo jiný --out.');
}
const todo = selected.filter(s => !state.results[s.id]);
if (!checkAxis) {
  console.log(`road-stuck: celkem ${SPOTS.length}, k ověření ${todo.length}, hotovo ${Object.keys(state.results).length}, výstup ${outPath}`);
  if (!todo.length) {
    if (reportPath) writeMarkdown(reportPath, state);
    process.exit(0);
  }
}

const data = file => readFileSync(new URL('../../public/data/' + file, import.meta.url));
const { fitNarrowGraph, fitNarrowTile } = await import('../../src/roads/narrowStreets.ts');
const network = decodeRoads(data('roads.bin'), JSON.parse(data('roads-levels.json')));
fitNarrowGraph(network);
const graph = roadIndex(network);
const plans = new Map();
for (const spot of selected) {
  try {
    const routes = plansFor(graph, spot, START_BACK_M, spot.beyond ?? PASS_BEYOND_M);
    for (const route of routes) {
      if (spot.onAxis) route.offset = 0;
      if (spot.exitWay && at(route, route.finish).wayId !== spot.exitWay)
        throw Error('Trasa nepokračuje na cestu ' + spot.exitWay);
    }
    plans.set(spot.id, routes);
  } catch (error) {
    plans.set(spot.id, [{ dir: '–', error: error.message }]);
  }
}

if (checkAxis) {
  const tiles = new Map();
  function margin(point) {
    // Dlouhý pás má zdroj v sousední dlaždici i desítky metrů od hranice (Svornosti).
    let best = -Infinity;
    for (let x = Math.floor((point.x - 100) / 500); x <= Math.floor((point.x + 100) / 500); x++) {
      for (let z = Math.floor((point.z - 100) / 500); z <= Math.floor((point.z + 100) / 500); z++) {
        const key = 'world/t_' + x + '_' + z + '.bin';
        if (!tiles.has(key)) {
          const tile = decodeTile(data(key));
          fitNarrowTile(tile);
          tiles.set(key, tile.roads);
        }
        best = Math.max(best, roadMargin(tiles.get(key), point.wayId, point));
      }
    }
    return best;
  }
  let checked = 0, failed = 0;
  console.log('ID | místo | směr: rozjezd / dojezd (m), rezerva start / sonda / cíl (m)');
  for (const spot of selected) {
    const rows = plans.get(spot.id).map(plan => {
      if (plan.error) { failed++; return 'chyba zkoušky: ' + plan.error; }
      const margins = [plan.start, 0, plan.finish].map(s => margin(at(plan, s)));
      const valid = margins.every(m => m >= 0);
      if (valid) checked++;
      else failed++;
      return plan.dir + ' ' + (-plan.start).toFixed(2) + '/' + plan.finish.toFixed(2) + ' ' +
        margins.map(m => m.toFixed(2)).join('/') + (valid ? '' : ' chyba zkoušky') +
        (plan.tooShort ? ' (příliš krátké pro jízdu)' : '');
    });
    console.log([spot.id, spot.label, ...rows].join(' | '));
  }
  console.log('Na vozovce: ' + checked + '/' + (checked + failed) + ' směrů, ' + selected.length + ' míst');
  process.exit(failed ? 1 : 0);
}

function saveAtomic(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  renameSync(tmp, path);
}

function summarizeSpot(entry) {
  const all = entry.runs ?? [];
  const counts = { 'uvízlo': 0, spadlo: 0, narazilo: 0, projelo: 0 };
  for (const r of all) counts[r.outcome] = (counts[r.outcome] ?? 0) + 1;
  if (counts['chyba zkoušky']) return 'chyba zkoušky';
  if (counts['uvízlo'] > 0) return 'uvízlo';
  if (counts.spadlo > 0) return 'spadlo';
  if (counts.narazilo > 0) return 'narazilo';
  return 'projelo';
}

function writeMarkdown(path, state) {
  const lines = [
    `## Ověření jízdou (\`tests/dev/road-stuck.mjs\`${state.ref ? `, \`${state.ref}\`` : ''})`,
    '',
    `Datum: **${new Date().toISOString()}** | pokusy na směr: **${state.attempts}** | režim: **${state.carphys ? 'carphys=1' : 'výchozí'}** | kvalita: **low** (\`PW_GL=mesa\`).`,
    '',
    '| ID | Silnice / most | OSM | Výsledek | Směr fwd | Směr bwd | Poznámka |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const s of SPOTS) {
    const e = state.results[s.id];
    if (!e) continue;
    const fmt = (dir) => {
      const arr = e.runs.filter((r) => r.dir === dir);
      if (!arr.length) return '–';
      return arr.map((r) => `${r.outcome} (${r.maxProgress.toFixed(0)} m, ${r.minSpeedAfter.toFixed(1)} km/h)`).join('; ');
    };
    const note = (e.runs.find(r => r.outcome === e.summary && r.note) ?? e.runs.find(r => r.note))?.note ?? '';
    lines.push(`| \`${s.id}\` | **${s.label}** (cíl ${e.targetKmh ?? s.kmh ?? DEFAULT_KMH} km/h) | \`way/${s.wayId}\` | **${e.summary}** | ${fmt('fwd')} | ${fmt('bwd')} | ${note} |`);
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, lines.join('\n') + '\n');
}

const browser = await launchBrowser({ longRun: true });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, locale: 'cs-CZ' });
  page.setDefaultTimeout(120_000 * T);
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

  const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
  url.searchParams.set('quality', 'low');
  if (useCarphys) url.searchParams.set('carphys', '1');
  await page.goto(url.href);
  await checkRenderer(page);
  await startGame(page, { buttonTimeout: 120_000 * T });
  await page.waitForFunction(() => window.game?.started && window.game?.physics?.ready && window.game?.roads?.graph, null, { timeout: 60_000 * T });
  await checkQuality(page, 'low');

  await page.evaluate(async () => {
    const g = window.game;
    g.input.onLockLost = null;
    g.hud.closeDialog();
    g.hud.notify = () => {};
    if (g.paused) g.setPaused(false);
    g.time.paused = false;
    g.time.seconds = 12 * 3600;
    g.city.weather.force('clear', 999, true);
    g.city.weather.snowCover = 0;
    g.roads.traffic.maxCars = 0;
    g.roads.traffic.update = () => {};
    const { Vehicle } = await import(/* @vite-ignore */ '/src/vehicles/Vehicles.ts');
    window.__Vehicle = Vehicle;
    window.__axis = await import('/tests/lib/road-axis.mjs');
    window.__clearCar = () => {
      if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
      const v = g.vehicles.current;
      if (v && v === window.__testCar) {
        // I po pádu, kdy u vozu není místo pro běžný výstup, ukonči tento pokus.
        g.vehicles.leaveVehicle(v, { x: v.pos.x, z: v.pos.z, yHint: v.pos.y, swim: false });
      }
      if (window.__testCar) { g.vehicles.removeVehicle(window.__testCar); window.__testCar = null; }
    };
  });

  for (const spot of todo) {
    const targetKmh = spot.kmh ?? DEFAULT_KMH;
    const runs = [];
    for (const plan of plans.get(spot.id)) {
      const { dir } = plan;
      for (let attempt = 1; attempt <= attempts; attempt++) {
        const res = await runInPage(page, ({ id, plan, attempt, cfg }) => {
          // runInPage omezuje celý pokus včetně načítání a čekání na zastavenou simulaci.
          window.__pageJob.start(id);
          async function drive() {
            const g = window.game, col = g.collision;
            const { at, project, roadMargin } = window.__axis;
            const { dir, start, finish } = plan;
            const invalid = note => ({ dir, attempt, outcome: 'chyba zkoušky', note,
              maxProgress: start ?? 0, maxDrop: 0, minSpeedAfter: 0 });
            if (plan.error) return invalid(plan.error);
            if (plan.tooShort) return invalid('Konec sjízdné osy, rozjezd ' +
              (-start).toFixed(2) + ' m, dojezd ' + finish.toFixed(2) + ' m');
            const origin = at(plan, start), target = at(plan, finish);
            const { x: sx, z: sz, heading: h } = origin;
            const rx = -Math.cos(h), rz = Math.sin(h);
            window.__clearCar();
            g.player.spawn(sx + rx * 2, sz + rz * 2, h);
            for (let i = 0; i < 80 && (g.world.missingAround(sx, sz, 120).missing); i++) {
              await g.waitSim(0.5);
            }

            if (g.world.missingAround(sx, sz, 120).missing)
              return invalid('Nenačtené dlaždice');
            const roads = g.world.tilesNear(sx, sz, 100).flatMap(tile => tile.data.roads);
            const onRoad = (point, way = point.wayId) => roadMargin(roads, way, point) >= 0;
            if (!onRoad(origin) || !onRoad(target) || !onRoad(at(plan, 0))) return invalid('Bod mimo vozovku');
            const bore = g.vehicles.bores.find(b => b.id === origin.tube);
            const contact = bore?.contact(sx, sz, 1);
            if (origin.tube && (!contact || contact.hit)) return invalid('Start mimo tunel');
            const deck = col.bridges.deckAt(sx, sz);
            const hint = deck !== null && (origin.bridge || g.terrain.isWater(sx, sz))
              ? deck : g.terrain.heightAt(sx, sz) + 0.5;
            const startGround = col.groundAt(sx, sz, hint, undefined, bore);
            if (startGround.water || (origin.bridge && !startGround.bridge && g.terrain.isWater(sx, sz)))
              return invalid('Start ve vodě nebo mimo mostovku');
            const startY = startGround.y;
            const car = new window.__Vehicle('car', sx, sz, h, '#992222', false, 'estate');
            car.paid = true; car.owned = true;
            car.bore = bore;
            g.vehicles.addVehicle(car, startY);
            window.__testCar = car;
            if (!onRoad(car.pos, origin.wayId) || Math.hypot(car.pos.x - sx, car.pos.z - sz) > 1)
              return invalid('Umístění vozu posunulo start');
            g.player.spawn(sx + rx * 1.8, sz + rz * 1.8, h, startY, bore);
            g.vehicles.enter(car);
            await g.waitSim(0.3);
            if (g.vehicles.current !== car || !onRoad(car.pos, origin.wayId) ||
                col.groundAt(car.pos.x, car.pos.z, car.pos.y + 0.3, undefined, car.bore).water)
              return invalid('Vůz po nastoupení nestojí na vozovce');

            const startDamage = JSON.stringify(car.damage?.zones ?? car.damage ?? '');
            let prevSpeed = car.speed;
            let prevY = car.pos.y;
            let stuckS = 0;
            let maxProgress = start;
            let maxDrop = 0, maxRise = 0;
            let minSpeedAfter = Infinity;
            let outcome = null;
            let note = '';
            let t = 0;

            for (; t < cfg.MAX_SIM_S; t += cfg.STEP_S) {
              const here = project(plan.parts, car.pos);
              const progress = here.p.s + here.t;
              maxProgress = Math.max(maxProgress, progress);
              if (progress >= finish - 1e-6) {
                if (here.dist > here.p.half) return invalid('Vůz minul cíl mimo vozovku');
                outcome ??= 'projelo';
                break;
              }
              const aim = at(plan, Math.min(finish, progress + cfg.lookAhead + Math.abs(car.speed) * 0.45));
              const err = Math.atan2(aim.x - car.pos.x, aim.z - car.pos.z) - car.heading;
              const steer = Math.max(-1, Math.min(1, Math.atan2(Math.sin(err), Math.cos(err)) * 2.5));
              g.input.setVirtual('KeyA', Math.max(0, steer));
              g.input.setVirtual('KeyD', Math.max(0, -steer));
              g.input.setVirtual('KeyW', car.speed < cfg.TARGET_SPEED_MS ? 0.9 : 0.15);

              await g.waitSim(cfg.STEP_S);

              const dy = car.pos.y - prevY;
              if (dy < maxDrop) maxDrop = dy;
              if (dy > maxRise) maxRise = dy;
              const speedDrop = prevSpeed - car.speed;
              const gHere = col.groundAt(car.pos.x, car.pos.z, car.pos.y + 0.3, undefined, car.bore);
              if (progress > -20) minSpeedAfter = Math.min(minSpeedAfter, Math.abs(car.speed) * 3.6);

              if (gHere.water && car.pos.y <= gHere.level + 0.2) {
                outcome = 'spadlo';
                note = `voda na (${car.pos.x.toFixed(1)}, ${car.pos.z.toFixed(1)}), y=${car.pos.y.toFixed(2)}`;
                break;
              }
              if (dy < -1.2) {
                outcome = 'spadlo';
                note = `propad ${dy.toFixed(2)} m za ${cfg.STEP_S} s na (${car.pos.x.toFixed(1)}, ${car.pos.z.toFixed(1)})`;
                break;
              }
              if (Math.abs(car.speed) < cfg.STUCK_SPEED_MS) stuckS += cfg.STEP_S;
              else stuckS = 0;

              if (stuckS > cfg.STUCK_LIMIT_S && progress < finish) {
                outcome = 'uvízlo';
                note = `rychlost < 1 km/h po ${stuckS.toFixed(1)} s na ${progress.toFixed(1)} m (${car.pos.x.toFixed(1)}, ${car.pos.z.toFixed(1)})`;
                break;
              }
              const curDamage = JSON.stringify(car.damage?.zones ?? car.damage ?? '');
              if ((curDamage !== startDamage || speedDrop > 6.0) && !note) {
                note = `náraz Δv=-${speedDrop.toFixed(1)} m/s na ${progress.toFixed(1)} m (${car.pos.x.toFixed(1)}, ${car.pos.z.toFixed(1)})`;
                outcome = 'narazilo';
              }
              prevSpeed = car.speed;
              prevY = car.pos.y;
            }

            if (!outcome) {
              outcome = 'chyba zkoušky';
              if (!note) note = `konec limitu ${cfg.MAX_SIM_S} s, progress=${maxProgress.toFixed(1)} m`;
            }
            return {
              dir, attempt, outcome,
              origin, target, start, finish,
              startY: Number(startY.toFixed(2)),
              startBridge: !!startGround.bridge,
              maxProgress: Number(maxProgress.toFixed(2)),
              maxDrop: Number(maxDrop.toFixed(2)),
              maxRise: Number(maxRise.toFixed(2)),
              minSpeedAfter: Number.isFinite(minSpeedAfter) ? Number(minSpeedAfter.toFixed(1)) : 0,
              simTime: Number(t.toFixed(1)),
              note,
            };
          }
          drive().finally(() => {
            for (const k of ['KeyA', 'KeyD', 'KeyW']) window.game.input.setVirtual(k, 0);
            window.__clearCar();
          }).then(result => window.__pageJob.ok(id, result), error => window.__pageJob.fail(id, error));
        }, {
          plan, attempt,
          cfg: { TARGET_SPEED_MS: targetKmh / 3.6, lookAhead: spot.lookAhead ?? 5, STUCK_SPEED_MS, STUCK_LIMIT_S, MAX_SIM_S, STEP_S },
        }, 180_000 * T);
        runs.push(res);
        console.log(`[${spot.id}] ${spot.label} ${dir} (cíl ${targetKmh} km/h) #${attempt}: ${res.outcome} (${res.maxProgress} m, drop=${res.maxDrop} m) ${res.note}`);
      }
    }
    const entry = {
      id: spot.id,
      role: spot.role,
      wayId: spot.wayId,
      label: spot.label,
      targetKmh,
      summary: summarizeSpot({ runs }),
      runs,
      finishedAt: new Date().toISOString(),
    };
    state.results[spot.id] = entry;
    saveAtomic(outPath, state);
    if (reportPath) writeMarkdown(reportPath, state);
  }

  // Kontrola pozitivního a negativních případů, pokud byly spuštěny.
  const manes = state.results['CTRL-MANES'];
  if (manes) console.log(`KONTROLA Mánesův most západ: ${manes.summary}`);
  const negs = SPOTS.filter((s) => s.role === 'neg' && state.results[s.id]);
  if (negs.length) {
    const ok = negs.filter((s) => state.results[s.id].summary === 'projelo').length;
    console.log(`KONTROLA rovné ulice: ${ok}/${negs.length} projelo`);
  }
  console.log(`HOTOVO: ${Object.keys(state.results).length}/${SPOTS.length} uloženo v ${outPath}`);
} finally {
  await browser.close();
}

if (errors.length) {
  console.error('Chyby konzole/stránky:', errors.slice(0, 5));
  process.exit(1);
}
