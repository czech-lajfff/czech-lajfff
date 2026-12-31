import { captureScreenshot } from '../lib/screenshot.mjs';
import { runInPage, waitForSim } from '../lib/sim-wait.mjs';
import { withoutRendering } from '../lib/without-rendering.mjs';
// Test MHD a vlaků (větev E): přívoz v sezóně a hlášení mimo sezónu, trolejbus s vedením, noční tramvaj a zavřené
// metro, vlak mezi dvěma nádražími s odjezdovou tabulí, vlak na koleji z OSM na jednokolejce i dvoukolejce (#116),
// minihra řidič tramvaje. Bez chyb v konzoli.
// Použití: GAME_URL=http://localhost:5175/ node tests/dev/transit.mjs [adresář pro snímky]
//          (PW_SWIFTSHADER=1 = softwarový WebGL, VIEWPORT=640x360 = menší okno)
import { startGame } from '../lib/start-game.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, soft, scenarioUrl } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results';
mkdirSync(out, { recursive: true });
// softwarové WebGL: pomalé snímky, delší časové limity (simulace se čeká v simulovaném čase, game.waitSim)
const T = soft ? 5 : 1;
// SwiftShader: bez GPU kompozice (s ní proces prohlížeče při dlouhém běhu roste, až spadne; vypne WEBGL_multi_draw)
const b = await launchBrowser({ longRun: true });
const page = await b.newPage({ viewport: { width: +(process.env.VIEWPORT ?? '1280x720').split('x')[0], height: +(process.env.VIEWPORT ?? '1280x720').split('x')[1] }, locale: 'cs-CZ' }); // české texty (jazyk podle prohlížeče)
await fixClock(page);
const errs = [];
page.on('pageerror', (e) => errs.push(e.message + '\n' + e.stack));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(scenarioUrl(process.env.GAME_URL ?? 'http://localhost:5175/').href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
await startGame(page);
await clearWeather(page);
await page.evaluate(() => {
  const g = window.game;
  localStorage.clear();
  g.economy.money = 100000;
  g.economy.buyTicket('24h');
  const n = g.hud.notify.bind(g.hud);
  window.__notes = [];
  g.hud.notify = (t, k, ms) => { window.__notes.push(t); n(t, k, ms); };
});
const ev = (fn, arg) => page.evaluate(fn, arg);
// Čekání na simulaci příslib `waitSim` přes protokol nedrží: `waitForSim` se ptá na herní čas,
// dlouhé smyčky běží v `runInPage`. Že tím zmizí hlášení „Promise was collected“, doložené není.
const evAsync = (start, arg, timeout = 180_000 * T) => runInPage(page, start, arg, timeout);
const simWait = (seconds) => waitForSim(page, seconds, Math.max(60_000, seconds * 6000) * T);
const shot = (n) => captureScreenshot(page, { path: `${out}/transit-${n}.png` });
const log = (...a) => console.log(...a);
const fails = [];
const check = (name, ok, info = '') => { log(`${ok ? '✔' : '✘'} ${name}${info ? ': ' + info : ''}`); if (!ok) fails.push(name); };
/** nastaví herní datum a čas (měsíc 1–12) */
const setTime = (month, day, hour) => ev(([m, d, h]) => { const g = window.game; g.time.setDate(g.time.today.y, m, d); g.time.day = 0; g.time.seconds = h * 3600; }, [month, day, hour]);
const notes = () => ev(() => window.__notes.splice(0));
/** teleport hráče a počkat na dlaždice */
const goto = async (x, z, h = 0) => {
  await ev(([x, z, h]) => { const g = window.game; g.player.spawn(x, z, h); g.rig.target.copy(g.player.pos); g.rig.snap(); }, [x, z, h]);
  await page.waitForFunction(([x, z]) => window.game.world.missingAround(x, z).missing === 0, [x, z], { timeout: 60000 * T });
  await simWait(0.05);
};

// Poslední jízda lanovky po uzavření: nesmí minout mezistanici a při otevření na ni skočit zpět.
await setTime(12, 1, 2);
const funi = await evAsync(({ id }) => {
  window.__pageJob.start(id);
  (async () => {
    try {
      const g = window.game, sys = g.transitSys;
      const c = sys.cars.find(c => c.kind === 'funicular' && c.line.stopS.length === 3);
      if (!c) { window.__pageJob.ok(id, null); return; }
      const stop = c.line.stopS[1];
      c.s = stop - 2; c.next = 1; c.dwell = 0; c.speed = 2;
      await g.waitSim(4);
      window.__pageJob.ok(id, { closed: !sys.lineActive(c.line), gap: c.s - stop, next: c.next, dwell: c.dwell });
    } catch (error) { window.__pageJob.fail(id, error); }
  })();
}, undefined, 60_000 * T);
check('lanovka při dojezdu mimo provoz nepřejede mezistanici', funi?.closed && Math.abs(funi.gap) < 0.1 && funi.next === 2 && funi.dwell > 0, JSON.stringify(funi));

// ---------- přívoz P5: mimo sezónu (prosinec) ----------
await setTime(12, 1, 12);
const p5 = await ev(() => { const g = window.game; const f = g.transitSys.ferryStops.find((f) => f.route.short === 'P5' && f.name === 'Výtoň'); return f ? { x: f.x, z: f.z } : null; });
check('přístaviště P5 Výtoň v datech', !!p5);
await goto(p5.x + 2, p5.z + 2);
const off = await ev(() => { const g = window.game; const f = g.transitSys.ferryStops.find((f) => f.route.short === 'P5'); return { msg: g.transitSys.ferryInfo(f.route, 'Výtoň'), active: g.transitSys.lineActive(g.transitSys.lines.find((l) => l.route.short === 'P5')) }; });
check('P5 v prosinci nejezdí a přístaviště to oznámí', !off.active && off.msg.includes('mimo sezónu'), off.msg);
await shot('ferry-offseason');

// ---------- přívoz P5 v sezóně: nástup, plavba, výstup ----------
await setTime(7, 15, 11);
const onBoat = await withoutRendering(page, () => evAsync(({ id }) => {
  window.__pageJob.start(id);
  (async () => {
    try {
      const g = window.game;
      for (let i = 0; i < 300; i++) {
        const car = g.transitSys.cars.find((c) => c.kind === 'ferry' && c.line.route.short === 'P5' && c.dwell > 3 && c.stoppedAt >= 0 && c.stoppedAt < c.line.variant.stops.length - 1);
        if (car) { g.player.spawn(car.mesh.position.x, car.mesh.position.z); g.transitSys.board(car); window.__pageJob.ok(id, { at: car.line.variant.stops[car.stoppedAt].name, to: car.line.variant.headsign }); return; }
        await g.waitSim(0.1);
      }
      window.__pageJob.ok(id, null);
    } catch (error) { window.__pageJob.fail(id, error); }
  })();
}, undefined, 180_000 * T));
check('nástup na přívoz P5 v červenci', !!onBoat, JSON.stringify(onBoat));
await simWait(0.05);
await shot('ferry-ride');
const sail = await withoutRendering(page, () => evAsync(({ id }) => {
  window.__pageJob.start(id);
  (async () => {
    try {
      const g = window.game; const c = g.transitSys.riding;
      if (!c) { window.__pageJob.ok(id, null); return; }
      const s0 = c.s, i0 = c.stoppedAt, from = c.line.variant.stops[i0]?.name;
      // plavba v simulovaném čase (game.simTime): při nízkém FPS trvá déle skutečného času
      const t0 = g.simTime;
      while (g.simTime - t0 < 150 && !(c.dwell > 1 && c.stoppedAt > i0)) await g.waitSim(0.1);
      const st = c.line.variant.stops[c.stoppedAt]?.name;
      const sailed = Math.round(c.s - s0);
      g.transitSys.exit(c);
      window.__pageJob.ok(id, { from, st, sailed, mode: g.player.mode, y: +c.mesh.position.y.toFixed(2) });
    } catch (error) { window.__pageJob.fail(id, error); }
  })();
}, undefined, 180_000 * T));
check('plavba přívozem na další přístaviště a výstup', !!sail && !!sail.st && sail.st !== sail.from && sail.sailed > 20 && sail.mode === 'foot', JSON.stringify(sail));

// ---------- trolejbus a trolejové vedení ----------
await setTime(12, 1, 12);
const tb = await ev(() => { const g = window.game; const l = g.transitSys.lines.find((l) => l.route.short === '53'); const [x, z] = l.track.sample(l.stopS[2]); return { x, z }; });
await goto(tb.x + 4, tb.z + 4);
await simWait(0.05);
const trolley = await ev(() => {
  const g = window.game;
  const cars = g.transitSys.cars.filter((c) => c.kind === 'trolleybus');
  const wires = g.transitSys.statics.children.filter((m) => m.name === 'trolley-wires');
  return { cars: cars.length, routes: [...new Set(cars.map((c) => c.line.route.short))].sort(), wires: wires.length, wiresVisible: wires.filter((m) => m.visible).length };
});
check('trolejbusy 51–53, 58 jezdí a vedení je vidět', trolley.cars > 0 && trolley.wiresVisible > 0, JSON.stringify(trolley));
const tbCar = await ev(() => { const g = window.game; const c = g.transitSys.cars.filter((c) => c.kind === 'trolleybus').sort((a, b) => a.mesh.position.distanceTo(g.player.pos) - b.mesh.position.distanceTo(g.player.pos))[0]; g.player.spawn(c.mesh.position.x + 6, c.mesh.position.z + 6); return c.line.route.short; });
await simWait(0.05);
await shot('trolleybus');
log('  trolejbus u hráče:', tbCar);

// ---------- noc: noční tramvaj, denní nejezdí, metro zavřené, uzel Lazarská ----------
await setTime(12, 2, 2.5);
// Čas na aktualizaci provozu a viditelnosti souprav po změně denní doby.
await simWait(0.55);
await page.waitForFunction(() => window.game.transitSys.lines.some((l) => l.route.mode === 'tram' && l.route.night && window.game.transitSys.lineActive(l)), null, { timeout: 30000 * T }).catch(() => {});
const night = await ev(() => {
  const g = window.game;
  const act = (l) => g.transitSys.lineActive(l);
  const lines = g.transitSys.lines.filter((l) => l.route.mode === 'tram');
  return {
    nightOn: [...new Set(lines.filter((l) => l.route.night && act(l)).map((l) => l.route.short))],
    dayOn: [...new Set(lines.filter((l) => !l.route.night && act(l)).map((l) => l.route.short))],
    visibleDay: g.transitSys.cars.filter((c) => c.kind === 'tram' && !c.line.route.night && c.mesh.visible).length,
  };
});
check('v noci jezdí noční tramvaje 91–99, denní ne', night.nightOn.length >= 9 && night.dayOn.length === 0 && night.visibleDay === 0, JSON.stringify(night));
const hub = await ev(() => window.game.transitSys.nightStops.find((n) => n.name === 'Lazarská'));
await goto(hub.x + 3, hub.z + 3);
const nt = await evAsync(({ id }) => {
  window.__pageJob.start(id);
  (async () => {
    try {
      const g = window.game;
      const deadline = g.simTime + 60;
      while (g.simTime < deadline) {
        const car = g.transitSys.cars.find((c) => c.kind === 'tram' && c.line.route.night && c.dwell > 3 && c.stoppedAt < c.line.variant.stops.length - 2);
        if (car) { g.player.spawn(car.mesh.position.x, car.mesh.position.z); g.transitSys.board(car); window.__pageJob.ok(id, car.line.route.short); return; }
        await g.waitSim(0.05);
      }
      window.__pageJob.ok(id, null);
    } catch (error) { window.__pageJob.fail(id, error); }
  })();
}, undefined, 90_000 * T);
await simWait(0.05);
await shot('night-tram');
check('jízda noční tramvají', !!nt && (await ev(() => !!window.game.transitSys.riding)), `linka ${nt}`);
await ev(() => { const g = window.game; if (g.transitSys.riding) g.transitSys.exit(g.transitSys.riding); });
await ev(() => window.game.transitSys.nightBoard('Lazarská'));
const hubHtml = await ev(() => document.querySelector('#dialog')?.textContent ?? document.body.innerText);
check('noční uzel Lazarská ukazuje odjezdy', /Lazarská/.test(hubHtml) && /9\d/.test(hubHtml));
await ev(() => { window.game.hud.closeDialog(); window.game.setPaused(false); });
const metro = await ev(() => { const g = window.game; const st = g.transit.metroStations.find((s) => s.name === 'Můstek'); g.metro.openMenu(st); return { scene: !!g.metro.scene, text: document.querySelector('#dialog')?.textContent ?? '' }; });
check('metro v noci zavřené a vstup to oznámí', !metro.scene && metro.text.includes('zavřeno'), metro.text.slice(0, 90));
await ev(() => { window.game.hud.closeDialog(); window.game.setPaused(false); });

// ---------- vlak: odjezdová tabule a jízda mezi nádražími ----------
await setTime(12, 2, 9);
const hl = await ev(() => { const g = window.game; const st = g.transit.railStations.find((s) => s.name === 'Praha-Holešovice'); return { x: st.x, z: st.z }; });
await goto(hl.x + 3, hl.z + 3);
const board = await ev(() => {
  const g = window.game;
  const st = g.transit.railStations.find((s) => s.name === 'Praha-Holešovice');
  const deps = g.transitSys.upcoming(st, 8);
  g.transitSys.openBoard(st);
  return { n: deps.length, rideable: deps.filter((d) => d.ride).map((d) => `${d.short}→${d.headsign}`), text: document.querySelector('#dialog')?.textContent?.slice(0, 120) };
});
check('odjezdová tabule Praha-Holešovice', board.n > 0 && board.rideable.length > 0, JSON.stringify(board));
await shot('rail-board');
await ev(() => { window.game.hud.closeDialog(); window.game.setPaused(false); });
const ride = await ev(() => {
  const g = window.game;
  const st = g.transit.railStations.find((s) => s.name === 'Praha-Holešovice');
  const d = g.transitSys.upcoming(st, 12).find((d) => d.ride);
  const { line, from } = d.ride;
  const to = line.variant.stops.length - 1 > from + 1 ? from + 2 : from + 1;
  const car = g.transitSys.rideTrain(d.t, line, from, to);
  return { line: d.short, from: line.variant.stops[from].name, to: line.variant.stops[to].name, riding: g.transitSys.riding === car };
});
check('nástup do vlaku z tabule', ride.riding, JSON.stringify(ride));
await simWait(0.05);
await shot('train-ride');
const arrived = await withoutRendering(page, () => evAsync(({ id }) => {
  window.__pageJob.start(id);
  (async () => {
    try {
      const g = window.game;
      // Při pauze se waitSim nemusí vrátit. Jedna lhůta platí pro celou jízdu.
      let timer;
      const limit = new Promise((resolve) => { timer = setTimeout(() => resolve(true), 300_000); });
      try {
        while (g.transitSys.riding) {
          const c = g.transitSys.riding;
          // Jako hráč: Tab přeskočí jízdu na další zastávku.
          if (!g.fading && c.dwell <= 0 && c.speed > 3) g.input.press('Tab');
          if (await Promise.race([g.waitSim(0.05), limit])) {
            const stop = c.line.variant.stops[c.stoppedAt >= 0 ? c.stoppedAt : c.next];
            throw new Error('Vypršel čas jízdy vlakem: ' + JSON.stringify({
              line: c.line.route.short, stop: stop?.name ?? null, speed: c.speed, dwell: c.dwell,
            }));
          }
        }
      } finally { clearTimeout(timer); }
      window.__pageJob.ok(id, { riding: !!g.transitSys.riding, mode: g.player.mode, pos: [Math.round(g.player.pos.x), Math.round(g.player.pos.z)], temp: g.transitSys.cars.filter((c) => c.temp).length });
    } catch (error) { window.__pageJob.fail(id, error); }
  })();
}, undefined, 320_000 * T));
const trainNotes = await notes();
check('jízda vlakem s hlášením a výstup na jiném nádraží', !arrived.riding && arrived.mode === 'foot' && trainNotes.some((t) => t.includes(`Cíl: ${ride.to}`)) && trainNotes.some((t) => t.startsWith('Příští stanice')), JSON.stringify(arrived) + ' ' + trainNotes.filter((t) => /stanice|Cíl/.test(t)).join(' | '));
await simWait(0.05);
await shot('train-arrival');

// ---------- vlak na koleji z OSM: jednokolejka a dvoukolejka (#116) ----------
await ev(() => { const g = window.game; if (g.transitSys.riding) g.transitSys.exit(g.transitSys.riding); });
// místa mimo tunely: S5 u Bubnů (jednokolejka), S2 v Libni (dvoukolejka)
for (const [name, short, dir, s, expectOff] of [['single', 'S5', 0, 2650, 0], ['double', 'S2', 1, 3100, 2]]) {
  const at = await ev(([short, dir, s]) => {
    const line = window.game.transitSys.lines.find((l) => l.route.short === short && l.variant.dir === dir);
    if (!line) return null;
    const [x, z, h] = line.track.sample(s);
    return { x, z, h };
  }, [short, dir, s]);
  check(`vlak ${short} (${name}) v datech`, !!at);
  if (!at) continue;
  await goto(at.x, at.z);
  const r = await ev(([short, dir, s]) => {
    const g = window.game, ts = g.transitSys;
    const line = ts.lines.find((l) => l.route.short === short && l.variant.dir === dir);
    // stojící souprava na zvoleném místě (dočasný vůz, po kontrole se odebere)
    const { mesh, extra, length, partLen, gap } = ts.makeMesh('train', line);
    const car = { line, s: s + length / 2, speed: 0, dwell: 1e6, next: line.stopS.findIndex((x) => x > s + length), mesh, stoppedAt: -1, kind: 'train', length, partLen, gap, y: 0, extra, temp: true };
    ts.cars.push(car);
    ts.place(car, g.player.pos);
    window.__railCar = car;
    // vzdálenost středů vozů od nejbližší koleje railway=rail z načtených dlaždic
    const rails = g.world.rails.filter((rr) => rr.t === 'rail');
    const dist = (x, z) => {
      let best = Infinity;
      for (const rr of rails) for (let i = 0; i + 3 < rr.p.length; i += 2) {
        const ax = rr.p[i], az = rr.p[i + 1], ex = rr.p[i + 2] - ax, ez = rr.p[i + 3] - az, L2 = ex * ex + ez * ez;
        let u = L2 > 0 ? ((x - ax) * ex + (z - az) * ez) / L2 : 0;
        u = u < 0 ? 0 : u > 1 ? 1 : u;
        best = Math.min(best, Math.hypot(x - ax - u * ex, z - az - u * ez));
      }
      return best;
    };
    const parts = [mesh, ...(extra ?? [])].map((o) => dist(o.position.x, o.position.z)).sort((a, b) => a - b);
    // posun od osy GTFS (kladný vpravo) uprostřed soupravy
    const [ax, az, ah] = line.poly.sample(line.poly.project(mesh.position.x, mesh.position.z).s);
    const off = (mesh.position.x - ax) * -Math.cos(ah) + (mesh.position.z - az) * Math.sin(ah);
    // pohled šikmo shora podél soupravy (hráč skrytý uprostřed soupravy)
    g.player.spawn(mesh.position.x, mesh.position.z, 0);
    g.player.setVisible(false);
    g.rig.setMode(55, 2, false);
    g.rig.yaw = ah + Math.PI + 0.35; g.rig.pitch = 0.38; g.rig.target.copy(g.player.pos); g.rig.snap();
    return { median: parts[parts.length >> 1], max: parts[parts.length - 1], cars: parts.length, off };
  }, [short, dir, s]);
  check(`vlak ${short} na ${name === 'single' ? 'jednokolejce' : 'dvoukolejce'} leží na koleji z OSM (medián vozů ≤ 0,5 m)`, r.median <= 0.5 && Math.abs(r.off - expectOff) < 0.7, `medián ${r.median.toFixed(2)} m, max ${r.max.toFixed(2)} m, ${r.cars} vozů, posun od osy GTFS ${r.off.toFixed(2)} m`);
  await simWait(0.05);
  await shot(`train-${name}-track`);
  await ev(() => { const g = window.game; g.transitSys.removeCar(window.__railCar); g.player.setVisible(true); g.rig.setMode(6, 1.6, true); });
}

// ---------- řidič tramvaje ----------
await ev(() => { const g = window.game; if (g.transitSys.riding) g.transitSys.exit(g.transitSys.riding); });
await setTime(12, 2, 10);
const drv = await ev(() => {
  const g = window.game;
  const lines = g.tramDriver.lines();
  const l = lines[0];
  g.tramDriver.start(l, 0);
  return { offered: lines.map((l) => l.route.short), line: l.route.short };
});
await page.waitForFunction(() => window.game.tramDriver.active && !window.game.fading, null, { timeout: 10_000 * T });
check('řidič tramvaje: směna začala', await ev(() => window.game.tramDriver.active), JSON.stringify(drv));
check('provoz vidí řízenou tramvaj včetně délky soupravy', await ev(() => {
  const g = window.game, sh = g.tramDriver.shift;
  return !!sh && g.transitSys.roadBodies().some(b => b.kind === 'tram' && b.track === sh.line.track &&
    b.front === sh.s && b.speed === sh.speed && b.length > 20 && Math.hypot(b.x - sh.mesh.position.x, b.z - sh.mesh.position.z) < 0.1);
}));

/** ovládání přes klávesy: dveře, jízda, brzdění u další zastávky */
const driveToNextStop = async () => {
  await page.keyboard.press('KeyE'); // otevřít dveře
  await simWait(5.6);
  await page.keyboard.press('KeyE'); // zavřít
  await simWait(0.05);
  await page.keyboard.down('KeyW');
  const t0 = await ev(() => window.game.simTime);
  while ((await ev(() => window.game.simTime)) - t0 < 150) {
    const st = await ev(() => { const g = window.game; const sh = g.tramDriver.shift; if (!sh) return null; const d = sh.line.stopS[sh.next] - sh.s; return { d, v: sh.speed, lim: sh.limit[Math.round(sh.s / 5)] }; });
    if (!st) break;
    const brakeDist = (st.v * st.v) / (2 * 1.5) + 3;
    const ahead = await ev(() => { const g = window.game; const sh = g.tramDriver.shift; let m = 99; for (let d = 0; d <= 40; d += 5) m = Math.min(m, sh.limit[Math.min(sh.limit.length - 1, Math.round((sh.s + d) / 5))]); return m; });
    if (st.d < brakeDist || st.v > ahead - 0.3) { await page.keyboard.up('KeyW'); await page.keyboard.down('KeyS'); } else { await page.keyboard.up('KeyS'); await page.keyboard.down('KeyW'); }
    if (st.d < 3 && st.v < 0.3) break;
    await simWait(0.05);
  }
  // dobrzdit do zastavení
  await page.keyboard.up('KeyW'); await page.keyboard.down('KeyS');
  await page.waitForFunction(() => { const sh = window.game.tramDriver.shift; return !sh || sh.speed < 0.05; }, null, { timeout: 20000 * T });
  await page.keyboard.up('KeyS');
  await simWait(0.05);
};
await withoutRendering(page, driveToNextStop);
// po obnovení kreslení nechat vykreslit snímek nového stavu
await simWait(0.05);
await shot('tram-driver');
await withoutRendering(page, driveToNextStop);
const shift = await ev(() => { const sh = window.game.tramDriver.shift; return sh ? { served: sh.served, score: Math.round(sh.scoreSum / Math.max(1, sh.served)), penalties: Math.round(sh.penalties), next: sh.next, mission: document.querySelector('#hud-mission')?.textContent ?? '' } : null; });
check('řidič tramvaje: obsluha zastávek se skóre', !!shift && shift.served >= 2, JSON.stringify(shift));
// Nováček může odjet jinou linku. Pokuty (např. dvě červené) smějí vynulovat tarif,
// ale částka připsaná na účet vždy musí odpovídat obslouženým zastávkám a pokutám.
const { money0, expectedPay } = await evAsync(({ id }) => {
  window.__pageJob.start(id);
  import('/src/transit/schedule.ts').then(({ driverPay }) => {
    const g = window.game, sh = g.tramDriver.shift;
    const expectedPay = sh && sh.s > sh.line.stopS[sh.startIdx] + 50
      ? driverPay(sh.served, sh.scoreSum / Math.max(1, sh.served), Math.round(sh.penalties)) : 0;
    window.__pageJob.ok(id, { money0: g.economy.money, expectedPay });
  }, (error) => window.__pageJob.fail(id, error));
});
await page.keyboard.press('KeyF');
await page.waitForFunction(() => !window.game.tramDriver.active && !window.game.fading, null, { timeout: 10_000 * T });
const fin = await ev((m0) => { const g = window.game; return { active: g.tramDriver.active, last: g.tramDriver.last, paid: g.economy.money - m0, mode: g.player.mode }; }, money0);
check('řidič tramvaje: konec směny a výplata', !fin.active && fin.last?.pay === expectedPay && fin.paid === expectedPay && fin.mode === 'foot', JSON.stringify({ ...fin, expectedPay }));
await ev(() => { window.game.hud.closeDialog(); window.game.setPaused(false); });

const tele = await ev(() => window.game.telemetry.snapshot());
log('telemetrie', JSON.stringify({ fps: tele.fps, p95: tele.p95, calls: tele.calls, tris: tele.triangles }));
if (errs.length) { console.log('CHYBY V KONZOLI:\n' + errs.join('\n')); fails.push('konzole'); }
else console.log('bez chyb v konzoli');
await b.close();
if (fails.length) { console.log('SELHALO:', fails.join(', ')); process.exit(1); }
