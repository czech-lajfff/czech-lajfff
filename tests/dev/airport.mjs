// Letiště a let nad okolím: líné načtení okolí, vzlet z Letné, přiblížení podle ILS a přistání na dráze 24,
// navigace k terminálu, zaparkování na stání, chůze po odbavovací ploše do haly terminálu, přepážka, východ
// k zastávce a trolejbusem do města (bez telefonu), hlídání drah, pronájem letadla a vzlet z letiště,
// zástavba okolí a průlet nad okolím (rozpočet trojúhelníků a draw callů), noční osvětlení. Letadlo řídí
// autopilot a chodce „chodec“ přes virtuální vstupy (tests/dev/autopilot.mjs), takže se ověřuje skutečný
// letový model, kolize a výška terénu.
// Použití: GAME_URL=http://localhost:5177/ node tests/dev/airport.mjs [--shots=test-results]
import { startGame } from '../lib/start-game.mjs';
import { installAutopilot } from './autopilot.mjs';
import { launchBrowser } from '../lib/browser.mjs';

/** chodec: drží W (běh) a natáčí kameru k cíli; když se zasekne o stěnu, chvíli obchází; hlídá výšku nad zemí */
function installWalker() {
  const g = window.game, inp = g.input;
  const w = { target: null, r: 1.5, done: false, stats: null };
  w.go = (x, z, r = 1.5) => {
    w.target = { x, z }; w.r = r; w.done = false;
    w.stats = { minDy: Infinity, maxDy: -Infinity, dist: 0, stuck: 0, t0: performance.now() };
    w.last = { x: g.player.pos.x, z: g.player.pos.z, t: performance.now() }; w.dodge = 0;
  };
  const tick = () => {
    requestAnimationFrame(tick);
    if (!w.target) return;
    const p = g.player.pos;
    const dx = w.target.x - p.x, dz = w.target.z - p.z, d = Math.hypot(dx, dz);
    if (d < w.r) { inp.setVirtual('KeyW', 0); inp.setVirtual('ShiftLeft', 0); w.target = null; w.done = true; return; }
    const now = performance.now();
    if (now - w.last.t > 1500) {
      const moved = Math.hypot(p.x - w.last.x, p.z - w.last.z);
      if (moved < 1) { w.dodge = now + 1500; w.stats.stuck++; }
      w.stats.dist += moved;
      w.last = { x: p.x, z: p.z, t: now };
    }
    g.rig.yaw = Math.atan2(dx, dz) + (now < w.dodge ? 1.1 : 0);
    g.player.stamina = 1;
    inp.setVirtual('KeyW', 1); inp.setVirtual('ShiftLeft', 1);
    if (!g.interiors.scene && g.player.onGround) {
      const gy = g.collision.groundAt(p.x, p.z, p.y).y;
      w.stats.minDy = Math.min(w.stats.minDy, p.y - gy);
      w.stats.maxDy = Math.max(w.stats.maxDy, p.y - gy);
    }
  };
  tick();
  window.__walk = w;
}
const walkTo = async (page, expr, r, timeout) => {
  await page.evaluate(([e, rr]) => { const q = new Function('g', `return ${e}`)(window.game); window.__walk.go(q.x, q.z, rr); }, [expr, r]);
  await page.waitForFunction(() => window.__walk.done, null, { timeout }).catch(() => {});
  return page.evaluate(() => { const w = window.__walk; return { done: w.done, secs: +((performance.now() - w.stats.t0) / 1000).toFixed(1), dist: Math.round(w.stats.dist), stuck: w.stats.stuck, minDy: +w.stats.minDy.toFixed(2), maxDy: +w.stats.maxDy.toFixed(2) }; });
};

const shots = (process.argv.find((a) => a.startsWith('--shots=')) ?? '').slice(8) || 'test-results';
const b = await launchBrowser();
const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
const regionReq = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('request', (r) => { if (/\/region\//.test(r.url())) regionReq.push(r.url().split('/').pop()); });
const fail = [];
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) fail.push(msg); };
const t0 = Date.now();
// rozpočty platí pro střední kvalitu (referenční iGPU)
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
if (!url.searchParams.has('quality')) url.searchParams.set('quality', 'medium');
await page.goto(url.href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
const boot = await page.evaluate(() => window.game.loadStats);
console.log(`načtení ${((Date.now() - t0) / 1000).toFixed(1)} s (boot ${Math.round(boot.bootMs)} ms)`);
await startGame(page);
// silný vítr: přiblížení se snosem a kýváním v poryvech
await page.evaluate(() => { const g = window.game; g.time.seconds = 13 * 3600; g.city.weather.force('wind', 48, true); g.economy.money = 100000; window.__n = []; const n = g.hud.notify.bind(g.hud); g.hud.notify = (t, k, ms) => { window.__n.push(t); n(t, k, ms); }; });
await page.evaluate(installAutopilot);
await page.evaluate(installWalker);
await page.waitForTimeout(2000);
check(regionReq.length === 0 && await page.evaluate(() => window.game.airport.region.state === 'idle'), 'pěší režim: okolí se nenačítá');

// 1) vzlet z Letné
await page.evaluate(() => {
  const g = window.game;
  const v = g.vehicles.vehicles.find((q) => q.kind === 'plane' && Math.abs(q.home.x) < 5000);
  g.player.spawn(v.pos.x + 3, v.pos.z);
  g.vehicles.enter(v);
  const ap = window.__ap; ap.mode = 'takeoff'; ap.targetY = v.pos.y + 150; ap.hold = v.heading;
});
await page.waitForFunction(() => { const v = window.game.vehicles.current; return v && v.pos.y > window.__ap.targetY - 60; }, null, { timeout: 90000 }).catch(() => {});
const to = await page.evaluate(() => { const v = window.game.vehicles.current; return { air: v?.airborne, y: Math.round(v?.pos.y ?? 0), region: window.game.airport.region.state }; });
check(to.air && to.region === 'ready', `vzlet z Letné (výška ${to.y} m, okolí ${to.region})`);
await page.screenshot({ path: `${shots}/airport-letna-climb.png` });

// 2) přelet na přiblížení dráhy 24: letadlo (stav zachován) přesunuto 2,5 km před práh na sestupovou rovinu
await page.evaluate(() => {
  const g = window.game, v = g.vehicles.current, a = g.airport.airport;
  const rw = a.data.runways.find((r) => r.ref === '06/24'), end = rw.ends[1];
  const ux = Math.sin(end.course), uz = -Math.cos(end.course);
  const d = 2500, thrY = a.height(end.x, end.z);
  v.pos.set(end.x - ux * d, thrY + Math.tan(3 * Math.PI / 180) * (d + 300), end.z - uz * d);
  const h = Math.atan2(ux, uz);
  const E = v.model.root.rotation.constructor;
  v.quat.setFromEuler(new E(0.03, h, 0, 'YXZ'));
  v.vel.set(ux * 25, -1.3, uz * 25);
  v.flaps = 2; v.gearDown = true; v.throttle = 0.5; v.airborne = true;
  window.__ap.mode = 'approach';
});
await page.waitForTimeout(2500);
await page.screenshot({ path: `${shots}/airport-approach.png` });
await page.waitForFunction(() => { const v = window.game.vehicles.current; return !v || (!v.airborne && v.vel.length() < 1); }, null, { timeout: process.env.PW_GL === 'mesa' ? 600000 : 200000 }).catch(() => console.log('  (čas vypršel)'));
const land = await page.evaluate(() => {
  const g = window.game, v = g.vehicles.current, ap = window.__ap;
  return { inPlane: !!v, speed: v ? +v.vel.length().toFixed(1) : null, paved: v ? g.airport.airport.paved(v.pos.x, v.pos.z) : null, maxVy: +ap.maxVy.toFixed(1), log: ap.log.slice(-6), crash: window.__n.filter((t) => /Havárie|Tvrdé|zničené|Náraz|zavadilo|bez vysunutého|příď|sjelo z dráhy/.test(t)) };
});
console.log(JSON.stringify({ ...land, log: undefined }), JSON.stringify(land.log.slice(-3)));
check(land.inPlane && land.paved && land.speed < 1.5 && !land.crash.length, `přistání na dráze 24 (max. klesání ${land.maxVy} m/s, havárie: ${land.crash.join('; ') || 'žádná'})`);
await page.screenshot({ path: `${shots}/airport-landed.png` });

// 3) po přistání navigace k terminálu; pojíždění zkrácené přesunem 40 m před volné stání u dveří terminálu,
//    výstup (F) letadlo zaparkuje
const nav = await page.evaluate(() => ({ wp: window.game.maps.waypoint?.label ?? null, hint: window.__n.some((t) => /Vítej na Letišti|Welcome to/.test(t)) }));
check(!!nav.wp && nav.hint, `po přistání navigace k terminálu (${nav.wp})`);
const park = await page.evaluate(() => {
  const g = window.game, a = g.airport.airport, v = g.vehicles.current, d = a.doors.apron;
  window.__ap.mode = 'off';
  const free = (s) => !a.parked.some((q) => Math.hypot(q.x - s.x, q.z - s.z) < 30);
  // stání 120–500 m od dveří s volnou přímou cestou (bez budov), ať chůze vede přes odbavovací plochu
  const dd = (p) => Math.hypot(p.x - d.x, p.z - d.z);
  const cross = (ax, az, bx, bz, cx, cz, ex, ez) => {
    const den = (bx - ax) * (ez - cz) - (bz - az) * (ex - cx);
    if (Math.abs(den) < 1e-9) return false;
    const u = ((cx - ax) * (ez - cz) - (cz - az) * (ex - cx)) / den, v = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / den;
    return u > 0 && u < 1 && v > 0 && v < 1;
  };
  const clear = (ax, az, bx, bz) => a.data.buildings.every((b) => {
    const p = b.p, n = p.length / 2;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; if (cross(ax, az, bx, bz, p[i * 2], p[i * 2 + 1], p[j * 2], p[j * 2 + 1])) return false; }
    return true;
  });
  const exitAt = (s) => ({ x: s.x + Math.cos(s.h) * 4, z: s.z - Math.sin(s.h) * 4 });
  const st = [...a.data.stands].filter(free).filter((p) => dd(p) > 120 && dd(p) < 500)
    .filter((p) => { const e = exitAt(p); return clear(e.x, e.z, d.sx, d.sz); }).sort((p, q) => dd(p) - dd(q))[0];
  const px = st.x + Math.sin(st.h) * 45, pz = st.z + Math.cos(st.h) * 45;
  v.pos.set(px, a.height(px, pz), pz); v.vel.set(0, 0, 0);
  g.vehicles.tryExit();
  const p = g.player.pos, cx = st.x + Math.sin(st.h) * 19, cz = st.z + Math.cos(st.h) * 19;
  return { onStand: Math.hypot(v.pos.x - cx, v.pos.z - cz) < 1, foot: g.player.mode, toDoor: Math.round(Math.hypot(p.x - d.sx, p.z - d.sz)), wp: g.maps.waypoint?.label ?? null };
});
check(park.onStand && park.foot === 'foot' && !!park.wp, `zaparkováno na stání, hráč pěšky ${park.toDoor} m od dveří terminálu (${park.wp})`);
await page.waitForTimeout(800);
await page.screenshot({ path: `${shots}/airport-parked.png` });

// 4) chůze po odbavovací ploše ke dveřím terminálu (kolize, výška nad zemí), vstup do haly
const walk1 = await walkTo(page, '({ x: g.airport.airport.doors.apron.sx, z: g.airport.airport.doors.apron.sz })', 1.2, 150000);
console.log('  chůze:', JSON.stringify(walk1));
check(walk1.done && walk1.minDy > -0.3 && walk1.maxDy < 0.3, `pěšky k terminálu ${walk1.dist} m za ${walk1.secs} s (výška nad zemí ${walk1.minDy}…${walk1.maxDy} m)`);
check(await page.evaluate(() => !window.game.maps.waypoint), 'navigace u dveří terminálu skončila');
await page.screenshot({ path: `${shots}/airport-door.png` });
await page.evaluate(() => window.game.input.press('KeyE'));
await page.waitForTimeout(1200);
check(await page.evaluate(() => window.game.interiors.current?.type === 'airport-terminal'), 'vstup do haly terminálu (E)');
// přepážka v hale
const walk2 = await walkTo(page, '({ x: 0, z: 4.6 })', 1.0, 20000);
await page.evaluate(() => window.game.input.press('KeyE'));
await page.waitForTimeout(400);
const desk = await page.evaluate(() => ({ open: window.game.hud.dialogOpen, n: document.querySelectorAll('#dialog .opts button, .dialog .opts button').length }));
check(walk2.done && desk.open, `informační přepážka v hale (${desk.n} voleb)`);
await page.screenshot({ path: `${shots}/airport-hall.png` });
await page.evaluate(() => window.game.hud.dialogKey('Escape'));
// východ k MHD a pěšky na zastávku před terminálem
await walkTo(page, '({ x: 0, z: 11.6 })', 1.0, 20000);
await page.evaluate(() => window.game.input.press('KeyE'));
await page.waitForTimeout(1200);
const out = await page.evaluate(() => { const g = window.game, d = g.airport.airport.doors.city, p = g.player.pos; return { inside: !!g.interiors.scene, d: Math.round(Math.hypot(p.x - d.sx, p.z - d.sz)) }; });
check(!out.inside && out.d < 5, `východ z haly k MHD (${out.d} m od dveří)`);
const walk3 = await walkTo(page, '({ x: g.airport.airport.arrival.x, z: g.airport.airport.arrival.z })', 2, 120000);
check(walk3.done && walk3.minDy > -0.3, `pěšky z haly na zastávku Letiště ${walk3.dist} m za ${walk3.secs} s`);
await page.screenshot({ path: `${shots}/airport-stop.png` });
await page.evaluate(() => window.game.input.press('KeyE'));
await page.waitForTimeout(400);
check(await page.evaluate(() => window.game.hud.dialogOpen), 'zastávka: nabídka spojů (E)');
// 1. volba = trolejbus 59
await page.evaluate(() => window.game.hud.dialogKey('Digit1'));
await page.waitForFunction(() => { const g = window.game; return g.airport.inCity(g.player.pos.x, g.player.pos.z) && g.world.tiles.size > 0; }, null, { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(800);
const city = await page.evaluate(() => { const g = window.game; return { inCity: g.airport.inCity(g.player.pos.x, g.player.pos.z), tiles: g.world.tiles.size }; });
check(city.inCity && city.tiles > 0, `bez telefonu trolejbusem 59 do města (dlaždic ${city.tiles})`);
await page.evaluate(() => window.game.airport.travel('taxi', 'airport'));
check(await page.evaluate(() => window.game.airport.airport.near(window.game.player.pos.x, window.game.player.pos.z, 100)), 'taxíkem na letiště');
await page.waitForTimeout(1500);
await page.screenshot({ path: `${shots}/airport-terminal.png` });

// 5) dráha: pěšky varování, při provozu letadla na dráze nepustí dál
const rwy = await page.evaluate(async () => {
  const g = window.game, a = g.airport.airport, s = a.strips.find((q) => q.ref === '06/24');
  const ex = s.bx - s.ax, ez = s.bz - s.az, len = Math.hypot(ex, ez), ux = ex / len, uz = ez / len;
  const at = (t, side) => ({ x: s.ax + ux * t - uz * side, z: s.az + uz * t + ux * side });
  const inside = () => { const p = g.player.pos, dx = p.x - s.ax, dz = p.z - s.az; return Math.abs(-dx * uz + dz * ux) < s.half && dx * ux + dz * uz > -s.over && dx * ux + dz * uz < len + s.over; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__n.length = 0;
  let q = at(len * 0.6, 0);
  g.player.spawn(q.x, q.z, 0);
  await sleep(500);
  const warned = window.__n.some((t) => /jsi na dráze|on runway/.test(t));
  // provoz: letadlo na vzletu, hráč stojí u okraje a jde kolmo do pásu
  const tr = a.traffic;
  tr.phase = 'takeoff'; tr.s = 200; tr.speed = 20;
  q = at(len * 0.3, -(s.half + 3));
  g.player.spawn(q.x, q.z, 0);
  window.__n.length = 0;
  // chodec jde kolmo k ose na střed dráhy (autopilot ve stavu 'off' virtuální klávesy v každém snímku pouští)
  const c = at(len * 0.3, 0);
  window.__walk.go(c.x, c.z, 1);
  let entered = false;
  for (let i = 0; i < 60; i++) { await sleep(50); if (inside()) entered = true; }
  window.__walk.target = null;
  g.input.setVirtual('KeyW', 0); g.input.setVirtual('ShiftLeft', 0);
  const blocked = window.__n.some((t) => /v provozu|in use/.test(t));
  const active = tr.active;
  tr.phase = 'wait'; tr.timer = 999;
  return { warned, entered, blocked, active };
});
check(rwy.warned, 'pěšky na dráze: varování');
console.log('  dráha:', JSON.stringify(rwy));
check(rwy.active && !rwy.entered && rwy.blocked, 'dráha v provozu: hráče nepustí do pásu dráhy');

// 6) pronájem letadla a vzlet z dráhy 24
await page.evaluate(() => { const g = window.game; g.airport.airport.rentPlane(); });
await page.waitForTimeout(800);
await page.evaluate(() => { const ap = window.__ap, v = window.game.vehicles.current; ap.mode = 'takeoff'; ap.targetY = v.pos.y + 120; ap.hold = v.heading; });
await page.waitForFunction(() => { const v = window.game.vehicles.current; return v && v.airborne && v.pos.y > window.__ap.targetY - 70; }, null, { timeout: 90000 }).catch(() => {});
const to2 = await page.evaluate(() => { const v = window.game.vehicles.current; return { air: v?.airborne, agl: v ? Math.round(v.pos.y - window.game.collision.groundAt(v.pos.x, v.pos.z, v.pos.y).y) : 0 }; });
check(to2.air && to2.agl > 40, `vzlet z letiště (${to2.agl} m nad zemí)`);
// výkon letu nad okolím
await page.evaluate(() => window.game.telemetry.reset());
await page.waitForTimeout(5000);
const perf = await page.evaluate(() => window.game.telemetry.snapshot());
console.log(`let nad okolím: ${perf.fps.toFixed(0)} FPS, p95 ${perf.p95Ms.toFixed(1)} ms, CPU p95 ${perf.cpuP95Ms.toFixed(1)} ms, ${perf.calls} draw callů, ${Math.round(perf.triangles / 1000)}k trojúhelníků`);
await page.screenshot({ path: `${shots}/airport-takeoff.png` });
// 7) průlet nad okolím (zástavba okolí, #32): dvě trasy ~500 m nad zemí, rozpočet ≤ 400k trojúhelníků a ≤ 150 draw callů
const rb = await page.evaluate(() => ({ ...window.game.airport.buildings.stats, state: window.game.airport.buildings.state }));
check(rb.state === 'ready' && rb.buildings > 1000, `zástavba okolí načtená (${rb.buildings} budov, ${rb.tiles} dlaždic, ${Math.round(rb.ms)} ms)`);
const flights = [
  { name: 'sever', dx: -1500, dz: -7500, h: Math.PI / 2 }, // nad Horoměřicemi k východu (Suchdol, Roztoky, okraj města)
  { name: 'jihozápad', dx: 2000, dz: 5500, h: Math.PI * 0.75 }, // nad Hostivicí a Řepy k jihovýchodu
];
let worst = { calls: 0, tris: 0, region: 0, cityLod: 0 };
for (const f of flights) {
  await page.evaluate((f) => {
    const g = window.game, v = g.vehicles.current, a = g.airport.airport;
    const x = a.arrival.x + f.dx, z = a.arrival.z + f.dz;
    const y = g.collision.groundAt(x, z, 1e4).y + 500;
    v.pos.set(x, y, z);
    const E = v.model.root.rotation.constructor;
    v.quat.setFromEuler(new E(0, f.h, 0, 'YXZ'));
    v.heading = f.h;
    v.vel.set(Math.sin(f.h) * 45, 0, Math.cos(f.h) * 45);
    v.airborne = true; v.gearDown = false; v.flaps = 0; v.throttle = 0.6;
    const ap = window.__ap; ap.mode = 'takeoff'; ap.targetY = y; ap.hold = f.h;
  }, f);
  await page.waitForTimeout(3500);
  await page.evaluate(() => window.game.telemetry.reset());
  await page.waitForTimeout(5000);
  const pf = await page.evaluate(() => {
    const g = window.game, r = g.renderer, rb = g.airport.buildings.group;
    // podíl zástavby okolí a bloků města: snímek s vrstvou a bez ní
    // bez stínové mapy a s vynulovaným počítadlem (hra počítadlo nuluje sama, autoReset je vypnutý)
    const tris = () => { const au = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = false; r.info.reset(); r.render(g.scene, g.camera); r.shadowMap.autoUpdate = au; return r.info.render.triangles; };
    const all = tris();
    rb.visible = false; const noRegion = tris(); rb.visible = true;
    const lod = g.buildings.lodGroup, lv = lod.visible; lod.visible = false; const noCityLod = tris(); lod.visible = lv;
    return { ...g.telemetry.snapshot(), lod0: g.airport.buildings.stats.lod0Tiles, region: all - noRegion, cityLod: all - noCityLod, frame: all };
  });
  console.log(`  průlet ${f.name}: ${pf.fps.toFixed(0)} FPS, p95 ${pf.p95Ms.toFixed(1)} ms, CPU p95 ${pf.cpuP95Ms.toFixed(1)} ms, ${pf.calls} draw callů, ${Math.round(pf.triangles / 1000)}k trojúhelníků (snímek bez stínů ${Math.round(pf.frame / 1000)}k, z toho zástavba okolí ${Math.round(pf.region / 1000)}k, bloky LOD1 města ${Math.round(pf.cityLod / 1000)}k), LOD0 dlaždic ${pf.lod0}`);
  worst = { calls: Math.max(worst.calls, pf.calls), tris: Math.max(worst.tris, pf.triangles, pf.frame), region: Math.max(worst.region ?? 0, pf.region), cityLod: Math.max(worst.cityLod ?? 0, pf.cityLod) };
  // před (bez zástavby okolí, jako main) a po
  await page.evaluate(() => { window.game.airport.buildings.group.visible = false; });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${shots}/region-${f.name}-pred.png` });
  await page.evaluate(() => { window.game.airport.buildings.group.visible = true; });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${shots}/region-${f.name}-po.png` });
}
// zástavba okolí má vlastní podíl rozpočtu (≤ 120k); bloky LOD1 města při pohledu z okolí na Prahu řeší #29
check(worst.region <= 120000 && worst.calls <= 150, `průlet nad okolím: zástavba okolí nejvýš ${Math.round(worst.region / 1000)}k trojúhelníků, ${worst.calls} draw callů (rozpočet okolí 120k, celkem 150 draw callů)`);
const totalMsg = `celkem nejvýš ${Math.round(worst.tris / 1000)}k trojúhelníků (snímek i telemetrie, rozpočet 400k), bloky LOD1 města až ${Math.round(worst.cityLod / 1000)}k`;
console.log(worst.tris <= 400000 ? `✓ ${totalMsg}` : `! ${totalMsg} – nad rozpočtem kvůli LOD1 města (#29)`);

// 8) noc nad okolím (okna) a nad letištěm
await page.evaluate(() => { window.game.time.seconds = 21.5 * 3600; });
await page.waitForTimeout(1500);
await page.screenshot({ path: `${shots}/region-night.png` });
await page.evaluate(() => {
  const g = window.game, v = g.vehicles.current, a = g.airport.airport, h = -Math.PI / 2;
  const x = a.arrival.x + 3000, z = a.arrival.z - 800, y = a.height(x, z) + 350;
  v.pos.set(x, y, z);
  v.quat.setFromEuler(new (v.model.root.rotation.constructor)(0, h, 0, 'YXZ'));
  v.vel.set(Math.sin(h) * 45, 0, Math.cos(h) * 45);
  window.__ap.targetY = y; window.__ap.hold = h;
});
await page.waitForTimeout(2500);
await page.screenshot({ path: `${shots}/airport-night.png` });
console.log('okolí:', JSON.stringify(await page.evaluate(() => window.game.airport.region.stats)), 'soubory:', [...new Set(regionReq)].join(', '));
check(errors.length === 0, `konzole bez chyb${errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''}`);
await b.close();
if (fail.length) { console.log(`NEPROŠLO: ${fail.length}`); process.exit(1); }
