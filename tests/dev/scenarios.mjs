import { captureScreenshot } from '../lib/screenshot.mjs';
// Scénáře hráče mimo zlatou cestu (tests/dev/golden.mjs), s kontrolami: elektrokolo z půjčovny (poplatek, jízda,
// výstup), práce taxikáře (zakázka, zákazník, cíl, tarif), jízda MHD bez jízdenky (revizor, pokuta), zaparkované
// auto (jízda, výstup mimo budovu). Klávesy F a W jako hráč; na začátek scénáře se hráč přesune teleportem.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/scenarios.mjs [adresář pro snímky]
//          (PW_SWIFTSHADER=1 = softwarový WebGL; PW_BROWSER=firefox|webkit = jiný engine, Firefox pod xvfb-run;
//           VIEWPORT=640x360 = menší obraz pro Mesu)
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { giveTaxiPermit } from '../lib/taxi-permit.mjs';
import { collectDiagnostics } from '../lib/console.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { firefox, webkit } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { engine, launchBrowser, soft, scenarioUrl } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const out = process.argv[2] ?? 'test-results/scenarios';
mkdirSync(out, { recursive: true });
const T = soft ? 5 : 1;
const b = engine === 'firefox' ? await firefox.launch({ firefoxUserPrefs: { 'webgl.force-enabled': true } })
  : engine === 'webkit' ? await webkit.launch()
  : await launchBrowser({ longRun: true });
console.log('prohlížeč:', engine, b.version());
const [width, height] = (process.env.VIEWPORT ?? '1280x720').split('x').map(Number);
const page = await b.newPage({ viewport: { width, height }, locale: 'cs-CZ' });
await fixClock(page);
const errs = [];
collectDiagnostics(page, errs);
const ev = (fn, arg) => page.evaluate(fn, arg);
const fails = [];
const check = (name, ok, info = '') => { console.log(`${ok ? '✔' : '✘'} ${name}${info ? ': ' + info : ''}`); if (!ok) fails.push(name); };
const shot = (n) => captureScreenshot(page, { path: `${out}/${n}.jpg`, type: 'jpeg', quality: 85 });
const r1 = (v) => Math.round(v * 10) / 10;
const waitSim = (s) => waitForSim(page, s, Math.max(10000, s * 3000) * T);
const key = async (code) => { await page.keyboard.press(code); await waitSim(0.15); };
/** držení klávesy po dobu simulovaného času */
const hold = async (code, s) => {
  await page.keyboard.down(code);
  try { await waitSim(s); } finally { await page.keyboard.up(code); }
};
const settle = async () => {
  await page.waitForFunction(() => { const p = window.game.player.pos; return window.game.world.missingAround(p.x, p.z).missing === 0; }, null, { timeout: 60000 * T });
  await waitSim(0.5);
};
const notesSince = (i) => ev((i) => window.__notes.slice(i), i);
const noteCount = () => ev(() => window.__notes.length);
const st = () => ev(() => {
  const g = window.game, p = g.player.pos, v = g.vehicles.current;
  return { x: p.x, z: p.z, mode: g.player.mode, money: g.economy.money, veh: v ? { kind: v.kind, x: v.pos.x, z: v.pos.z, speed: v.speed } : null, inside: g.collision.inside(p.x, p.z, p.y + 0.5) };
});
/** stání: zastavit (mezerník) a vystoupit (F) */
const stopAndExit = async () => {
  for (let i = 0; i < 20 && Math.abs((await st()).veh?.speed ?? 0) > 1; i++) await hold('Space', 0.5);
  const s0 = await st();
  await key('KeyF');
  await waitSim(0.3);
  const s1 = await st();
  return `před F ${s0.mode}, rychlost ${r1(s0.veh?.speed ?? 0)} m/s → ${s1.mode}`;
};
/** Z chodníku může W mířit přímo do zdi. Ověř, že se hráč dokáže vzdálit aspoň jedním směrem. */
const walks = async () => {
  let best = 0;
  for (const code of ['KeyW', 'KeyS', 'KeyA', 'KeyD']) {
    const a = await st(); await hold(code, 1); const c = await st();
    best = Math.max(best, Math.hypot(c.x - a.x, c.z - a.z));
    if (best > 0.5) break;
  }
  return best;
};
/** vozidlo daného druhu nejblíž bodu, hráč 3 m vedle něj, natočený k němu */
const goTo = (kind, x, z) => ev(async ([kind, x, z]) => {
  const g = window.game;
  const vs = g.vehicles.vehicles.filter((v) => v.kind === kind && !v.occupied && !v.queueOnly).sort((a, c) => Math.hypot(a.pos.x - x, a.pos.z - z) - Math.hypot(c.pos.x - x, c.pos.z - z));
  let v = vs[0];
  if (kind === 'car') {
    const { driveClear } = await import('/tests/dev/lib/scenario-car-clear.mjs');
    for (const candidate of vs) {
      if (await driveClear(g, candidate)) { v = candidate; break; }
      v = null;
    }
  }
  if (!v) return null;
  const fx = v.pos.x + Math.sin(v.heading + Math.PI / 2) * 2.5, fz = v.pos.z + Math.cos(v.heading + Math.PI / 2) * 2.5;
  g.player.spawn(fx, fz, Math.atan2(v.pos.x - fx, v.pos.z - fz));
  g.rig.target.copy(g.player.pos); g.rig.snap();
  return { x: v.pos.x, z: v.pos.z, fee: v.spec.fee, paid: v.paid };
}, [kind, x, z]);

const url = scenarioUrl(process.env.GAME_URL ?? 'http://localhost:5174/');
url.searchParams.set('title', '0');
await page.goto(url.href);
await startGame(page, { buttonTimeout: 180000 * T });
await waitGameProgress(page, { timeout: 60000 * T });
await clearWeather(page);
await ev(() => {
  const g = window.game;
  g.time.seconds = 10 * 3600;
  g.city.weather.force('clear', 48, true);
  window.__notes = [];
  const n = g.hud.notify.bind(g.hud);
  g.hud.notify = (t, k, ms) => { window.__notes.push(String(t)); n(t, k, ms); };
});
await settle();

// ---------- 1. elektrokolo ----------
{
  const bike = await goTo('ebike', 0, 0);
  await settle();
  const a = await st();
  await key('KeyF');
  const b1 = await st();
  check('1a. elektrokolo: nástup F, poplatek', b1.mode === 'vehicle' && b1.veh?.kind === 'ebike' && a.money - b1.money === bike.fee, `${a.money} → ${b1.money} Kč (poplatek ${bike.fee})`);
  await hold('KeyW', 3);
  const b2 = await st();
  check('1b. elektrokolo jede (W)', Math.hypot(b2.veh.x - bike.x, b2.veh.z - bike.z) > 5, `${r1(Math.hypot(b2.veh.x - bike.x, b2.veh.z - bike.z))} m, ${r1(b2.veh.speed * 3.6)} km/h`);
  await shot('1-ebike');
  await stopAndExit();
  const b3 = await st();
  const w = await walks();
  check('1c. výstup z kola (F), hráč pěšky mimo budovu a jde', b3.mode === 'foot' && !b3.inside && w > 0.5, `posun ${r1(w)} m`);
}

// ---------- 2. taxikář ----------
{
  await giveTaxiPermit(page);
  const taxi = await goTo('taxi', 0, 0);
  check('2. taxi k dispozici', !!taxi);
  if (taxi) {
    await settle();
    await key('KeyF');
    await waitSim(1.5);
    const queue = await ev(() => {
      const job = window.game.taxi, status = job.queueStatus;
      return status && { ...status, carsAhead: job.stands.get(status.standId)?.queueCars.length };
    });
    if (queue) {
      check('2a. příjezd na stanoviště zařadí taxi do fronty',
        queue.position === queue.carsAhead && queue.text.includes('Stanoviště') && queue.text.includes(String(queue.carsAhead)),
        `${queue.position} vozů před hráčem; ${queue.text}`);
      await ev(() => {
        const g = window.game;
        for (let i = 0; i < 12 && !g.taxi.offer; i++) g.taxi.update(1800);
      });
    }
    await page.waitForFunction(() => window.game.taxi.offer);
    check('2a. nabídka není přijatá mise', await ev(() => !window.game.missions.current && !!window.game.taxi.offerPanel()));
    await key('KeyN');
    check('2a. odmítnutí bez cestujícího', await ev(() => !window.game.taxi.offer && !window.game.taxi.customer));
    if (queue) await ev(() => { const g = window.game; for (let i = 0; i < 8 && !g.taxi.offer; i++) g.taxi.update(1800); });
    await page.waitForFunction(() => window.game.taxi.offer, null, { timeout: 90000 });
    await key('KeyE');
    // dojezd k zákazníkovi a do cíle: vůz se přesune na místo (řízení po ulicích ověřuje roads.mjs)
    const pick = await ev(() => { const j = window.game.taxi; const c = j?.customer; return c ? { x: c.x, z: c.z } : null; });
    check('2b. zákazník čeká na ulici', !!pick, pick ? `[${Math.round(pick.x)}, ${Math.round(pick.z)}]` : 'nenalezen');
    if (pick) {
      await ev(([x, z]) => { const v = window.game.vehicles.current; v.pos.x = x + 4; v.pos.z = z; v.speed = 0; }, [pick.x, pick.z]);
      await page.waitForFunction(() => window.game.taxi.dest);
      check('2c. cestující na zadním sedadle, taxametr běží', await ev(() => window.game.taxi.customer.state === 4 && window.game.missions.panel().details.includes('Taxametr')));
      if (await ev(() => window.game.missions.current.objectives.length === 3)) {
        await ev(() => { const g = window.game; Object.assign(g.vehicles.current.pos, { x: g.taxi.dest.x, z: g.taxi.dest.z }); });
        await page.waitForFunction(() => window.game.missions.current.step === 2);
      }
      const dest = await ev(() => { const j = window.game.taxi; const d = j?.dest; return d ? { x: d.x, z: d.z, name: d.lm.name } : null; });
      check('2c. zákazník nastoupil a řekl cíl', !!dest, dest ? dest.name : '');
      if (dest) {
        const m0 = (await st()).money;
        // nejdřív načíst dlaždice u cíle (bez nich nejsou kolize a volné místo by padlo do budovy), pak na volné místo
        await ev(([x, z]) => { const v = window.game.vehicles.current; v.pos.x = x; v.pos.z = z; v.speed = 0; }, [dest.x, dest.z]);
        await page.waitForFunction(([x, z]) => window.game.world.missingAround(x, z).missing === 0, [dest.x, dest.z], { timeout: 60000 * T });
        await ev(([x, z]) => { const g = window.game, v = g.vehicles.current, f = g.collision.freeSpot(x, z, 2, 40) ?? { x: x + 10, z }; v.pos.x = f.x; v.pos.z = f.z; v.speed = 0; }, [dest.x, dest.z]);
        await settle();
        await waitSim(1);
        const m1 = (await st()).money;
        // služební vůz (#198): jízdné patří firmě, řidič dostane spropitné hned a mzdu na konci směny
        const shift = await ev(() => window.game.taxi.duty.shift);
        check('2d. dovoz do cíle: jízda ve směně, řidiči zůstane spropitné', shift?.rides === 1 && m1 - m0 === shift.tips, `+${m1 - m0} Kč`);
      }
    }
    await shot('2-taxi');
    await stopAndExit();
    const t3 = await st();
    check('2e. konec směny (F): hráč pěšky mimo budovu', t3.mode === 'foot' && !t3.inside, `${t3.mode}, v budově ${t3.inside}, [${Math.round(t3.x)}, ${Math.round(t3.z)}]`);
  }
}

// ---------- 3. MHD bez jízdenky ----------
{
  await ev(() => { const g = window.game; g.economy.tickets = []; g.player.spawn(-30, 0, 0); });
  await settle();
  const tram = await page.waitForFunction(() => {
    const g = window.game;
    const car = g.transitSys.cars.find(c => c.kind === 'tram' && c.dwell > 3);
    if (!car) return false;
    g.player.spawn(car.mesh.position.x, car.mesh.position.z);
    g.transitSys.board(car);
    return car.line.route.short;
  }, null, { timeout: 30000 }).catch(error => {
    if (error.name !== 'TimeoutError') throw error;
    return null;
  });
  const boarded = await tram?.jsonValue();
  await tram?.dispose();
  check('3a. nástup do tramvaje bez jízdenky', !!boarded, `linka ${boarded}`);
  if (boarded) {
    const m0 = (await st()).money, n0 = await noteCount();
    // revizor přichází náhodně (≈ 1,2 % za sekundu jízdy): po dobu testu jistě
    await ev(() => { window.__rnd = Math.random; Math.random = () => 0; });
    for (let i = 0; i < 40 && !(await ev(() => window.game.transitSys.inspected)); i++) await waitSim(1);
    await ev(() => { Math.random = window.__rnd; });
    const m1 = (await st()).money, notes = await notesSince(n0);
    check('3b. revizor bez jízdenky: pokuta 1 200 Kč', m0 - m1 === 1200 && notes.some((n) => n.toLowerCase().includes('pokut')), `${m0} → ${m1} Kč, ${JSON.stringify(notes.filter((n) => /pokut|kontrol/i.test(n)))}`);
    const savedOnFoot = await ev(() => {
      const g = window.game, ok = g.save();
      const saved = JSON.parse(localStorage.getItem('prague-life-save'));
      const { x, y, z } = g.safeSpot;
      return ok && g.player.mode === 'transit' && saved.pos[0] === x && saved.pos[1] === z && saved.height === y;
    });
    check('3c. uložení cestujícího MHD používá poslední venkovní pěší polohu', savedOnFoot);
    await shot('3-fine');
    await ev(() => { const g = window.game, c = g.transitSys.riding; if (c) g.transitSys.exit(c); });
    const s3 = await st();
    check('3d. výstup z tramvaje mimo budovu', s3.mode === 'foot' && !s3.inside, `[${Math.round(s3.x)}, ${Math.round(s3.z)}]`);
  }
}

// ---------- 4. zaparkované auto ----------
{
  const car = await goTo('car', -200, 300);
  check('4. zaparkované auto k dispozici', !!car);
  if (car) {
    await settle();
    await key('KeyF');
    const c1 = await st();
    check('4a. nástup do auta (F)', c1.mode === 'vehicle' && c1.veh?.kind === 'car');
    await hold('KeyW', 2.5);
    let c2 = await st(), how = 'W';
    // zaparkované auto může stát čelem k překážce (jiné auto, zeď): pak z místa vycouvat (S), jak by to udělal hráč
    if (Math.hypot(c2.veh.x - car.x, c2.veh.z - car.z) <= 4) { await hold('KeyS', 3); c2 = await st(); how = 'W, pak couvání S'; }
    check('4b. auto jede (W)', Math.hypot(c2.veh.x - car.x, c2.veh.z - car.z) > 4, `${r1(Math.hypot(c2.veh.x - car.x, c2.veh.z - car.z))} m (${how})`);
    await shot('4-car');
    const ex = await stopAndExit();
    const c3 = await st();
    const w = await walks();
    check('4c. výstup z auta (F): pěšky mimo budovu a jde', c3.mode === 'foot' && !c3.inside && w > 0.5, `posun ${r1(w)} m, ${ex}, v budově ${c3.inside}`);
  }
}

check('5. bez chyb a varování v konzoli', errs.length === 0, errs.join(' | '));
await b.close();
if (fails.length) { console.log('SELHALO:', fails.join(', ')); process.exit(1); }
