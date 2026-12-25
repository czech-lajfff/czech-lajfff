// Kontrolní snímky pro grafickou revizi, 1280 × 720, výchozí kvalita medium.
// node tests/dev/review-shots.mjs [název výstupu] [filtr názvu, oddělený čárkami] [--quality=medium]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, gameUrl, launchBrowser, T } from '../lib/browser.mjs';
import { fixClock } from '../lib/fixed-scene.mjs';
import { arg, pos } from './lib/fixed-views.mjs';
import { karlak, manesova, staromak, summerViews, winterViews } from './lib/review-views.mjs';

const [label = new Date().toISOString().slice(0, 10), filter] = pos;
if (!/^[\w-][\w.-]*$/.test(label) || pos.length > 2) {
  console.error('Použití: node tests/dev/review-shots.mjs [název výstupu bez lomítek] [filtr] [--quality=medium]');
  process.exit(2);
}
const out = join('test-results', 'review-shots', label);
const filters = filter?.split(',').map(s => s.trim()) ?? [];
const want = name => !filters.length || filters.some(s => name.includes(s));
const types = ['pub', 'shop', 'church', 'cafe', 'museum', 'restaurant'];
const izs = ['ambulance', 'fire', 'police'];
const ui = ['ui-hud', 'ui-telefon', 'ui-mapa', 'ui-pauza', 'ui-nastaveni'];
const summerNames = [
  'ui-title', ...summerViews.map(([name]) => name),
  'veh-fp-pesky', 'veh-auto-jizda', 'veh-auto-zblizka', 'veh-tram-zastavka',
  ...izs.map(kind => 'veh-izs-' + kind), ...types.map(type => 'int-' + type), ...ui,
];
const names = [...summerNames, ...winterViews.map(([name]) => name)];
const invalid = filters.filter(s => !s || !names.some(name => name.includes(s)));
if (invalid.length) {
  console.error('Prázdné nebo neplatné části filtru: ' + invalid.map(s => `„${s}“`).join(', '));
  process.exit(2);
}
const planned = names.filter(want);

mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true });
const results = new Map();
const errors = [];
const failures = [];
const timeout = 60_000 * T;
const summerDate = [2026, 6, 15], winterDate = [2026, 12, 7];

/** Čekání na simulaci má pojistku i pro případ, že se snímky zastaví. */
async function waitSim(page, seconds) {
  await page.evaluate(async ([seconds, timeout]) => {
    let timer;
    try {
      await Promise.race([
        window.game.waitSim(seconds),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Simulace nedoběhla o ${seconds} s`)), timeout);
        }),
      ]);
    } finally { clearTimeout(timer); }
  }, [seconds, timeout]);
}

async function pressDuring(page, key, seconds) {
  await page.keyboard.down(key);
  try { await waitSim(page, seconds); }
  finally { await page.keyboard.up(key); }
}

async function waitForWorld(page) {
  await page.waitForFunction(() => {
    const { world, player: { pos }, terrain } = window.game;
    return world.lodDone && world.pendingApply === 0 && !terrain.uploading && world.missingAround(pos.x, pos.z).missing === 0;
  }, null, { timeout, polling: 250 });
}

function setScene(page, { hour = 13, weather = 'clear', wet = 0, snow = 0 } = {}) {
  return page.evaluate(({ hour, weather, wet, snow }) => {
    const g = window.game, w = g.city.weather;
    g.time.seconds = hour * 3600;
    w.force(weather, 999, true);
    w.wet = wet;
    w.snowCover = snow;
  }, { hour, weather, wet, snow });
}

async function place(page, [from, to], options = {}) {
  const { dist = 6, pitch = -0.06, snapRoad = true, sim = 3 } = options;
  await setScene(page, options);
  await page.evaluate(({ xz: [x, z], target: [tx, tz], dist, pitch, snapRoad }) => {
    const g = window.game;
    const road = snapRoad ? g.roads.graph.nearest(x, z, 'car', 150) : null;
    const px = road?.x ?? x, pz = road?.z ?? z;
    const yaw = Math.atan2(tx - px, tz - pz);
    g.player.spawn(px, pz, yaw);
    g.rig.setMode(dist, 1.7, false);
    g.rig.yaw = yaw;
    g.rig.pitch = pitch;
    g.rig.distance = dist;
    g.rig.target.copy(g.player.pos);
    g.rig.snap();
  }, { xz: toLocal(...from), target: toLocal(...to), dist, pitch, snapRoad });
  await waitForWorld(page);
  await waitSim(page, sim);
}

async function runSeason(date, views, summer) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  let checkpoint = errors.length;
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('konzole: ' + m.text()); });
  const ev = (fn, value) => page.evaluate(fn, value);
  const sim = seconds => waitSim(page, seconds);
  const visible = selector => page.locator(selector).waitFor({ state: 'visible', timeout });

  /** Chyby od posledního snímku, včetně načítání a přípravy záběru. */
  async function shot(name, prepare = async () => {}) {
    if (!want(name)) return;
    let problem;
    try {
      await prepare();
      await ev(() => document.getElementById('hud-notify')?.replaceChildren());
      await page.screenshot({ path: join(out, name + '.jpg'), quality: 84, timeout });
    } catch (e) { problem = e.message; }
    const consoleErrors = errors.slice(checkpoint);
    checkpoint = errors.length;
    const ok = !problem && !consoleErrors.length;
    results.set(name, ok);
    console.log(`${ok ? '✓' : '✗'} ${name}`);
    if (problem) console.error('  ' + problem);
    for (const error of new Set(consoleErrors)) console.error('  ' + error);
  }

  try {
    await fixClock(page, date);
    const url = gameUrl();
    url.searchParams.set('quality', arg('quality', process.env.QUALITY ?? 'medium'));
    await page.goto(url.href, { timeout });
    await checkRenderer(page);
    const start = page.locator('#start-btn:not(.hidden)');
    await start.waitFor({ timeout: 180_000 * T });
    if (summer) {
      await shot('ui-title');
      if (!summerNames.some(name => name !== 'ui-title' && want(name))) return;
    }
    await startGame(page, { buttonTimeout: timeout });
    await page.waitForFunction(() => window.game?.started && window.game.roads.graph, null, { timeout });
    await ev(date => {
      const g = window.game;
      g.economy.money = 100000;
      g.hud.notify = () => {};
      const { y, m, d } = g.time.today;
      if (y !== date[0] || m !== date[1] || d !== date[2]) {
        throw new Error('Hra se nezaložila s požadovaným datem.');
      }
      g.time.setDate(...date);
      if (g.time.live) throw new Error('Herní hodiny se neodpojily od skutečného času.');
      g.time.paused = true;
      g.city.realWeather = false;
      g.roads.traffic.emergencyAt = Infinity;
    }, date);

    for (const [name, camera, options] of views) await shot(name, () => place(page, camera, options));
    if (!summer) return;

    await shot('veh-fp-pesky', async () => {
      await place(page, manesova);
      await ev(() => { window.game.rig.firstPerson = true; });
      await sim(1);
    });
    await ev(() => { window.game.rig.firstPerson = false; });

    for (const close of [false, true]) {
      const name = close ? 'veh-auto-zblizka' : 'veh-auto-jizda';
      if (!want(name)) continue;
      await shot(name, async () => {
        await place(page, karlak);
        await ev(() => {
          const g = window.game, p = g.player.pos;
          const car = g.vehicles.vehicles.find(v => v.kind === 'car');
          if (!car) throw new Error('Chybí osobní vůz.');
          car.pos.copy(p);
          car.heading = g.rig.yaw;
          g.vehicles.enter(car);
          if (g.vehicles.current !== car) throw new Error('Nástup do vozu se nezdařil.');
          g.rig.pitch = 0.12;
        });
        await sim(2);
        await pressDuring(page, 'KeyW', 2.5);
        if (close) {
          await ev(() => {
            const r = window.game.rig;
            r.follow = false;
            r.targetDistance = r.distance = 4;
            r.pitch = 0.05;
            r.yaw += 2.2;
          });
          await sim(0.6);
        }
      });
      await ev(() => {
        const { vehicles } = window.game;
        if (vehicles.current) { vehicles.current.speed = 0; vehicles.tryExit(); }
      });
    }

    await shot('veh-tram-zastavka', async () => {
      await setScene(page, { hour: 11 });
      await page.waitForFunction(() => window.game.transitSys.cars.some(c => c.kind === 'tram'), null, { timeout });
      await ev(() => {
        const g = window.game;
        // Stejný spoj i zastávka jako v kontrolním záběru tests/dev/tram-detail.mjs.
        const car = g.transitSys.cars.find(c => c.kind === 'tram' && c.line.route.short === '9' && c.line.variant.dir === 0);
        const i = car?.line.variant.stops.findIndex(s => s.name === 'Národní divadlo') ?? -1;
        if (i < 0) throw new Error('Chybí tramvaj linky 9 v zastávce Národní divadlo.');
        Object.assign(car, { temp: true, s: car.line.stopS[i], speed: 0, dwell: 60, stoppedAt: i, next: i + 1 });
        const [x, z, heading] = car.line.track.sample(car.s);
        const px = x + Math.cos(heading) * 9, pz = z - Math.sin(heading) * 9;
        const yaw = Math.atan2(x - px, z - pz);
        g.player.spawn(px, pz, yaw);
        g.rig.yaw = yaw + 0.5;
        g.rig.pitch = 0.02;
        g.rig.targetDistance = g.rig.distance = 7;
        g.rig.target.copy(g.player.pos);
        g.rig.snap();
      });
      await waitForWorld(page);
      await sim(1.2);
      await ev(() => {
        if (!window.game.transitSys.cars.some(c => c.temp && c.kind === 'tram' && c.mesh.visible)) {
          throw new Error('Tramvaj v zastávce není vidět.');
        }
      });
    });

    for (const kind of izs) {
      const name = 'veh-izs-' + kind;
      if (!want(name)) continue;
      await shot(name, async () => {
        await place(page, karlak, { sim: 6 });
        await ev(kind => {
          const g = window.game, tr = g.roads.traffic, graph = g.roads.graph;
          const e = graph.nearest(g.player.pos.x, g.player.pos.z, 'car', 150,
            id => (graph.d.edges.flags[id] & 1) !== 0 && graph.d.edges.len[id] > 30);
          const car = e && tr.spawnEmergency(kind, { edge: e.edge, forward: true, s: 15, v: 0 });
          if (!car) throw new Error('Vozidlo IZS nelze umístit na silnici.');
          car.stunned = 60;
          tr.view.beaconPhase = 0.05;
          const px = car.x + 6, pz = car.z + 5;
          const yaw = Math.atan2(car.x - px, car.z - pz);
          g.player.spawn(px, pz, yaw);
          g.rig.yaw = yaw;
          g.rig.pitch = 0.08;
          g.rig.targetDistance = g.rig.distance = 5;
          g.rig.target.copy(g.player.pos);
          g.rig.snap();
        }, kind);
        await sim(0.8);
        await ev(() => {
          if (!window.game.roads.traffic.view.izsVisible) throw new Error('Vozidlo IZS není vidět.');
        });
      });
      await ev(() => {
        const tr = window.game.roads.traffic;
        tr.view.beaconPhase = null;
        const i = tr.cars.indexOf(tr.izsCar);
        if (i !== -1) tr.removeCar(i);
      });
    }

    for (const type of types) {
      const name = 'int-' + type;
      if (!want(name)) continue;
      await shot(name, async () => {
        await place(page, staromak, { snapRoad: false, sim: 2 });
        await ev(type => {
          const g = window.game, p = g.player.pos;
          const distance = d => (d.x - p.x) ** 2 + (d.z - p.z) ** 2;
          const [d] = g.places.doors.filter(d => d.type === type)
            .sort((a, b) => distance(a) - distance(b) || a.seed - b.seed);
          if (!d) throw new Error(`Chybí dveře typu ${type}.`);
          g.player.spawn(d.x, d.z);
          g.interiors.enter(type, d.name ?? '', d.x, d.z, d.seed, d.footprint);
        }, type);
        await page.waitForFunction(() => !!window.game.interiors.scene && !window.game.fading, null, { timeout });
        await sim(1.5);
        await pressDuring(page, 'KeyW', 0.7);
        await sim(0.4);
      });
      await ev(() => {
        const g = window.game;
        if (g.interiors.scene) return g.interiors.exit();
      });
    }

    const panels = [
      ['ui-hud', '#hud'],
      ['ui-telefon', '#phone', on => window.game.togglePhone(on)],
      ['ui-mapa', '#bigmap', on => window.game.toggleMap(on)],
      ['ui-pauza', '#pause', on => window.game.setPaused(on)],
      ['ui-nastaveni', '#settings', on => {
        const g = window.game;
        g.setPaused(on);
        if (on) g.openSettings();
      }],
    ];
    for (const [name, selector, toggle] of panels) {
      if (!want(name)) continue;
      await shot(name, async () => {
        await place(page, staromak, { snapRoad: false, sim: 2 });
        if (toggle) await ev(toggle, true);
        await visible(selector);
      });
      if (toggle) await ev(toggle, false);
    }
  } catch (e) {
    failures.push(e.message);
    console.error('✗ běh:', e.message);
  } finally {
    await page.context().close();
    for (const error of new Set(errors.slice(checkpoint))) console.error('✗ mimo záběr: ' + error);
  }
}

try {
  if (summerNames.some(want)) await runSeason(summerDate, summerViews, true);
  if (winterViews.some(([name]) => want(name))) await runSeason(winterDate, winterViews, false);
} finally {
  await browser.close();
}
const ok = [...results.values()].filter(Boolean).length;
const missing = planned.filter(name => !results.has(name));
if (missing.length) console.error('Neprovedené záběry: ' + missing.join(', '));
console.log(`${ok}/${planned.length} záběrů v pořádku, ${errors.length} chyb v konzoli, ${failures.length} přerušených běhů. Výstup: ${out}`);
process.exitCode = ok === planned.length && !errors.length && !failures.length ? 0 : 1;
