// Cihelná brána na Vyšehradě: průjezd autem oběma směry, průchody pro pěší, snížený terén u paty hradby a chůze po koruně.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/cihelna-gate.mjs [adresář pro snímky] [--cast=auto,vozovka,vychod,zapad,pata,koruna]
// Bez GPU trvá celý průchod přes 25 minut, části jde proto spouštět zvlášť.
import { mkdirSync, writeFileSync } from 'node:fs';
import { captureScreenshot } from '../lib/screenshot.mjs';
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { collectDiagnostics } from '../lib/console.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { launchBrowser, soft } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const args = process.argv.slice(2), cast = args.find((a) => a.startsWith('--cast='))?.slice(7).split(','), part = (n) => !cast || cast.includes(n);
const out = args.find((a) => !a.startsWith('--')) ?? 'test-results/cihelna-gate';
mkdirSync(out, { recursive: true });
const T = soft ? 5 : 2;
const browser = await launchBrowser({ longRun: true });
const page = await browser.newPage({ viewport: { width: 960, height: 540 }, locale: 'cs-CZ' });
await fixClock(page);
const errs = [], fails = [], report = {};
collectDiagnostics(page, errs);
const ev = (fn, arg) => page.evaluate(fn, arg);
const r2 = (v) => Math.round(v * 100) / 100;
const check = (name, ok, info = '') => { console.log(`${ok ? '✔' : '✘'} ${name}${info ? ': ' + info : ''}`); if (!ok) fails.push(name); };
const shot = (n) => captureScreenshot(page, { path: `${out}/${n}.jpg`, type: 'jpeg', quality: 88 });
const waitSim = (s) => waitForSim(page, s, Math.max(20000, s * 6000) * T);

const url = new URL(process.env.GAME_URL ?? 'http://localhost:5174/');
for (const [k, v] of [['title', '0'], ['quality', 'medium']]) url.searchParams.set(k, v);
await page.goto(url.href);
await startGame(page, { buttonTimeout: 240000 * T });
await waitGameProgress(page, { timeout: 90000 * T });
await clearWeather(page);

await ev(async () => {
  const g = window.game, m = await import('/src/world/brickGatePlan.ts');
  const { c, a, datum } = m.GATE_AT, C = Math.cos(a), S = Math.sin(a);
  g.time.seconds = 12 * 3600;
  g.city.weather.force('clear', 48, true);
  window.__gate = {
    ...m,
    world: (x, z) => [c[0] + x * C - z * S, c[1] + x * S + z * C],
    local: (X, Z) => [(X - c[0]) * C + (Z - c[1]) * S, (Z - c[1]) * C - (X - c[0]) * S],
    /** směr +x (ven) a −x (dovnitř) jako úhel hry */
    heading: (s) => Math.atan2(s * C, s * S),
    datum,
  };
});
const spawn = async (x, z, hint) => {
  await ev(([x, z, hint]) => {
    const g = window.game, G = window.__gate, [X, Z] = G.world(x, z);
    g.player.spawn(X, Z, 0, hint === null ? Infinity : G.datum + hint);
    g.rig.target.copy(g.player.pos); g.rig.snap();
  }, [x, z, hint ?? null]);
  await page.waitForFunction(() => { const p = window.game.player.pos; return window.game.world.missingAround(p.x, p.z).missing === 0; }, null, { timeout: 120000 * T });
  await waitSim(0.6);
};

// ---------- autem ----------
if (part('auto')) await spawn(-20, 2, 1.5);
for (const [name, s] of part('auto') ? [['ven', 1], ['dovnitř', -1]] : []) {
  await ev(async (s) => {
    const g = window.game, G = window.__gate, V = g.vehicles, [X, Z] = G.world(-18 * s, 0);
    if (!window.__car) {
      // ve městě žádné volné auto nestojí, test si postaví vlastní
      const { Vehicle } = await import('/src/vehicles/Vehicles.ts');
      const own = new Vehicle('car', X, Z, G.heading(s), '#307ba0', true, 'hatchback');
      own.owned = own.paid = true;
      V.addVehicle(own, G.datum + 2);
      window.__car = own;
    }
    const v = window.__car;
    if (!V.current) g.player.spawn(X, Z, G.heading(s), G.datum + 2);
    v.pos.set(X, g.collision.groundAt(X, Z, G.datum + 3).y, Z); v.heading = G.heading(s); v.speed = 0;
    v.damage.depth = 0;
    if (!V.current) V.enter(v);
    window.__track = [];
    clearInterval(window.__timer);
    window.__timer = setInterval(() => {
      const [x, z] = G.local(v.pos.x, v.pos.z);
      window.__track.push([x, z, v.pos.y - G.datum, v.speed]);
    }, 100);
  }, s);
  await waitSim(0.3);
  const mode = await ev(() => window.game.player.mode);
  await page.keyboard.down('KeyW');
  let mid = false, x = -18 * s;
  for (let i = 0; i < 40 && x * s < 15; i++) {
    await waitSim(0.2);
    x = await ev(() => window.__gate.local(window.__car.pos.x, window.__car.pos.z)[0]);
    if (!mid && x * s > -6) { mid = true; await shot(`auto-${s > 0 ? 'ven' : 'dovnitr'}`); }
  }
  await page.keyboard.up('KeyW');
  const t = await ev(() => { clearInterval(window.__timer); return { track: window.__track, damage: window.__car.damage.depth }; });
  const inside = t.track.filter((p) => Math.abs(p[0]) < 9.5);
  const off = Math.max(0, ...inside.map((p) => Math.abs(p[1]))), speed = Math.max(...t.track.map((p) => Math.abs(p[3])));
  const floor = Math.max(0, ...inside.map((p) => Math.abs(p[2] - (2 - 2 * (p[0] + 10.05) / 19.65))));
  report[`auto ${name}`] = t;
  check(`auto ${name}`, mode === 'vehicle' && x * s > 14 && t.damage === 0, `konec x ${r2(x)}, odchylka od osy ${r2(off)} m, od podlahy ${r2(floor)} m, nejvyšší rychlost ${r2(speed * 3.6)} km/h, poškození ${r2(t.damage)}`);
  await shot(`auto-${s > 0 ? 'ven' : 'dovnitr'}-konec`);
  for (let i = 0; i < 12 && Math.abs(await ev(() => window.__car.speed)) > 0.5; i++) { await page.keyboard.down('Space'); await waitSim(0.4); await page.keyboard.up('Space'); }
}
if (part('auto')) {
  await page.keyboard.press('KeyF');
  await waitSim(0.6);
  check('výstup z auta', await ev(() => window.game.player.mode) === 'foot');
}

// ---------- pěšky ----------
/** Chůze po bodech [x, z] v rámci brány, vrací nejvyšší odchylku a místo, kde se hráč zasekl. */
const walk = async (name, pts, hint, expected) => {
  await spawn(...pts[0], hint);
  await page.keyboard.down('KeyW');
  const track = [];
  let stuck = null;
  for (const target of pts.slice(1)) {
    let best = Infinity, still = 0;
    for (;;) {
      const p = await ev(([x, z]) => {
        const g = window.game, G = window.__gate, p = g.player.pos, [X, Z] = G.world(x, z), l = G.local(p.x, p.z);
        g.rig.yaw = Math.atan2(X - p.x, Z - p.z);
        const crest = G.crestAt(l[0], l[1]);
        return { x: l[0], z: l[1], y: p.y - G.datum, crest, terrain: g.terrain.heightAt(p.x, p.z) - G.datum, d: Math.hypot(X - p.x, Z - p.z) };
      }, target);
      track.push(p);
      if (p.d < 1.2) break;
      if (p.d < best - 0.15) { best = p.d; still = 0; } else if (++still > 8) { stuck = p; break; }
      await waitSim(0.3);
    }
    if (stuck) break;
    if (target.shot) await shot(target.shot);
  }
  await page.keyboard.up('KeyW');
  report[name] = track;
  let step = 0;
  for (let i = 1; i < track.length; i++) step = Math.max(step, Math.abs(track[i].y - track[i - 1].y));
  const low = Math.min(...track.map((p) => p.y - (expected === 'crest' ? p.crest ?? p.y : p.terrain)));
  check(name, !stuck && low > -0.3, stuck ? `zaseknutí x ${r2(stuck.x)}, z ${r2(stuck.z)}, y ${r2(stuck.y)}` : `${track.length} bodů, nejnižší poloha proti ${expected === 'crest' ? 'koruně' : 'terénu'} ${r2(low)} m, největší skok výšky ${r2(step)} m za 0,3 s`);
};
const at = (x, z, name) => Object.assign([x, z], name ? { shot: name } : {});
if (part('vozovka')) await walk('pěšky vozovkou tam a zpět', [at(-18, 0), at(0, 0, 'pesky-prujezd'), at(18, 0), at(-18, 0)], 1.5, 'terrain');
for (const z of [3.65, -3.65]) if (part(z > 0 ? 'vychod' : 'zapad')) await walk(`průchod z ${z}`, [at(-15, z), at(0, z, `pruchod-${z > 0 ? 'v' : 'z'}`), at(15, z), at(-15, z)], 1.5, 'terrain');
// od z = 49,8 stojí u paty hradby dům (OSM 51700617), trasa proto končí před ním
const foot = await ev(() => [-50, -40, -30, -20, -10, 0, 10, 20, 30, 40, 47].map((z) => [window.__gate.wallX(z) + 4.5, z]));
if (part('pata')) await walk('snížený terén u paty hradby', foot.map((p, i) => at(p[0], p[1], i === 3 ? 'pata-zapad' : i === 9 ? 'pata-vychod' : '')), 3, 'terrain');
const crest = await ev(() => Array.from({ length: 12 }, (_, i) => -55 + i * 10).map((z) => [window.__gate.crestPath(z), z]));
if (part('koruna')) await walk('koruna', crest.map((p, i) => at(p[0], p[1], i === 5 ? 'koruna' : '')), 12, 'crest');

writeFileSync(`${out}/zprava.json`, JSON.stringify(report));
check('bez chyb v konzoli', errs.length === 0, errs.slice(0, 5).join(' | '));
await browser.close();
if (fails.length) { console.log('selhalo:', fails.join(', ')); process.exit(1); }
