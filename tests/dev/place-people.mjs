// Lidé na nových místech (C2c #66): snímky a kontroly v běžící hře.
// - zastávka MHD: čekající u nástupiště, příjezd tramvaje, nástup (čekající zmizí ve dveřích) a výstup;
// - interiéry (hospoda, kavárna, obchod, muzeum, kostel, divadlo): postavy ve vlastním vykreslovači, první vstup
//   bez nově zkompilovaných programů po zobrazení scény a doba snímků při vstupu (snímky nad 25 ms se hodnotí jen
//   při load average < 6, jinak jen počet programů), po odchodu chodci venku beze změny (postavy i geometrie);
// - terminál letiště a Zoo (návštěvníci u výběhů).
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/place-people.mjs [--shots=test-results/place-people]
//          [--only=stop,interior,terminal,zoo] [--date=2026,7,15 --types=pub,cafe (jen interiéry)]
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const dir = arg('shots') ?? 'test-results/place-people';
const only = arg('only')?.split(',');
const want = (k) => !only || only.includes(k);
mkdirSync(dir, { recursive: true });

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const ev = (fn, a) => page.evaluate(fn, a);
const frames = (n = 2) => ev(async (n) => { for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r)); }, n);
const out = { load: loadavg()[0], checks: [] };
const fails = [];
const check = (name, ok, info) => { out.checks.push({ name, ok, info }); console.log(`${ok ? '✓' : '✗'} ${name}${info ? ` (${info})` : ''}`); if (!ok) fails.push(name); };
const shot = async (name) => { await frames(3); await page.screenshot({ path: `${dir}/${name}.png` }); console.log(`  snímek ${dir}/${name}.png`); };

await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page);
await waitGameProgress(page, { timeout: 60_000 });
out.loadStats = await ev(() => ({ ...window.game.loadStats }));
console.log('načítání', JSON.stringify(out.loadStats));
await ev(() => {
  const g = window.game;
  g.hud.notify = () => {};
  window.__cam = (at, look) => {
    g.rig.update = function () { this.camera.position.set(...at); this.camera.lookAt(...look); };
  };
  window.__camOff = () => { delete g.rig.update; };
});

const setScene = (date, hour, weather = 'clear') => ev(({ date, hour, weather }) => {
  const g = window.game;
  g.time.setDate(...date); g.time.seconds = hour * 3600; g.time.paused = true;
  g.city.weather.force(weather, 48, true);
}, { date, hour, weather });
const placeXZ = async (x, z, h = 0) => {
  await ev(({ x, z, h }) => { const g = window.game; g.player.spawn(x, z, h); g.rig.target.copy(g.player.pos); g.rig.snap(); }, { x, z, h });
  await page.waitForFunction(() => {
    const w = window.game.world, p = window.game.player.pos;
    return w.stats.farMs > 0 && w.isAreaLoaded(p.x, p.z, 300) && w.lodPending === 0;
  }, null, { timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(1200);
};

// ---------- zastávka MHD ----------
if (want('stop')) {
  await setScene([2026, 12, 10], 7.9);
  // tramvajové nástupiště s nejvíc linkami u Národní třídy
  const [nx, nz] = toLocal(50.0817, 14.4196);
  await placeXZ(nx, nz);
  await ev(() => { window.game.time.paused = false; });
  const pl = await ev(({ nx, nz }) => {
    const g = window.game, sp = g.stopPeople;
    // nástupiště se sestaví při první aktualizaci
    const list = sp.platforms ?? [];
    let best = null, bs = -Infinity;
    for (const p of list) {
      if (p.kind !== 'tram') continue;
      const d = Math.hypot(p.x - nx, p.z - nz);
      const score = p.routes.length * 40 - d;
      if (d < 600 && score > bs) { bs = score; best = p; }
    }
    if (!best) return null;
    window.__pl = best;
    return { x: best.x, z: best.z, nx: best.nx, nz: best.nz, dx: best.dx, dz: best.dz, routes: best.routes.map((r) => r.short), y: best.y };
  }, { nx, nz });
  check('nástupiště tramvaje nalezeno', !!pl, pl ? `linky ${pl.routes.join(', ')}` : '');
  if (pl) {
    await placeXZ(pl.x + pl.nx * 7 - pl.dx * 8, pl.z + pl.nz * 7 - pl.dz * 8, Math.atan2(-pl.nx, -pl.nz));
    await page.waitForFunction(() => window.game.stopPeople.activePlatforms.includes(window.__pl), null, { timeout: 10_000 }).catch(() => {});
    // CPU zastávek za snímek (StopPeople.update včetně pohybu postav)
    const cpu = await ev(async () => {
      const sp = window.game.stopPeople, orig = sp.update, t = [];
      sp.update = function (...a) { const t0 = performance.now(); orig.apply(this, a); t.push(performance.now() - t0); };
      for (let i = 0; i < 180; i++) await new Promise((r) => requestAnimationFrame(r));
      sp.update = orig;
      t.sort((a, b) => a - b);
      return { mean: t.reduce((a, b) => a + b, 0) / t.length, p95: t[Math.floor(t.length * 0.95)], max: t[t.length - 1] };
    });
    out.stopCpu = cpu;
    console.log(`  CPU zastávek: průměr ${cpu.mean.toFixed(3)} ms, p95 ${cpu.p95.toFixed(3)} ms, max ${cpu.max.toFixed(2)} ms`);
    const waiting = await ev(() => window.game.stopPeople.count);
    check('na zastávkách v okolí čekají lidé', waiting > 0, `${waiting} postav, ${await ev(() => window.game.stopPeople.activePlatforms.length)} nástupišť`);
    // kamera z chodníku na nástupiště
    const cam = [pl.x + pl.nx * 4.5 + pl.dx * 7, pl.y + 3.2, pl.z + pl.nz * 4.5 + pl.dz * 7];
    const look = [pl.x - pl.dx * 12 + pl.nx * 1.5, pl.y + 1.1, pl.z - pl.dz * 12 + pl.nz * 1.5];
    await ev(({ cam, look }) => window.__cam(cam, look), { cam, look });
    await shot('stop-waiting');
    // příjezd vozu: sledovat vůz stojící u nástupiště a počty
    await ev(() => {
      const g = window.game, sp = g.stopPeople;
      const pl = window.__pl;
      window.__stopLog = { arrived: 0, boardedGone: 0, alighted: 0, before: 0 };
      const orig = sp.carArrived.bind(sp);
      sp.carArrived = (a, car, h) => {
        if (a.pl === pl) { window.__stopLog.arrived++; window.__stopLog.before = a.waiting.length; window.__stopLog.car = car; }
        orig(a, car, h);
        if (a.pl === pl) { window.__stopLog.boarders = a.waiting.filter((w) => w.boarding).length; window.__stopLog.alight = a.alight; }
      };
    });
    const arrived = await page.waitForFunction(() => window.__stopLog.arrived > 0, null, { timeout: 240_000 }).then(() => true, () => false);
    check('vůz zastavil u sledovaného nástupiště', arrived);
    if (arrived) {
      await page.waitForTimeout(2200);
      await shot('stop-boarding');
      await page.waitForTimeout(2500);
      await shot('stop-boarding-2');
      const log = await ev(() => { const l = window.__stopLog, a = window.game.stopPeople.active.get(window.__pl); return { before: l.before, boarders: l.boarders, alight: l.alight, now: a?.waiting.length ?? -1, others: a?.others.length ?? -1 }; });
      check('nástup a výstup', log.boarders + log.alight > 0 || log.before === 0, JSON.stringify(log));
      await page.waitForTimeout(9000);
      const after = await ev(() => { const a = window.game.stopPeople.active.get(window.__pl); return { waiting: a?.waiting.length ?? -1, boarding: a?.waiting.filter((w) => w.boarding).length ?? -1 }; });
      check('po odjezdu nikdo nezůstal v nástupu', after.boarding === 0, JSON.stringify(after));
    }
    await ev(() => { window.__camOff(); window.game.time.paused = true; });
  }
}

// ---------- interiéry ----------
/** vstup do interiéru se záznamem snímků a programů; vrací měření */
const enterMeasured = (type, name, seed) => ev(async ({ type, name, seed }) => {
  const g = window.game, info = g.renderer.info;
  const stamps = [];
  let run = true;
  const loop = (t) => { stamps.push(t); if (run) requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  const p0 = info.programs.length;
  // počet programů přesně při přepnutí scény (Interiors.onChange na konci přechodu)
  let pSwap = -1;
  const prev = g.interiors.onChange;
  g.interiors.onChange = (s) => { if (s) pSwap = info.programs.length; prev?.(s); };
  const p = g.player.pos;
  if (type === 'terminal') g.airport.airport.enterTerminal('city');
  else g.interiors.enter(type, name, p.x, p.z, seed);
  // čekat na zobrazení scény
  while (!g.interiors.scene) await new Promise((r) => requestAnimationFrame(r));
  const showIdx = stamps.length;
  g.interiors.onChange = prev;
  const pShown = pSwap;
  for (let i = 0; i < 40; i++) await new Promise((r) => requestAnimationFrame(r));
  run = false;
  const pAfter = info.programs.length;
  const dts = stamps.slice(1).map((t, i) => t - stamps[i]);
  return {
    programsBefore: p0, programsAtShow: pShown, newAfterShow: pAfter - pShown, compiledByWarmup: pShown - p0,
    maxFrame: Math.max(...dts), over25: dts.filter((d) => d > 25).length, frames: dts.length,
    people: g.interiors.crowd?.count ?? 0, calls: info.render.calls, tris: info.render.triangles,
    /** dlouhé snímky: pořadí vůči prvnímu snímku uvnitř (záporné = během zatmívání venku) */
    long: dts.map((d, i) => [i + 1 - showIdx, Math.round(d)]).filter(([, d]) => d > 25),
  };
}, { type, name, seed });

const outdoorState = () => ev(() => {
  const g = window.game, pm = g.people;
  const props = g.renderer.properties;
  const geo = pm.mesh.geometry;
  return {
    peds: g.city.peds.count, people: pm.count,
    // geometrie postav venku je na GPU (nebyla uvolněna)
    uploaded: !!props.get(geo.attributes.position)?.__webglInit || g.renderer.info.memory.geometries > 0,
    disposedFlag: geo.userData.__disposed === true,
  };
});

/** vstup, kontroly, snímek a odchod; `back` = kam se po odchodu vrátit (interiéry nepřesouvají hráče jinam) */
const enterCheck = async (type, name, seed, back = null) => {
  const load = loadavg()[0];
  {
    const m = await enterMeasured(type, name, seed);
    const ok = m.newAfterShow === 0 && (load >= 6 || m.over25 === 0);
    check(`vstup ${type}: po zobrazení žádný nový program${load < 6 ? ', žádný snímek nad 25 ms' : ''}`, ok,
      `programy ${m.programsBefore}→${m.programsAtShow} (+${m.newAfterShow} po zobrazení), max snímek ${m.maxFrame.toFixed(1)} ms, nad 25 ms ${m.over25}/${m.frames}, postav ${m.people}, dc ${m.calls}, tr ${m.tris}, load ${load.toFixed(1)}`);
    console.log('   dlouhé snímky [pořadí vůči zobrazení, ms]:', JSON.stringify(m.long));
    check(`postavy v interiéru ${type}`, m.people > 0, `${m.people}`);
    out[`interior-${type}`] = m;
    // pohled z místa příchodu dovnitř
    await ev(() => { const g = window.game; g.rig.pitch = 0.15; });
    await shot(`interior-${type}`);
    // odchod (terminál: k MHD)
    await ev(async (type) => { const g = window.game; if (type === 'terminal') await g.airport.airport.leaveTerminal('city'); else await g.interiors.exit(); }, type);
    await frames(10);
    const people = await ev(() => ({ inside: window.game.interiors.crowd.count, parent: !!window.game.interiors.crowd.people.mesh.parent }));
    check(`po odchodu z ${type} interiér bez postav`, people.inside === 0 && !people.parent, JSON.stringify(people));
    if (back) await placeXZ(...back);
  }
};

if (want('interior')) {
  await setScene(arg('date')?.split(',').map(Number) ?? [2026, 12, 10], 19.5);
  const [ox, oz] = toLocal(50.08745, 14.42095);
  await placeXZ(ox, oz);
  await page.waitForFunction(() => window.game.city.peds.count > 20, null, { timeout: 30_000 }).catch(() => {});
  await ev(() => { const g = window.game; g.people.mesh.geometry.addEventListener('dispose', () => { g.people.mesh.geometry.userData.__disposed = true; }); });
  const before = await outdoorState();
  const types = [['pub', 'U Zlatého tygra (test)', 11], ['cafe', 'Kavárna (test)', 12], ['shop', 'Obchod (test)', 13], ['museum', 'Muzeum (test)', 14], ['church', 'Kostel (test)', 15], ['theatre', 'Divadlo (test)', 16], ['hotel', 'Hotel (test)', 17]].filter(([t]) => !arg('types') || arg('types').split(',').includes(t));
  for (const [type, name, seed] of types) await enterCheck(type, name, seed, [ox, oz]);
  const after = await outdoorState();
  check('chodci venku po vstupech a odchodech žijí, geometrie postav neuvolněná', after.peds > 0 && after.people > 0 && !after.disposedFlag, `před ${JSON.stringify(before)}, po ${JSON.stringify(after)}`);
  // druhý vstup do hospody: bez nových programů i bez předkompilace
  if (want('interior')) {
    const m = await enterMeasured('pub', 'U Zlatého tygra (test)', 11);
    check('druhý vstup do hospody bez nových programů', m.programsAtShow === m.programsBefore && m.newAfterShow === 0, `${m.programsBefore}→${m.programsAtShow}→+${m.newAfterShow}`);
    await ev(() => window.game.interiors.exit());
    await frames(10);
  }
}

// ---------- terminál letiště ----------
if (want('terminal')) {
  await setScene([2026, 12, 10], 8.5);
  // taxíkem na letiště (načte okolí a letiště), pak vstup do haly
  await ev(() => window.game.airport.travel('taxi', 'airport'));
  await page.waitForFunction(() => !!window.game.airport.airport, null, { timeout: 120_000 }).catch(() => {});
  await page.waitForTimeout(3000);
  await enterCheck('terminal', '', 0);
}

// ---------- Zoo ----------
if (want('zoo')) {
  await setScene([2026, 7, 15], 12.5);
  // u výběhu slonů (Údolí slonů), hráč s platnou vstupenkou
  await ev(() => { window.game.attractions.tickets.set('zoo', 99991231); });
  await placeXZ(-1110 + 24, -3505 + 6, -Math.PI / 2);
  await page.waitForFunction(() => window.game.attractions.zoo.built, null, { timeout: 90_000 }).catch(() => {});
  await page.waitForFunction(() => (window.game.attractions.zoo.visitors?.count ?? 0) > 3, null, { timeout: 20_000 }).catch(() => {});
  const n = await ev(() => window.game.attractions.zoo.visitors?.count ?? 0);
  check('návštěvníci u výběhů Zoo', n > 0, `${n}`);
  await ev(() => { const g = window.game; const y = g.collision.groundAt(-1080, -3495).y; window.__cam([-1080, y + 4, -3495], [-1110, y + 0.5, -3505]); });
  await ev(() => { window.game.time.paused = false; });
  await shot('zoo');
  await ev(() => window.__camOff());
}

check('bez chyb v konzoli', errors.length === 0, errors.slice(0, 5).join(' | '));
writeFileSync(`${dir}/report.json`, JSON.stringify(out, null, 2));
await browser.close();
if (fails.length) { console.log(`\nselhalo: ${fails.join(', ')}`); process.exit(1); }
