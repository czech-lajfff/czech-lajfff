import { captureScreenshot } from '../lib/screenshot.mjs';
// Karlův most: 30 soch a sousoší na parapetech a Bruncvík podle uzlů OSM (src/data/charlesBridge.ts), plynové lucerny
// na parapetech v noci svítí, pilíře s ledolamy pod sochami a oblouky mezi nimi, kolize podstavců, místo u sv. Jana
// Nepomuckého. Výška desky: plošina nad řekou a Kampou 10,5–12,5 m nad hladinou (oblouky se světlostí 8,5–10,8 m,
// 50 schodů z Kampy), u Staroměstské věže úroveň ulice; chodec vyjde po schodišti z Kampy na most a projde ulicí
// Na Kampě pod mostem, z Mostecké branou mezi Malostranskou mosteckou a Juditinou věží na most a ze Staroměstské
// věže na Křižovnické náměstí (simulace hry po snímcích 1/60 s).
// Snímky ve dne, za soumraku a v noci (v HUD jasná noc s Měsícem), draw cally a trojúhelníky v pohledu po mostě.
// Bez chyb v konzoli.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/charles.mjs [adresář pro snímky]
//          (PW_SWIFTSHADER=1 = softwarový WebGL; PW_BROWSER=firefox|webkit = jiný engine, Firefox pod xvfb-run)
import { startGame, waitGameProgress } from '../lib/start-game.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { firefox, webkit } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { engine, launchBrowser, soft, scenarioUrl } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results/charles';
mkdirSync(out, { recursive: true });
const T = soft ? 5 : 1;
const b = engine === 'firefox' ? await firefox.launch({ firefoxUserPrefs: { 'webgl.force-enabled': true } })
  : engine === 'webkit' ? await webkit.launch()
  : await launchBrowser();
console.log('prohlížeč:', engine, b.version());
const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
await fixClock(page);
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(scenarioUrl(process.env.GAME_URL ?? 'http://localhost:5174/').href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
await startGame(page);
await clearWeather(page);
await waitGameProgress(page, { timeout: 60000 * T });
const ev = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms * T);
const fails = [];
const check = (name, ok, info = '') => { console.log(`${ok ? '✔' : '✘'} ${name}${info ? ': ' + info : ''}`); if (!ok) fails.push(name); };
await ev(() => { const g = window.game; g.hud.notify = () => {}; g.city.weather.force('clear', 48, true); });

/** pohled: hráč v (x, z), kamera k bodu (tx, tz) */
const look = (x, z, tx, tz, pitch, dist) => ev(([x, z, tx, tz, pitch, dist]) => {
  const g = window.game, yaw = Math.atan2(tx - x, tz - z);
  g.player.spawn(x, z, yaw); g.rig.yaw = yaw; g.rig.pitch = pitch;
  g.rig.targetDistance = dist; g.rig.distance = dist; g.rig.target.copy(g.player.pos); g.rig.snap();
}, [x, z, tx, tz, pitch, dist]);
const hour = (h) => ev((h) => { window.game.time.seconds = h * 3600; }, h);
const settle = async () => {
  await page.waitForFunction(() => { const p = window.game.player.pos; return window.game.world.missingAround(p.x, p.z).missing === 0; }, null, { timeout: 60000 * T });
  await wait(2500);
};
const shot = (n) => captureScreenshot(page, { path: `${out}/${n}.jpg`, type: 'jpeg', quality: 85 });

// data a rozmístění
const info = await ev(() => {
  const g = window.game, lines = g.bridges.named.filter((l) => l.name === 'Karlův most');
  const lamps = g.landmarks.charlesLamps;
  return { lines: lines.length, hw: lines.map((l) => l.hw), lamps: lamps.length, nep: g.landmarks.nepomukPos?.toArray() ?? null, first: lamps[0] };
});
check('Karlův most v datech mostů', info.lines > 0, `úseků ${info.lines}, poloviční šířka ${info.hw.map((v) => v.toFixed(1)).join(', ')} m`);
check('plynové lucerny na parapetech (OSM 37)', info.lamps >= 30 && info.lamps <= 38, `${info.lamps}`);
check('místo u sv. Jana Nepomuckého', !!info.nep);
const arches = await ev(() => ({ arches: window.game.bridges.charlesArches, piers: window.game.bridges.charlesPiers }));
// nad Kampou a u Malé Strany leží deska podle DMR nízko nad terénem, oblouky jsou nad vodou a nábřežím
check('oblouky a pilíře (skutečnost 16 oblouků na 15 pilířích)', arches.arches >= 9 && arches.arches <= 17 && arches.piers >= 13 && arches.piers <= 16, `${arches.arches} oblouků, ${arches.piers} pilířů`);

// pohled po mostě od Staroměstské věže k Hradu (poledne)
const A = await ev(() => { const l = window.game.bridges.named.find((l) => l.name === 'Karlův most'); return Array.from(l.pts); });
const n = A.length / 2;
const [sx, sz, ex, ez] = [A[n * 2 - 2], A[n * 2 - 1], A[0], A[1]]; // konce osy
const east = sx > ex ? [sx, sz] : [ex, ez], west = sx > ex ? [ex, ez] : [sx, sz];
const along = (t) => [east[0] + (west[0] - east[0]) * t, east[1] + (west[1] - east[1]) * t];
await hour(12.5);
const [p1x, p1z] = along(0.18), [q1x, q1z] = along(0.6);
await look(p1x, p1z, q1x, q1z, 0.02, 6);
await settle();
await shot('charles-day');
const tel = await ev(() => { const g = window.game, s = g.telemetry.snapshot(); return { calls: s.calls, tris: s.triangles }; });
check('pohled po mostě: draw cally ≤ 120', tel.calls <= 120, `${tel.calls}`);
check('pohled po mostě: trojúhelníky ≤ 400k', tel.tris <= 400000, `${Math.round(tel.tris / 1000)}k`);

// sochy zblízka: Nepomuk (sáhnout pro štěstí) a sousoší
const nep = info.nep;
await look(nep[0] + (p1x - q1x) * 0.02, nep[2] + (p1z - q1z) * 0.02, nep[0] + (nep[0] - p1x) * 0, nep[2], -0.05, 4);
await ev(([x, z]) => { const g = window.game; const l = g.landmarks.nepomukPos; const yaw = Math.atan2(l.x - x, l.z - z); g.rig.yaw = yaw + Math.PI; g.rig.snap(); }, [nep[0], nep[2]]);
await wait(1500);
const offer = await ev(() => { const g = window.game, l = g.landmarks.nepomukPos; g.player.spawn(l.x, l.z, 0); return true; });
await wait(800);
await shot('charles-nepomuk');
const nearNep = await ev(() => { const g = window.game, l = g.landmarks.nepomukPos, p = g.player.pos; return Math.hypot(p.x - l.x, p.z - l.z); });
check('hráč stojí u sv. Jana Nepomuckého (kolize podstavce ho nevytlačí)', offer && nearNep < 1.5, `${nearNep.toFixed(2)} m`);

// kolize: chůze ke středu podstavce sochy se zastaví u podstavce
const blocked = await ev(() => {
  const g = window.game, l = g.landmarks.nepomukPos;
  const hit = g.collision.resolve(l.x, l.z, 0.3, l.y + 1, 2);
  return { hit: hit.hit };
});
check('místo před podstavcem je volné', !blocked.hit);

// sochy zblízka: pohled z chodníku na čelo sochy (kalvárie, Luitgarda, Pieta, sousoší)
const statues = await ev(() => window.game.landmarks.charlesStatues);
check('30 soch a sousoší na parapetech a Bruncvík', statues.filter((s) => s.kind !== 'bruncvik').length === 30 && statues.some((s) => s.kind === 'bruncvik'), `${statues.length}`);
for (const name of ['svatý Kříž s Kalvárií', 'svatá Luitgarda', 'Pieta', 'svatí Cyril a Metoděj', 'Bruncvík']) {
  const st = statues.find((s) => s.name === name);
  if (!st) { check(`socha ${name}`, false); continue; }
  const fx = Math.sin(st.rotY), fz = Math.cos(st.rotY);
  const d = name === 'Bruncvík' ? 10 : 6.5;
  await look(st.x + fx * d, st.z + fz * d, st.x, st.z, name === 'Bruncvík' ? 0.05 : -0.25, 3.5);
  await wait(1500);
  await shot(`charles-${name.split(' ').pop().toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')}`);
}

// soumrak a noc: lucerny svítí
await hour(17.0);
await look(p1x, p1z, q1x, q1z, 0.02, 6);
await wait(2500);
await shot('charles-dusk');
await hour(21.5);
await wait(2500);
await shot('charles-night');
const lit = await ev(() => { const g = window.game; return { on: g.city.lamps.on.value, glow: g.city.lamps.stats.glow }; });
check('v noci lucerny svítí', lit.on > 0.5 && lit.glow > 0, JSON.stringify(lit));
// jasná noc: v HUD Měsíc místo Slunce (weatherIcon)
const icon = await ev(() => document.getElementById('hud-weather').textContent);
check('jasná noc: v HUD Měsíc', icon.includes('🌙'), icon);
// z boku z nábřeží (břitová zhlaví pilířů a siluety soch)
await hour(12.5);
const mid = along(0.45);
await ev(([x, z]) => { const g = window.game; g.player.spawn(x, z + 140, Math.PI); g.rig.yaw = Math.PI; g.rig.pitch = -0.05; g.rig.targetDistance = 6; g.rig.distance = 6; g.rig.target.copy(g.player.pos); g.rig.snap(); }, mid);
await settle();
await shot('charles-side');

// výška desky: plošina nad řekou a Kampou, konec u Staroměstské věže v úrovni ulice
const prof = await ev(() => {
  const g = window.game, t = g.terrain, ls = g.bridges.named.filter((l) => l.name === 'Karlův most');
  const pts = ls.flatMap((l) => Array.from({ length: l.pts.length / 2 }, (_, i) => ({ x: l.pts[i * 2], z: l.pts[i * 2 + 1], y: l.heights[i], w: t.isWater(l.pts[i * 2], l.pts[i * 2 + 1]) ? t.waterLevelAt(l.pts[i * 2], l.pts[i * 2 + 1]) : null })));
  const over = pts.filter((p) => p.w !== null).map((p) => p.y - p.w);
  const east = pts.reduce((a, p) => (p.x > a.x ? p : a));
  return { max: Math.max(...over), street: east.y - t.heightAt(east.x + 20, east.z + 5) };
});
check('deska nad řekou 10,5–12,5 m nad hladinou', prof.max >= 10.5 && prof.max <= 12.5, `${prof.max.toFixed(1)} m`);
check('u Staroměstské věže deska v úrovni ulice (do 1 m)', Math.abs(prof.street) < 1, `${prof.street.toFixed(2)} m`);
// chůze po trase bodů (simulace po snímcích), vrací dosažené body, výšky a konec
const walk = (pts) => ev((pts) => {
  const g = window.game, p = g.player;
  p.mode = 'foot'; p.spawn(pts[0][0], pts[0][1], 0); p.pos.y = g.collision.groundAt(pts[0][0], pts[0][1]).y; p.vel.set(0, 0, 0); p.onGround = true;
  g.input.setVirtual('KeyW', 1);
  let reached = 0, maxY = -Infinity;
  for (const [x, z] of pts.slice(1)) {
    let i = 0;
    for (; i < 60 * 30 && Math.hypot(x - p.pos.x, z - p.pos.z) > 0.8; i++) { p.update(1 / 60, Math.atan2(x - p.pos.x, z - p.pos.z)); maxY = Math.max(maxY, p.pos.y); }
    if (Math.hypot(x - p.pos.x, z - p.pos.z) > 0.8) break;
    reached++;
  }
  g.input.setVirtual('KeyW', 0);
  return { reached, of: pts.length - 1, y: p.pos.y, maxY, ground: g.terrain.heightAt(p.pos.x, p.pos.z), at: [p.pos.x, p.pos.z] };
}, pts);
const st = await ev(() => window.game.bridges.kampaStairs.map((r) => ({ a: [r.ax, r.az], b: [r.bx, r.bz], ha: r.ha, hb: r.hb, steps: r.steps })));
check('schodiště na Kampu: 4 ramena po 25 schodech', st.filter((r) => r.steps === 25).length === 4, `${st.length} úseků`);
const stairWalk = await walk([[st[0].a[0], st[0].a[1] + 8], st[0].a, st[0].b, st[1].b, st[2].b, st[6].b]);
check('z Kampy po schodech na most', stairWalk.reached === stairWalk.of && Math.abs(stairWalk.y - st[6].hb) < 0.5, `${stairWalk.reached}/${stairWalk.of} bodů, výška ${stairWalk.y.toFixed(1)} m (deska ${st[6].hb.toFixed(1)} m)`);
await look(st[0].a[0] - 6, st[0].a[1] + 26, st[0].a[0], st[0].a[1], -0.25, 4);
await settle();
await shot('kampa-stairs');
// ulice Na Kampě pod mostem (OSM tunnel=yes pod obloukem): chodec zůstane na zemi
const under = await walk([[-916, 88], [-917, 83], [-922, 72], [-923, 70], [-928, 61], [-924, 60], [-910, 56]]);
check('ulicí Na Kampě pod mostem', under.reached === under.of && under.maxY < under.ground + 1.5, `${under.reached}/${under.of} bodů, nejvýš ${under.maxY.toFixed(1)} m (terén ${under.ground.toFixed(1)} m)`);
await look(-916, 92, -923, 66, -0.12, 4);
await settle();
await shot('kampa-passage');

// oba nájezdy: z Mostecké branou mezi Malostranskou mosteckou a Juditinou věží na most a ze Staroměstské věže
// na Křižovnické náměstí; deska na konci v úrovni ulice, chodec projde bránou na zemi
const ends = await ev(() => {
  const g = window.game, ls = g.bridges.named.filter((l) => l.name === 'Karlův most');
  const pts = ls.flatMap((l) => Array.from({ length: l.pts.length / 2 }, (_, i) => [l.pts[i * 2], l.pts[i * 2 + 1], l.heights[i]])).sort((p, q) => p[0] - q[0]);
  const w = pts[0], e = pts[pts.length - 1], t = g.terrain;
  return { w, e, wStreet: w[2] - t.heightAt(w[0] - 15, w[1] - 6), deckW: pts.find((p) => p[0] > w[0] + 25) };
});
check('u Malostranské věže deska v úrovni ulice (do 1 m)', Math.abs(ends.wStreet) < 1, `${ends.wStreet.toFixed(2)} m`);
const lesser = await walk([[-1052, 25.5], [-1034, 30], [ends.w[0], ends.w[1]], [ends.deckW[0], ends.deckW[1]]]);
check('z Mostecké branou u Juditiny věže na most', lesser.reached === lesser.of && Math.abs(lesser.y - ends.deckW[2]) < 0.5,
  `${lesser.reached}/${lesser.of} bodů, výška ${lesser.y.toFixed(1)} m (deska ${ends.deckW[2].toFixed(1)} m)`);
const oldTown = await walk([[ends.e[0] - 30, ends.e[1] - 7], [ends.e[0], ends.e[1]], [-538, 151], [-524, 154]]);
check('ze Staroměstské věže na Křižovnické náměstí', oldTown.reached === oldTown.of && Math.abs(oldTown.y - oldTown.ground) < 0.6,
  `${oldTown.reached}/${oldTown.of} bodů, výška ${oldTown.y.toFixed(1)} m (terén ${oldTown.ground.toFixed(1)} m)`);
await look(-990, 45, -1034, 30, 0.02, 5);
await settle();
await shot('lesser-towers');
await look(-1060, 23, -1034, 30, 0.04, 4);
await settle();
await shot('lesser-gate');

// plavba pod oblouky: loď mezi pilíři proplouvá, do pilíře nenajede (stěny kolize od dna po spodek desky)
const piers = await ev(() => {
  const g = window.game, l = g.bridges.named.find((q) => q.name === 'Karlův most');
  const P = Array.from({ length: l.pts.length / 2 }, (_, i) => [l.pts[i * 2], l.pts[i * 2 + 1]]);
  const [a, b] = [P[0], P[P.length - 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  // pilíře ve vodě: shluky stěn s patou pod hladinou do 12 m od osy
  const cs = [];
  for (const w of g.bridges.walls) {
    const x = (w.ax + w.bx) / 2, z = (w.az + w.bz) / 2;
    const s = (x - a[0]) * u[0] + (z - a[1]) * u[1], d = -(x - a[0]) * u[1] + (z - a[1]) * u[0];
    if (w.base > -2 || Math.abs(d) > 12) continue;
    const c = cs.find((c) => Math.abs(c.s - s) < 5);
    if (c) { c.n++; c.ss += s; c.s = c.ss / c.n; } else cs.push({ s, ss: s, n: 1 });
  }
  return { a, u, ss: cs.map((c) => c.s).sort((p, q) => p - q) };
});
const sail = (s, start) => ev(async ([a, u, s, start]) => {
  const g = window.game, w = g.terrain.water, at = (s, d) => [a[0] + u[0] * s - u[1] * d, a[1] + u[1] * s + u[0] * d];
  const side = (x, z) => -(x - a[0]) * u[1] + (z - a[1]) * u[0];
  const [x0, z0] = at(s, start), [x1, z1] = at(s, -start);
  if (!w.isWater(x0, z0) || !w.isWater(x1, z1) || Math.abs(w.levelAt(x0, z0) - w.levelAt(x1, z1)) > 0.3) return null;
  const v = g.vehicles.vehicles.find((q) => q.kind === 'boat');
  v.pos.set(x0, w.levelAt(x0, z0), z0); v.heading = Math.atan2(x1 - x0, z1 - z0); v.speed = 0;
  g.player.spawn(x0 + 2, z0); g.vehicles.enter(v);
  g.input.setVirtual('KeyW', 1);
  // nejmenší vzdálenost od osy pilíře (podél mostu), dokud je loď pod deskou
  let minS = Infinity;
  const id = setInterval(() => { const d = side(v.pos.x, v.pos.z), q = (v.pos.x - a[0]) * u[0] + (v.pos.z - a[1]) * u[1]; if (Math.abs(d) < 5) minS = Math.min(minS, Math.abs(q - s)); }, 20);
  const stuck = await Promise.race([g.waitSim(9).then(() => null), new Promise((r) => setTimeout(() => r({ stuck: true, sim: g.simTime, paused: g.paused, mode: g.player.mode }), 240000))]);
  clearInterval(id);
  if (stuck) { g.input.setVirtual('KeyW', 0); return stuck; }
  g.input.setVirtual('KeyW', 0);
  const res = { d0: +side(x0, z0).toFixed(1), d: +side(v.pos.x, v.pos.z).toFixed(1), minS: +minS.toFixed(2), y: +(v.pos.y - w.levelAt(v.pos.x, v.pos.z)).toFixed(2) };
  v.speed = 0; g.vehicles.tryExit();
  return res;
}, [piers.a, piers.u, s, start]);
let thru = null, hit = null;
for (let i = 1; i < piers.ss.length && !(thru && hit); i++) {
  const gap = piers.ss[i] - piers.ss[i - 1];
  if (gap < 12 || gap > 40) continue;
  thru ??= await sail((piers.ss[i] + piers.ss[i - 1]) / 2, 28);
  hit ??= await sail(piers.ss[i], 28);
}
check('loď propluje obloukem mezi pilíři', !!thru && Math.sign(thru.d) !== Math.sign(thru.d0) && Math.abs(thru.d) > 10, `${piers.ss.length} pilířů ve vodě, ${JSON.stringify(thru)}`);
// pilíř 3,2 m od osy podél mostu, loď poloměr 1,8 m: střed lodi pod deskou nejblíž 4,2 m od osy pilíře
check('loď do pilíře nenajede (odrazí se nebo sklouzne po ledolamu)', !!hit && hit.minS > 4.2, JSON.stringify(hit));

check('bez chyb v konzoli', errs.length === 0, errs.slice(0, 5).join(' | '));
await b.close();
if (fails.length) { console.log('SELHALO:', fails.join(', ')); process.exit(1); }
