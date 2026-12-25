// Test úseků hladiny Vltavy mezi jezy (#31): hladina vs. terén v Troji, Holešovicích, u Štvanice, Karlova mostu
// a Vyšehradu (voda není nad okolím, nábřeží neční nad terén), jezy (rozdíl hladin, přepad v meshi vody),
// loď se u jezu zastaví, plavání a přívozy na hladině úseku, trasa závodu člunů v jednom úseku, snímky.
// Bez chyb v konzoli.
// Použití: GAME_URL=http://localhost:5185/ node tests/dev/river.mjs [adresář pro snímky]
//          SHOTS_ONLY=1 … jen snímky (např. proti main pro porovnání před/po), VIEWS=troja,helmovsky … jen vybrané
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results';
mkdirSync(out, { recursive: true });
const shotsOnly = !!process.env.SHOTS_ONLY;
const b = await launchBrowser();
const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message + '\n' + e.stack));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(process.env.GAME_URL ?? 'http://localhost:5185/');
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
await startGame(page);
await page.evaluate(() => {
  const g = window.game;
  localStorage.clear();
  g.economy.money = 100000;
  g.time.seconds = 12.5 * 3600;
  g.city.weather.force('clear', 24, true); // stejné světlo pro snímky před/po
  const n = g.hud.notify.bind(g.hud);
  window.__notes = [];
  g.hud.notify = (t, k, ms) => { window.__notes.push(t); n(t, k, ms); };
});
const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);
const log = (...a) => console.log(...a);
const fails = [];
const check = (name, ok, info = '') => { log(`${ok ? '✔' : '✘'} ${name}${info ? ': ' + info : ''}`); if (!ok) fails.push(name); };
const loaded = (x, z) => page.waitForFunction(([x, z]) => window.game.world.missingAround(x, z).missing === 0, [x, z], { timeout: 120000 });
/** pohled kamery: cíl (lat, lon), yaw (0 = jih, π = sever, π/2 = východ), sklon, vzdálenost */
const view = async (name, lat, lon, yaw, pitch, dist) => {
  const [x, z] = toLocal(lat, lon);
  await ev(([x, z, yaw, pitch, dist]) => {
    const g = window.game; g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = pitch;
    g.rig.targetDistance = dist; g.rig.distance = dist; g.rig.target.copy(g.player.pos); g.rig.snap();
  }, [x, z, yaw, pitch, dist]);
  await loaded(x, z);
  await wait(2500);
  await ev(() => { const n = document.getElementById('hud-notify'); if (n) n.innerHTML = ''; });
  await page.screenshot({ path: `${out}/river-${name}.jpg`, type: 'jpeg', quality: 82 });
};

const VIEWS = [
  ['troja', 50.11465, 14.41800, -Math.PI / 2 + 0.45, 0.28, 50],
  ['troja-high', 50.1150, 14.4080, -Math.PI / 2 - 0.5, 0.45, 140],
  ['podbaba', 50.1180, 14.3960, Math.PI / 2 + 0.3, 0.4, 110],
  ['troja-weir', 50.11195, 14.42549, Math.PI / 2, 0.3, 60],
  ['holesovice', 50.11244, 14.44368, -Math.PI / 2 - 0.45, 0.28, 50],
  ['helmovsky', 50.0951, 14.4332, -Math.PI / 2, 0.3, 60],
  ['staromestsky', 50.0857, 14.41123, 0, 0.3, 50],
  ['sitkovsky', 50.07716, 14.41123, 0, 0.3, 50],
  ['vysehrad', 50.0650, 14.4160, Math.PI, 0.35, 120],
];

if (!shotsOnly) {
  // ---------- úseky a hladiny ----------
  const info = await ev(() => {
    const w = window.game.terrain.water;
    return { pools: w.pools.map((p) => ({ id: p.id, level: p.level })), cuts: w.cuts.length };
  });
  log('úseky:', info.pools.map((p) => `${p.id} ${p.level >= 0 ? '+' : ''}${p.level}`).join(', '), `(${info.cuts} řezů)`);
  check('river.json načten: 5 úseků od Modřan po Troju, y = 0 pod Staroměstským jezem', info.pools.length === 5 && info.pools.find((p) => p.id === 'staromestsky')?.level === 0, JSON.stringify(info.pools));
  const lv = Object.fromEntries(info.pools.map((p) => [p.id, p.level]));
  check('hladiny klesají po proudu (Troja nejníž)', info.pools.every((p, i, a) => i === 0 || p.level < a[i - 1].level) && lv.troja < -8, JSON.stringify(lv));

  // ---------- hladina vs. terén: voda není nad okolím, nábřeží neční ----------
  const SITES = [
    ['Troja (zámek)', 50.1150, 14.4080, 'troja'],
    ['Troja (lávka)', 50.1135, 14.4180, 'troja'],
    ['Holešovice (Trojský most)', 50.1095, 14.4300, 'stvanice'],
    ['Holešovice (přístav)', 50.1045, 14.4520, 'stvanice'],
    ['Štvanice', 50.0965, 14.4360, 'stvanice'],
    ['Karlův most', 50.0870, 14.4125, 'staromestsky'],
    ['Vyšehrad', 50.0650, 14.4160, 'modrany'],
  ];
  for (const [name, lat, lon, pool] of SITES) {
    const [x, z] = toLocal(lat, lon);
    await ev(([x, z]) => { const g = window.game; g.player.spawn(x, z); g.rig.target.copy(g.player.pos); g.rig.snap(); }, [x, z]);
    await loaded(x, z);
    const r = await ev(([x0, z0]) => {
      const g = window.game, w = g.terrain.water, t = g.terrain;
      // nejbližší buňka řeky
      let px = NaN, pz = NaN;
      for (let rr = 0; rr <= 400 && Number.isNaN(px); rr += 4)
        for (let a = 0; a < 64; a++) { const x = x0 + Math.cos(a / 64 * 2 * Math.PI) * rr, z = z0 + Math.sin(a / 64 * 2 * Math.PI) * rr; if (w.isWater(x, z)) { px = x; pz = z; break; } }
      if (Number.isNaN(px)) return null;
      const pool = w.pools[w.pool(px, pz) - 1]?.id, L = w.levelAt(px, pz);
      // paprsky k břehům: břeh 12 m za okrajem vody (za pásem interpolace 10m mřížky), okolí o 46 m dál
      const rays = [];
      for (let k = 0; k < 24; k++) {
        const dx = Math.cos(k / 24 * 2 * Math.PI), dz = Math.sin(k / 24 * 2 * Math.PI);
        let d = 0;
        while (d < 500 && w.isWater(px + dx * d, pz + dz * d)) d += 2;
        if (d >= 500) continue;
        const bx = px + dx * (d + 12), bz = pz + dz * (d + 12), ix = px + dx * (d + 46), iz = pz + dz * (d + 46);
        if (g.collision.bridges.deckAt(bx, bz) !== null || w.isWater(bx, bz) || w.isWater(ix, iz)) continue;
        const hb = t.heightAt(bx, bz), hi = t.heightAt(ix, iz);
        rays.push([hb - L, hb - hi, hi - L]);
      }
      return { pool, L, rays };
    }, [x, z]);
    if (!r) { check(`${name}: řeka v okolí`, false); continue; }
    // podíl paprsků s břehem nad hladinou, bez hráze nad okolím; medián výšky okolí nad hladinou
    const n = r.rays.length || 1;
    const above = r.rays.filter((q) => q[0] >= 0.3).length / n;
    const noRidge = r.rays.filter((q) => q[1] <= 1.5).length / n;
    const med = r.rays.map((q) => q[2]).sort((a, c) => a - c)[r.rays.length >> 1] ?? NaN;
    check(`${name}: úsek ${pool}, hladina ${r.L.toFixed(2)} m; břeh nad vodou ${(above * 100).toFixed(0)} %, bez hráze ${(noRidge * 100).toFixed(0)} %, okolí ${med.toFixed(1)} m nad hladinou`,
      r.pool === pool && r.rays.length >= 6 && above >= 0.8 && noRidge >= 0.8 && med >= 0.5, `${r.rays.length} paprsků`);
  }

  // ---------- jezy: rozdíl hladin a přepad v meshi vody ----------
  const weirs = await ev(() => {
    const g = window.game, w = g.terrain.water;
    const geo = g.scene.getObjectByName('water').geometry;
    const pos = geo.attributes.position.array, foam = geo.attributes.aFoam.array;
    const res = [];
    const seen = new Set();
    for (const c of w.cuts) {
      if (seen.has(c.name)) continue;
      seen.add(c.name);
      // nejdelší úsečka řezu, střed a normála
      let best = null;
      for (let i = 0; i + 3 < c.p.length; i += 2) { const l = Math.hypot(c.p[i + 2] - c.p[i], c.p[i + 3] - c.p[i + 1]); if (!best || l > best.l) best = { i, l }; }
      const [ax, az, bx, bz] = c.p.slice(best.i, best.i + 4);
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, nx = -(bz - az) / best.l, nz = (bx - ax) / best.l;
      const la = w.levels[w.poolNear(mx + nx * 12, mz + nz * 12, 2)], lb = w.levels[w.poolNear(mx - nx * 12, mz - nz * 12, 2)];
      let foamNear = 0;
      for (let k = 0; k < foam.length; k++) if (foam[k] !== 0 && Math.hypot(pos[3 * k] - mx, pos[3 * k + 2] - mz) < 60) foamNear++;
      res.push({ name: c.name, kind: c.kind, drop: Math.abs(la - lb), foamNear });
    }
    return { res, tris: geo.index.count / 3 };
  });
  for (const wr of weirs.res.filter((x) => ['Šítkovský jez', 'Staroměstský jez', 'Helmovský jez', 'jez Troja'].includes(x.name)))
    check(`${wr.name}: rozdíl hladin ${wr.drop.toFixed(2)} m, přepad v meshi (${wr.foamNear} vrcholů)`, wr.drop > 0.5 && wr.foamNear > 0);
  log(`mesh vody: ${weirs.tris} trojúhelníků, 1 draw call`);

  // ---------- loď u Šítkovského jezu: zastaví se a zůstane na horní hladině ----------
  const boat = await ev(async () => {
    const g = window.game, w = g.terrain.water;
    const v = g.vehicles.vehicles.find((q) => q.kind === 'boat' && w.pools[w.pool(q.pos.x, q.pos.z) - 1]?.id === 'modrany');
    if (!v) return null;
    // 30 m nad jezem (jih), příď k severu (k jezu)
    const cut = w.cuts.find((c) => c.name === 'Šítkovský jez');
    const mx = (cut.p[0] + cut.p[cut.p.length - 2]) / 2, mz = Math.max(...cut.p.filter((_, i) => i % 2)) + 30;
    v.pos.set(mx, w.levelAt(mx, mz), mz);
    v.heading = Math.PI;
    v.speed = 0;
    g.player.spawn(mx + 2, mz);
    g.vehicles.enter(v);
    window.__notes.length = 0;
    g.input.setVirtual('KeyW', 1);
    await g.waitSim(9);
    g.input.setVirtual('KeyW', 0);
    const pool = w.pools[w.pool(v.pos.x, v.pos.z) - 1]?.id;
    const res = { pool, y: v.pos.y, level: w.levelAt(v.pos.x, v.pos.z), z: v.pos.z, startZ: mz, notes: [...window.__notes] };
    v.speed = 0;
    g.vehicles.tryExit();
    return res;
  });
  check('loď dojede k jezu a zastaví se nad ním (zůstává v horním úseku, na jeho hladině)',
    !!boat && boat.pool === 'modrany' && Math.abs(boat.y - boat.level) < 0.15 && boat.startZ - boat.z > 15, JSON.stringify(boat));
  check('hláška o jezu', !!boat && boat.notes.some((n) => n.includes('nepropluje')), JSON.stringify(boat?.notes));

  // ---------- plavání v Troji na hladině úseku ----------
  {
    // semínko úseku pod jezem Troja (river.json)
    const [x, z] = await ev(() => window.game.terrain.water.pools.find((p) => p.id === 'troja').seeds[0]);
    await ev(([px, pz]) => { const g = window.game; g.player.spawn(px, pz); g.rig.target.copy(g.player.pos); g.rig.snap(); }, [x, z]);
    await loaded(x, z);
    const sw = await ev(async ([px, pz]) => {
      const g = window.game, w = g.terrain.water;
      g.player.spawn(px, pz);
      await new Promise((r) => setTimeout(r, 2500));
      return { swimming: g.player.swimming, y: g.player.pos.y, level: w.levelAt(g.player.pos.x, g.player.pos.z) };
    }, [x, z]);
    check('plavání v Troji na hladině úseku (pod jezem)', sw.swimming && Math.abs(sw.y - (sw.level - 1.15)) < 0.2, JSON.stringify(sw));
  }

  // ---------- přívozy a závod člunů ----------
  const p5 = await ev(() => { const f = window.game.transitSys.ferryStops.find((q) => q.route.short === 'P5'); return f ? [f.x, f.z] : null; });
  if (p5) {
    await ev(([x, z]) => { const g = window.game; g.time.setDate(g.time.today.y, 7, 15); g.time.day = 0; g.time.seconds = 11 * 3600; g.player.spawn(x + 3, z + 3); g.rig.target.copy(g.player.pos); g.rig.snap(); }, p5);
    await loaded(p5[0], p5[1]);
    await wait(3000);
  }
  const ferries = await ev(() => {
    const g = window.game;
    return g.transitSys.cars.filter((c) => c.kind === 'ferry' && c.mesh.visible).map((c) => ({ line: c.line.route.short, y: c.mesh.position.y, level: g.terrain.waterLevelNear(c.mesh.position.x, c.mesh.position.z) }));
  });
  check('přívozy plují na hladině svého úseku (P5 Výtoň nad Šítkovským jezem)', ferries.length > 0 && ferries.every((f) => Math.abs(f.y - f.level) < 0.15), JSON.stringify(ferries));
  await ev(() => { const g = window.game; g.time.setDate(g.time.today.y, 12, 1); g.time.seconds = 12.5 * 3600; });
  const race = await ev(() => {
    const g = window.game, r = g.attractions.race, w = g.terrain.water;
    if (!r.buildCourse()) return null;
    const pools = new Set(r.course.map((p) => w.pool(p.x, p.z)));
    return { n: r.course.length, pools: [...pools].map((k) => w.pools[k - 1]?.id ?? k), level: r.level };
  });
  check('trasa závodu člunů v jednom úseku (nad Šítkovským jezem)', !!race && race.n > 8 && race.pools.length === 1 && race.pools[0] === 'modrany', JSON.stringify(race));
}

// ---------- snímky ----------
const only = process.env.VIEWS?.split(',');
for (const v of VIEWS) if (!only || only.includes(v[0])) await view(...v);
log(`snímky: ${out}/river-*.jpg`);

if (errs.length) log('chyby v konzoli:\n' + errs.join('\n'));
check('bez chyb v konzoli', errs.length === 0);
await b.close();
if (fails.length) { console.log(`\n${fails.length} selhání: ${fails.join('; ')}`); process.exit(1); }
console.log('\nvše v pořádku');
