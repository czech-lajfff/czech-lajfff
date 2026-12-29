import { captureScreenshot } from '../lib/screenshot.mjs';
import { startGame } from '../lib/start-game.mjs';
// Ověření silnic v prohlížeči: GPS navigace pěšky a autem (trasa, pokyny, přepočet), provoz na křižovatce
// se semafory (zastaví na červenou, rozjede se na zelenou), troubení a náraz do AI auta, kurýrní zakázka na e-kole.
// Simulace se čeká v simulovaném čase (`game.waitSim`), takže výsledek nezávisí na FPS (i SwiftShader v cloudu / CI).
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/roads.mjs [--shots=test-results/roads]
//          (PW_SWIFTSHADER=1 = softwarový WebGL, VIEWPORT=640x360 = menší okno)
import { previewOkruh } from '../../tools/preview-okruh.mjs';
import { blankaBores, ringBores } from '../../tools/lib/ringTunnels.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, scenarioUrl } from '../lib/browser.mjs';
import { runInPage, waitForSim } from '../lib/sim-wait.mjs';

const shots = (process.argv.find((a) => a.startsWith('--shots=')) ?? '--shots=test-results/roads').slice(8);
mkdirSync(shots, { recursive: true });
// SwiftShader: bez GPU kompozice (s ní proces prohlížeče při dlouhém běhu roste, až spadne; vypne WEBGL_multi_draw)
const browser = await launchBrowser({ longRun: true });
const page = await browser.newPage({ viewport: { width: +(process.env.VIEWPORT ?? '1280x720').split('x')[0], height: +(process.env.VIEWPORT ?? '1280x720').split('x')[1] }, locale: 'cs-CZ' }); // české texty (jazyk podle prohlížeče)
await fixClock(page);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
let previewRequested = false;
page.on('request', request => {
  if (new URL(request.url()).pathname.endsWith('/data/roads-okruh.bin')) previewRequested = true;
});
const blankaOsm = process.env.OKRUH_BLANKA_OSM;
const okruh = process.argv.includes('--okruh') || Boolean(blankaOsm);
const url = scenarioUrl(process.env.GAME_URL ?? 'http://localhost:5173/');
if (okruh) {
  url.searchParams.set('okruh-preview', '');
  const dir = mkdtempSync(join(tmpdir(), 'okruh-graf-'));
  try {
    previewOkruh(join(dir, 'roads-okruh.bin'), { blankaOsm });
    for (const name of ['roads-okruh.bin', 'roads-okruh-levels.json']) {
      const body = readFileSync(join(dir, name));
      await page.context().route(`**/data/${name}*`, route => route.fulfill({ body }));
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
await page.goto(url.href);
await checkRenderer(page);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 240_000 });
await startGame(page);
await clearWeather(page);
await page.waitForFunction(() => !!window.game?.roads?.graph, null, { timeout: 60_000 });
const previewTubes = blankaBores.map(b => b.ways[0]);
if (!okruh && (previewRequested || await page.evaluate(ids => {
  const tunnels = window.game.roads.graph.d.tunnels;
  return tunnels && Array.from(tunnels.values()).some(span => ids.includes(span.tube));
}, previewTubes))) throw Error('Výchozí graf nesmí načítat náhledové tunely');
await page.evaluate(() => { const g = window.game; g.time.seconds = 12 * 3600; g.roads.nav.voice = false; localStorage.removeItem('prague-life-courier'); });
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${info ? ' — ' + info : ''}`); if (!ok) failed++; };
const simWait = (seconds) => waitForSim(page, seconds, Math.max(10_000, seconds * 6000));
const evAsync = (start, arg, timeout = 180_000) => runInPage(page, start, arg, timeout);
const shot = (name) => captureScreenshot(page, { path: `${shots}/${name}.png` });

if (okruh) {
  try {
    const ids = blankaOsm ? blankaBores.map(b => b.ways[0]) : ringBores.map(w => w[0]);
    if (blankaOsm) {
      // Od Výstaviště na Smíchov a zpět přes oba navazující tunely.
      const town = [toLocal(50.107, 14.44), toLocal(50.0719, 14.4)];
      const { ways, facts } = await page.evaluate(({ town, specs, ringIds }) => {
        const g = window.game.roads.graph;
        const tubes = new Set([...ringIds, ...specs.map(({ ways }) => ways[0])]);
        for (const { tube } of g.d.tunnels.values())
          if (!tubes.has(tube)) throw Error('Neověřená odbočka v náhledu ' + tube);
        const facts = specs.map(({ ways }) => {
          const tube = ways[0], names = new Set(), found = new Set();
          let length = 0;
          for (const [e, span] of g.d.tunnels) {
            if (span.tube !== tube) continue;
            const w = g.d.edges.way[e], id = g.d.ways.id[w];
            if (!ways.includes(id) || g.d.ways.speed[w] !== 70 || !g.allowed(e, true, 'car') ||
                g.allowed(e, false, 'car') || g.allowed(e, true, 'bike') || g.allowed(e, false, 'bike') ||
                g.allowed(e, true, 'foot'))
              throw Error('Neplatná tunelová hrana OSM ' + id);
            found.add(id);
            const name = g.d.names[g.d.ways.name[w]];
            if (name) names.add(name);
            length = Math.max(length, span.s1);
          }
          if (found.size !== ways.length) throw Error('Neúplná trouba ' + tube);
          return { length, names: [...names].sort() };
        });
        const ways = [town, town.slice().reverse()].map(([from, to]) => {
          const r = g.routeXZ(...from, ...to, 'car', 100);
          return {
            time: r?.time,
            tubes: [...new Set(r?.steps.map(st => g.d.tunnels.get(st.edge)?.tube).filter(Boolean))],
          };
        });
        return { ways, facts };
      }, { town, specs: blankaBores, ringIds: ringBores.map(([id]) => id) });
      // TSK: jižní trouba 5 489 m, severní 5 502 m. OSM staničení je vodorovný průmět.
      if (facts.some(({ length, names }, i) => Math.abs(length - [5489, 5502][i]) > 55 ||
          names.join(',') !== 'Brusnický tunel,Bubenečský tunel,Dejvický tunel'))
        throw Error('Neplatná délka nebo názvy částí Blanky: ' + JSON.stringify(facts));
      if (JSON.stringify(ways.map(w => w.tubes)) !== JSON.stringify([[ids[1], 4700781], [8111350, ids[0]]]))
        throw Error('Navigace Holešovice–Smíchov nejede Blankou a Strahovem: ' + JSON.stringify(ways));
      console.log('Holešovice–Smíchov a zpět:', ways);
    }
    console.log('Průjezd tunelem (navigace, AI a hráč):', await evAsync(({ id, ids }) => {
      window.__pageJob.start(id);
      import('/tests/dev/lib/ring-drive.mjs').then((m) => m.driveRing(ids)).then(
        (value) => window.__pageJob.ok(id, value),
        (error) => window.__pageJob.fail(id, error),
      );
    }, { ids }));
  } finally {
    await browser.close();
  }
  if (errors.length) throw Error(errors.join(' | '));
  process.exit(0);
}

// ---------- navigace pěšky ----------
const [vx, vz] = toLocal(50.0810, 14.4280); // Václavské náměstí
const foot = await evAsync(({ id, vx, vz }) => {
  window.__pageJob.start(id);
  (async () => {
    try {
      window.__pageJob.ok(id, await (async ({ vx, vz }) => {
  const g = window.game, n = g.roads.nav;
  const p0 = n.stats.plans;
  g.setWaypoint({ x: vx, z: vz, label: 'Václavské náměstí' });
  // plánuje až snímek hry: počkat na něj (první snímky po startu bývají se softwarovým WebGL dlouhé)
  const deadline = g.simTime + 20;
  while (n.stats.plans === p0 && g.simTime < deadline) await g.waitSim(0.02);
  const r = n.route;
  const res = { mode: n.mode, len: r?.length ?? 0, maneuvers: n.maneuvers.length, ms: n.stats.lastMs, panel: document.getElementById('nav-panel')?.textContent ?? '' };
  // chůze po trase (teleport po 5 m)
  for (let s = 0; r && s <= r.length + 5; s += 5) {
    let i = 0; while (i < r.cum.length - 2 && r.cum[i + 1] < s) i++;
    const t = Math.min(1, (s - r.cum[i]) / ((r.cum[i + 1] - r.cum[i]) || 1));
    g.player.pos.x = r.points[i * 2] + (r.points[i * 2 + 2] - r.points[i * 2]) * t;
    g.player.pos.z = r.points[i * 2 + 1] + (r.points[i * 2 + 3] - r.points[i * 2 + 1]) * t;
    await g.waitSim(0.02);
  }
  return { ...res, spoken: n.stats.spoken.slice(), cleared: !g.maps.waypoint };
})({ vx, vz }));
    } catch (error) { window.__pageJob.fail(id, error); }
  })();
}, { vx, vz });
check('navigace pěšky: trasa po síti pro pěší', foot.mode === 'foot' && foot.len > 800 && foot.len < 2500, `${Math.round(foot.len)} m, A* ${foot.ms.toFixed(0)} ms, manévrů ${foot.maneuvers}`);
check('navigace pěšky: panel a hlasové pokyny', foot.panel.includes('pěšky') && foot.spoken.some((t) => /odbočte|držte se/i.test(t)) && foot.spoken.includes('Jste v cíli.'), foot.spoken.join(' | '));

// ---------- navigace autem + přepočet ----------
const [cx, cz] = toLocal(50.0755, 14.4300); // Vinohrady, Legerova
const car = await evAsync(({ id, cx, cz }) => {
  window.__pageJob.start(id);
  (async () => {
    try {
      window.__pageJob.ok(id, await (async ({ cx, cz }) => {
  const g = window.game, n = g.roads.nav, vm = g.vehicles;
  g.player.spawn(cx, cz);
  // zaparkované auto z okolí (taxi by spustilo práci taxikáře s vlastním cílem)
  const vehicleDeadline = g.simTime + 10;
  while (!vm.vehicles.some(v => v.kind === 'car') && g.simTime < vehicleDeadline) await g.waitSim(0.02);
  const v = vm.vehicles.find((x) => x.kind === 'car');
  if (!v) return { mode: null, len: 0, carOnly: false, before: 0, after: 0, spoken: ['žádné auto'] };
  v.pos.set(cx, g.collision.groundAt(cx, cz, 1e9).y, cz);
  vm.enter(v);
  const p0 = n.stats.plans;
  g.setWaypoint({ x: cx + 900, z: cz - 700, label: 'Cíl autem' });
  const deadline = g.simTime + 20;
  while (n.stats.plans === p0 && g.simTime < deadline) await g.waitSim(0.02);
  const r = n.route;
  const carOnly = r ? r.steps.every((st) => g.roads.graph.allowed(st.edge, st.forward, 'car')) : false;
  const before = n.stats.reroutes;
  // sjetí z trasy o ~80 m
  await g.waitSim(4.2);
  v.pos.x += 70; v.pos.z += 50; g.player.pos.copy(v.pos);
  await g.waitSim(2.5);
  const after = n.stats.reroutes;
  return { mode: n.mode, len: r?.length ?? 0, carOnly, before, after, spoken: n.stats.spoken.slice(-2) };
})({ cx, cz }));
    } catch (error) { window.__pageJob.fail(id, error); }
  })();
}, { cx, cz });
check('navigace autem: jen průjezdné směry (jednosměrky)', car.mode === 'car' && car.len > 500 && car.carOnly, `${Math.round(car.len)} m`);
check('navigace autem: přepočet po sjetí z trasy', car.after > car.before && car.spoken.includes('Přepočítávám trasu.'), car.spoken.join(' | '));
await simWait(0.05);
await shot('nav-car');
await page.evaluate(() => { const g = window.game; g.setWaypoint(null); g.vehicles.current.speed = 0; g.vehicles.tryExit(); });

// ---------- semafor: stop na červenou, jízda na zelenou ----------
const [kx, kz] = toLocal(50.0776, 14.4196); // Karlovo náměstí
const sig = await evAsync(({ id, kx, kz }) => {
  window.__pageJob.start(id);
  (async () => {
    try {
      window.__pageJob.ok(id, await (async ({ kx, kz }) => {
  const g = window.game, tr = g.roads.traffic, gr = g.roads.graph;
  g.player.spawn(kx + 30, kz + 30);
  await g.waitSim(0.05);
  // stopčára v okolí s dostatečně dlouhým příjezdem (auto začne 45 m před ní)
  const dist = (s) => Math.hypot(s.x - kx, s.z - kz);
  const st = tr.stops.filter((s) => dist(s) < 600 && (s.forward ? s.s : gr.d.edges.len[s.edge] - s.s) > 50).sort((a, b) => dist(a) - dist(b))[0];
  g.player.spawn(st.x + 25, st.z + 25);
  await g.waitSim(0.05);
  const len = gr.d.edges.len[st.edge];
  const sStop = st.forward ? st.s : len - st.s;
  const startS = sStop - 45;
  // najít čas s červenou na dalších ~10 s
  const base = tr.t;
  let t = base;
  for (let k = 0; k < 200; k++) { t = base + k * 0.5; const ok = [0, 3, 6, 9].every((d) => { tr.t = t + d; return tr.colorOf(st) === 'red'; }); if (ok) break; }
  tr.t = t;
  tr.cars.length = 0;
  tr.maxCars = 0;
  const c = tr.spawnAt(st.edge, st.forward, startS, 8);
  await g.waitSim(10);
  const red = { color: tr.colorOf(st), s: c.s, v: c.v, edge: c.edge, stopS: sStop };
  g.rig.yaw = st.h; g.rig.pitch = 0.7; g.rig.targetDistance = 30;
  g.player.spawn(c.x - Math.sin(st.h) * 6, c.z - Math.cos(st.h) * 6, st.h);
  await g.waitSim(0.05);
  return { red, edge: st.edge, sStop, len, base };
})({ kx, kz }));
    } catch (error) { window.__pageJob.fail(id, error); }
  })();
}, { kx, kz });
await shot('signal-red');
check('semafor: auto stojí na červenou před stopčárou', sig.red.color === 'red' && sig.red.edge === sig.edge && sig.red.v < 0.5 && sig.red.s < sig.sStop && sig.red.s > sig.sStop - 15, JSON.stringify(sig.red));
const green = await evAsync(({ id }) => {
  window.__pageJob.start(id);
  (async () => {
    try {
      window.__pageJob.ok(id, await (async () => {
  const g = window.game, tr = g.roads.traffic;
  const c = tr.cars[0];
  const st = tr.stops.filter((s) => s.edge === c.edge && s.forward === c.forward)[0];
  // posunout čas na začátek zelené
  const base = tr.t;
  for (let k = 0; k < 400; k++) { tr.t = base + k * 0.25; if (tr.colorOf(st) === 'green') break; }
  const e0 = c.edge, s0 = c.s;
  await g.waitSim(6);
  return { moved: c.edge !== e0 || c.s > s0 + 10, v: c.v, color: tr.colorOf(st) };
})());
    } catch (error) { window.__pageJob.fail(id, error); }
  })();
}, undefined);
check('semafor: na zelenou se auto rozjede přes křižovatku', green.moved, JSON.stringify(green));

// ---------- troubení a náraz ----------
const honk = await evAsync(({ id }) => {
  window.__pageJob.start(id);
  (async () => {
    try {
      window.__pageJob.ok(id, await (async () => {
  const g = window.game, tr = g.roads.traffic, gr = g.roads.graph;
  const p = g.player.pos;
  // rovná dlouhá hrana pro AI v okolí bez semaforu: auto na začátku, hráč 30 m před ním v pruhu
  const e = gr.edgesNear(p.x, p.z, 400, (k) => (gr.d.ways.flags[gr.d.edges.way[k]] & 128) && gr.allowed(k, true, 'car') && !(gr.d.edges.flags[k] & 96) && gr.d.edges.len[k] > 90 && gr.edgePoints(k).length <= 6)[0];
  if (e === undefined) return { honks: 0, v: -1, d: -1, err: 'žádná hrana' };
  tr.cars.length = 0;
  const c = tr.spawnAt(e, true, 5, 8);
  const pt = gr.pointAt(e, 40);
  const lat = c.lat;
  g.player.spawn(pt.x - Math.cos(pt.h) * lat, pt.z + Math.sin(pt.h) * lat, pt.h + Math.PI);
  const h0 = tr.stats.honks;
  await g.waitSim(9);
  const d = Math.hypot(c.x - g.player.pos.x, c.z - g.player.pos.z);
  return { honks: tr.stats.honks - h0, v: c.v, d };
})());
    } catch (error) { window.__pageJob.fail(id, error); }
  })();
}, undefined);
check('provoz: auto zabrzdí před hráčem a zatroubí', honk.honks > 0 && honk.v < 1 && honk.d > 2.5, JSON.stringify(honk));
const crash = await evAsync(({ id }) => {
  window.__pageJob.start(id);
  (async () => {
    try {
      window.__pageJob.ok(id, await (async () => {
  const g = window.game, tr = g.roads.traffic, vm = g.vehicles;
  const c = tr.cars[0];
  const v = vm.vehicles.find((x) => x.kind === 'taxi' && !x.queueOnly);
  const x = c.x + Math.sin(c.h) * 10, z = c.z + Math.cos(c.h) * 10;
  g.player.spawn(x, z);
  v.pos.set(x, g.collision.groundAt(x, z, 1e9).y, z);
  v.heading = c.h + Math.PI;
  vm.enter(v);
  const k0 = tr.stats.crashes;
  // rozjezd proti autu
  v.speed = 14;
  await g.waitSim(1.5);
  const res = { crashes: tr.stats.crashes - k0, speed: v.speed };
  v.speed = 0; vm.tryExit();
  return res;
})());
    } catch (error) { window.__pageJob.fail(id, error); }
  })();
}, undefined);
check('provoz: náraz hráčova vozidla do AI auta', crash.crashes > 0, JSON.stringify(crash));

// ---------- provoz kolem hráče ----------
const live = await evAsync(({ id, kx, kz }) => {
  window.__pageJob.start(id);
  (async () => {
    try {
      window.__pageJob.ok(id, await (async ({ kx, kz }) => {
  const g = window.game, tr = g.roads.traffic;
  tr.maxCars = 24; tr.cars.length = 0;
  g.player.spawn(kx + 30, kz + 30);
  g.rig.pitch = 0.9; g.rig.targetDistance = 50;
  await g.waitSim(12);
  const far = tr.cars.filter((c) => Math.hypot(c.x - g.player.pos.x, c.z - g.player.pos.z) > 440).length;
  return { n: tr.count, far, stats: tr.stats };
})({ kx, kz }));
    } catch (error) { window.__pageJob.fail(id, error); }
  })();
}, { kx, kz });
await shot('traffic');
check('provoz: auta kolem hráče na načtených dlaždicích', live.n >= 6 && live.far === 0, JSON.stringify(live));

// ---------- kurýr ----------
const [ox, oz] = toLocal(50.0830, 14.4230);
const cour = await evAsync(({ id, ox, oz }) => {
  window.__pageJob.start(id);
  (async () => {
    try {
      window.__pageJob.ok(id, await (async ({ ox, oz }) => {
  const g = window.game, c = g.roads.courier;
  const money0 = g.economy.money;
  g.player.spawn(ox, oz);
  const deadline = g.simTime + 2.5;
  while (!g.world.travelReady(ox, oz) && g.simTime < deadline) await g.waitSim(0.02);
  c.makeOffers();
  if (!c.offers.length) return { accepted: false };
  c.accept(c.offers[0]);
  const o = c.order;
  if (!o) return { accepted: false };
  const n = 1 + c.pending.length;
  c.cancel();
  return { accepted: true, n, paid: g.economy.money - money0 };
})({ ox, oz }));
    } catch (error) { window.__pageJob.fail(id, error); }
  })();
}, { ox, oz });
check('kurýr: nabídka dávky pěšky, zrušení bez výplaty', cour.accepted && cour.n >= 2 && cour.paid === 0, JSON.stringify(cour));
const delivered = await evAsync(({ id }) => {
  window.__pageJob.start(id);
  import('/tests/dev/lib/courier-run.mjs').then((m) => m.courierRun()).then(
    (value) => window.__pageJob.ok(id, value),
    (error) => window.__pageJob.fail(id, error),
  );
});
check('kurýr: vyzvednutí, doručení, odměna a hodnocení', delivered.stage === 'deliver' && !delivered.active &&
  delivered.count >= 2 && delivered.deliveries === delivered.count && delivered.reward > 0 &&
  delivered.stars >= 4 && delivered.limit > 60, JSON.stringify(delivered));
await page.evaluate(() => { const g = window.game; g.togglePhone(true); document.querySelector('[data-a="courier"]')?.click(); });

await shot('courier-app');
await page.evaluate(() => window.game.togglePhone(false));

const tele = await page.evaluate(() => { const g = window.game; return { roadTris: g.roads.meshes.stats.triangles, roadMeshes: g.roads.meshes.stats.meshes, calls: g.renderer.info.render.calls }; });
console.log(`silnice: ${tele.roadMeshes} meshů, ${Math.round(tele.roadTris / 1000)}k trojúhelníků načteno; draw cally ${tele.calls}`);
if (!okruh) {
  const expected = [28273612, ...ringBores.map(([id]) => id)].sort((a, b) => a - b);
  const found = await page.evaluate(() => [...new Set(Array.from(window.game.roads.graph.d.tunnels?.values() ?? [],
    (span) => span.tube))].sort((a, b) => a - b));
  if (JSON.stringify(found) !== JSON.stringify(expected))
    throw Error('Vydaná data neobsahují Letenský tunel, Strahovský tunel a Mrázovku: ' + JSON.stringify(found));
  console.log('Vydané Strahovské a mrázovské trouby (AI a hráč):', await evAsync(({ id, ids }) => {
    window.__pageJob.start(id);
    import('/tests/dev/lib/ring-drive.mjs').then((m) => m.driveRing(ids)).then(
      (value) => window.__pageJob.ok(id, value),
      (error) => window.__pageJob.fail(id, error),
    );
  }, { ids: ringBores.map(([tube]) => tube) }));
}
check('bez chyb v konzoli', errors.length === 0, errors.slice(0, 5).join(' | '));
await browser.close();
process.exit(failed ? 1 : 0);
