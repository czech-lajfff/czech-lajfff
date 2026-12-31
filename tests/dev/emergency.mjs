import { captureScreenshot } from '../lib/screenshot.mjs';
// Vozidla IZS se sirénou v prohlížeči (F5 A3): na skutečné křižovatce se semaforem (Magistrála, nábřeží, centrum)
// postaví kolonu aut na červenou v obou pruzích, za ni vyšle sanitku (`traffic.spawnEmergency`) a měří: průjezd
// kolonou (záchranářská ulička) a křižovatkou na červenou, překrytí aut (kapsle, stejně jako traffic-lanes.mjs),
// nehody, rychlost IZS na stopčáře, čekání ostatních na červenou, střety chodců a tramvají (pedHits, tramHits),
// vozidlo IZS v dávce aut. Pak siréna: hraje, když IZS jede, a utichne při pauze, ztlumení, nulové hlasitosti efektů,
// v interiéru, v metru i při zániku vozidla; hláška `traffic.emergency` v HUD (cs i en). Snímky: denní průjezd
// uličkou, noční majáky (sanitka, hasiči, policie). Bez chyb v konzoli.
// Průjezd, kolona a siréna se čekají v simulovaném čase (`game.waitSim`, `game.simTime`), výsledek nezávisí na FPS.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/emergency.mjs [--shots=test-results/emergency]
//          (PW_SWIFTSHADER=1 = softwarový WebGL, VIEWPORT=640x360 = menší okno)
import { startGame } from '../lib/start-game.mjs';
import { fixClock, clearWeather } from '../lib/fixed-scene.mjs';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { launchBrowser, scenarioUrl } from '../lib/browser.mjs';
import { runInPage, waitForSim } from '../lib/sim-wait.mjs';
import { withoutRendering } from '../lib/without-rendering.mjs';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const shots = arg('shots', 'test-results/emergency');
mkdirSync(shots, { recursive: true });
// SwiftShader: bez GPU kompozice (s ní proces prohlížeče při dlouhém běhu roste, až spadne; vypne WEBGL_multi_draw)
const browser = await launchBrowser({ longRun: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: +(process.env.VIEWPORT ?? '1280x720').split('x')[0], height: +(process.env.VIEWPORT ?? '1280x720').split('x')[1] }, locale: 'cs-CZ' });
await fixClock(page);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(scenarioUrl(process.env.GAME_URL ?? 'http://localhost:5173/').href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 300_000 });
await startGame(page);
await clearWeather(page);
await page.waitForFunction(() => !!window.game?.roads?.graph, null, { timeout: 120_000 });
await page.evaluate(() => { const g = window.game; g.roads.nav.voice = false; g.roads.traffic.maxCars = 24; g.audio.resume(); g.roads.traffic.emergencyAt = Infinity; });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed = true; };
const simWait = (sec) => waitForSim(page, sec, 180_000);

const SPOTS = [
  { name: 'Rašínovo nábřeží', lat: 50.07150, lon: 14.41420 },
  { name: 'Masarykovo nábřeží', lat: 50.07800, lon: 14.41380 },
  { name: 'Národní třída', lat: 50.08155, lon: 14.41850 },
];

/**
 * Stopčára semaforu na silnici tertiary a širší do 900 m od bodu, aspoň 70 m od začátku hrany (IZS startuje na téže
 * hraně nejvýš 110 m za stopčárou), s požadovaným počtem pruhů ve směru. Hráč stojí mimo vozovku vedle stopčáry.
 */
const scenario = (x0, z0, minLanes) => runInPage(page, ({ id, x0, z0, minLanes }) => {
  window.__pageJob.run(id, async () => {
    const g = window.game, gr = g.roads.graph, d = gr.d, tr = g.roads.traffic;
    const lanesOf = (e) => { const f = d.edges.flags[e], oneway = (f & 3) !== 3, l = d.ways.lanes[d.edges.way[e]]; return oneway ? Math.max(1, l) : Math.max(1, Math.floor(Math.max(1, l) / 2)); };
    const big = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);
    let best = null, bd = Infinity;
    for (const st of tr.stops) {
      const dd = Math.hypot(st.x - x0, st.z - z0);
      if (dd > 900 || dd >= bd) continue;
      const e = st.edge, len = d.edges.len[e];
      const sPos = st.forward ? st.s : len - st.s;
      if (sPos < 70 || !big.has(gr.className(e)) || lanesOf(e) < minLanes) continue;
      best = st; bd = dd;
    }
    if (!best) return null;
    // hráč 14 m vpravo od stopčáry (mimo vozovku), kamera proti přijíždějícím autům
    const rx = -Math.cos(best.h), rz = Math.sin(best.h);
    const px = best.x + rx * 14, pz = best.z + rz * 14;
    g.time.seconds = 13 * 3600; g.city.weather.force('clear', 24, true);
    g.player.spawn(px, pz, 0); g.rig.target.copy(g.player.pos); g.rig.snap();
    // na pomalém stroji se dlaždice načítají dlouho: selhat, až když se 30 s a aspoň 30 snímků nic nezmění (nejdéle za 5 minut)
    const start = performance.now();
    let seen = '', changed = start, frame = g.renderer.info.render.frame;
    while (!g.world.travelReady(px, pz, 500)) {
      const w = g.world, key = `${w.tiles.size}/${w.applying.length}/${w.placeholders.size}/${w.applying[0]?.next}/${w.ready.length}`, now = performance.now();
      if (key !== seen) { seen = key; changed = now; frame = g.renderer.info.render.frame; }
      if ((now - changed > 30_000 && g.renderer.info.render.frame - frame >= 30) || now - start > 300_000) throw new Error(`Dlaždice u stopčáry nejsou načtené (${key} po ${Math.round((now - start) / 1000)} s)`);
      await g.waitSim(0.05);
    }
    await g.waitSim(0.05);
    return { loadS: Math.round((performance.now() - start) / 100) / 10, stop: { edge: best.edge, forward: best.forward, s: best.s, node: best.node, x: best.x, z: best.z, h: best.h }, lanes: lanesOf(best.edge), cls: gr.className(best.edge), px, pz };
  });
}, { x0, z0, minLanes }, 300_000);

/**
 * Počká na začátek červené (čas semaforů se neposouvá: chodci a tramvaje podle něj přecházejí a jezdí).
 * Bez kreslení: na Mese by čekání na fázi (až celý cyklus) spotřebovalo většinu meze.
 */
const awaitRed = (sc) => withoutRendering(page, () => runInPage(page, ({ id, sc }) => {
  window.__pageJob.run(id, async () => {
    const g = window.game, tr = g.roads.traffic;
    const st = tr.stops.find((s) => s.edge === sc.stop.edge && s.forward === sc.stop.forward && s.node === sc.stop.node);
    for (let k = 0; k < 600 && tr.colorOf(st) === 'red'; k++) await g.waitSim(0.1);
    for (let k = 0; k < 600 && tr.colorOf(st) !== 'red'; k++) await g.waitSim(0.1);
  });
}, { sc }, 300_000));

/** kolona na červenou, sanitka za ní; měří průjezd (volat po `awaitRed`) */
const runPass = (sc, kind) => runInPage(page, ({ id, sc, kind }) => {
  window.__pageJob.run(id, async () => {
    const g = window.game, gr = g.roads.graph, d = gr.d, tr = g.roads.traffic;
    const st = tr.stops.find((s) => s.edge === sc.stop.edge && s.forward === sc.stop.forward && s.node === sc.stop.node);
    const e = st.edge, len = d.edges.len[e], sPos = st.forward ? st.s : len - st.s;
    // vozovka před stopčárou prázdná, kolona po 4 autech v každém pruhu
    for (let i = tr.cars.length - 1; i >= 0; i--) if (tr.cars[i].edge === e && tr.cars[i].forward === st.forward) tr.cars.splice(i, 1);
    const queue = [];
    for (let k = 0; k < 4; k++) for (let lane = 0; lane < Math.min(2, sc.lanes); lane++) queue.push(tr.spawnAt(e, st.forward, sPos - 4 - k * 7.5, 0, lane));
    await g.waitSim(1.5);
    // kamera k přijíždějící sanitce
    const fx = Math.sin(st.h), fz = Math.cos(st.h);
    g.rig.yaw = Math.atan2(-fx, -fz) + 0.5; g.rig.pitch = 0.12;
    const peds0 = { ...(g.peds.stats ?? {}) }, ts0 = { ...tr.stats };
    const amb = tr.spawnEmergency(kind, { edge: e, forward: st.forward, s: Math.max(5, sPos - 110), v: 11 });
    if (!amb) return { error: 'spawn' };
    const acc = { overlaps: 0, izsOverlaps: 0, info: [], passedOnRed: false, redJump: 0, vLine: 0, sirenMax: 0, playing: false, izsVisible: false, beacons: 0, maxLat: 0, minLat: 0, time: 0, alongside: false };
    const caps = (c, k) => [c.x + Math.sin(c.h) * k * c.spec.capsuleHalf, c.z + Math.cos(c.h) * k * c.spec.capsuleHalf];
    const pairCd = new Map();
    // čas v simulaci (game.simTime, s): při nízkém FPS běží pomaleji než skutečný
    const t0 = g.simTime;
    for (;;) {
      await g.waitSim(0.001);
      const now = g.simTime;
      const cars = tr.cars;
      for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
        const a = cars[i], b = cars[j];
        if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 > 64 || Math.abs(a.y - b.y) > 2.5) continue;
        let best = Infinity;
        for (const ta of [-1, -0.5, 0, 0.5, 1]) for (const tb of [-1, -0.5, 0, 0.5, 1]) { const [ax, az] = caps(a, ta), [bx, bz] = caps(b, tb); best = Math.min(best, Math.hypot(ax - bx, az - bz)); }
        if (best >= a.spec.capsuleRadius + b.spec.capsuleRadius - 0.3) continue;
        const key = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
        if ((pairCd.get(key) ?? 0) > now) continue;
        pairCd.set(key, now + 3);
        acc.overlaps++;
        if (a === amb || b === amb) { acc.izsOverlaps++; if (acc.info.length < 4) acc.info.push({ d: +best.toFixed(2), a: [a.izs, a.edge, +a.s.toFixed(1), +a.lat.toFixed(2), a.lane], b: [b.izs, b.edge, +b.s.toFixed(1), +b.lat.toFixed(2), b.lane] }); }
      }
      for (const q of queue) {
        acc.maxLat = Math.max(acc.maxLat, q.latYield); acc.minLat = Math.min(acc.minLat, q.latYield);
        // ostatní na červenou čekají (čelo nepřejede stopčáru)
        if (tr.colorOf(st) === 'red' && q.edge === e && q.s + q.len / 2 > sPos + 1.5) acc.redJump++;
      }
      if (amb.edge === e && Math.abs(amb.s + amb.len / 2 - sPos) < 1.2) acc.vLine = Math.max(acc.vLine, amb.v);
      if (amb.edge !== e && tr.colorOf(st) === 'red' && tr.cars.includes(amb)) acc.passedOnRed = true;
      if (amb.edge === e && queue.some((q) => q.s < amb.s) && queue.some((q) => q.s > amb.s)) acc.alongside = true;
      acc.sirenMax = Math.max(acc.sirenMax, g.audio.sirenLevel);
      acc.playing ||= g.audio.sirenPlaying;
      acc.izsVisible ||= tr.view.izsVisible;
      acc.time = now - t0;
      const done = acc.passedOnRed && amb.edge !== e && amb.s > 25;
      if (done || now - t0 >= 30 || !tr.cars.includes(amb)) break;
    }
    const ps = g.peds.stats ?? {};
    return { ...acc, kind: amb.izs, redRuns: tr.stats.izsRedRuns - ts0.izsRedRuns, waits: tr.stats.izsWaits - ts0.izsWaits, crashes: tr.stats.crashes - ts0.crashes, pedHits: (ps.pedHits ?? 0) - (peds0.pedHits ?? 0), tramHits: (ps.tramHits ?? 0) - (peds0.tramHits ?? 0), upd: g.roads.perf.avgMs };
  });
}, { sc, kind }, 300_000);

/**
 * Kamera k vozidlu IZS: provoz se zastaví (světla dál blikají), hráč (skrytý) stojí `ahead` m před vozidlem
 * a `side` m vlevo od něj (+ vlevo, ke středu silnice), kamera míří k vozidlu.
 */
const aimAtIzs = (ahead, side, pitch, dist = 6) => page.evaluate(({ ahead, side, pitch, dist }) => {
  const g = window.game, tr = g.roads.traffic, z = tr.izsCar;
  if (!z) return false;
  tr.enabled = false;
  const bx = z.x + Math.sin(z.h) * ahead + Math.cos(z.h) * side, bz = z.z + Math.cos(z.h) * ahead - Math.sin(z.h) * side;
  const yaw = Math.atan2(z.x - bx, z.z - bz);
  g.player.spawn(bx, bz, yaw); g.rig.yaw = yaw; g.rig.pitch = pitch; g.rig.targetDistance = dist; g.rig.target.copy(g.player.pos); g.rig.snap();
  g.player.avatar.root.visible = false;
  return true;
}, { ahead, side, pitch, dist });
const releaseCam = () => page.evaluate(() => { const g = window.game; g.roads.traffic.enabled = true; g.player.avatar.root.visible = true; g.rig.targetDistance = 6; });
/** snímek s rozsvícenými majáky: pevná fáze (levé svítí, záblesk je kratší než pořízení snímku) */
const shotLit = async (file) => {
  await page.evaluate(() => { window.game.roads.traffic.view.beaconPhase = 0.05; });
  await simWait(0.05);
  const n = await page.evaluate(() => {
    const L = window.game.roads.traffic.view.carLights, c = L.instanceColor.array;
    let blue = 0;
    for (let i = 0; i < L.count; i++) if (c[i * 3 + 2] > 2 * c[i * 3]) blue++;
    return blue;
  });
  await captureScreenshot(page, { path: `${shots}/${file}` });
  await page.evaluate(() => { window.game.roads.traffic.view.beaconPhase = null; });
  return n;
};

/** snímek ve chvíli, kdy sanitka míjí kolonu (spustí se souběžně s runPass); hráč zpět na původní místo */
const shootAlongside = async (file) => {
  const alongside = await runInPage(page, ({ id }) => {
    window.__pageJob.run(id, async () => {
      const g = window.game, tr = g.roads.traffic;
      const spawnedBy = g.simTime + 120;
      while (!tr.izsCar && g.simTime < spawnedBy) await g.waitSim(0.1);
      const deadline = g.simTime + 15;
      while (g.simTime < deadline) {
        const z = tr.izsCar;
        if (!z) return false;
        if (tr.cars.some(c => c !== z && c.edge === z.edge && c.yieldRole === 1 && c.s > z.s + 2 && c.s < z.s + 14)) return true;
        await g.waitSim(0.05);
      }
      return false;
    });
  }, undefined, 300_000);
  if (!alongside) return false;
  const back = await page.evaluate(() => ({ x: window.game.player.pos.x, z: window.game.player.pos.z }));
  await aimAtIzs(14, 0.5, 0.32, 6);
  await simWait(0.05);
  await shotLit(file);
  await page.evaluate(({ x, z }) => { window.game.player.spawn(x, z, 0); }, back);
  await releaseCam();
  return true;
};

{
  const tris = await page.evaluate(() => { const B = window.game.roads.traffic.view.cars; return ['ambulance', 'fire', 'police'].map((k) => `${k} ${B.mesh.getGeometryRangeAt(B.geometryId(k, 0)).count / 3}/${B.mesh.getGeometryRangeAt(B.geometryId(k, 1)).count / 3}`).join(', '); });
  console.log(`karoserie IZS LOD0/LOD1 (trojúhelníky): ${tris}`);
}
let total = { runs: 0, overlaps: 0, izsOverlaps: 0, passed: 0, pedHits: 0, tramHits: 0, crashes: 0, redJump: 0 };
let lastSc = null;
for (const [i, sp] of SPOTS.entries()) {
  const [x0, z0] = toLocal(sp.lat, sp.lon);
  const sc = await scenario(x0, z0, i === 2 ? 1 : 2);
  if (sc) console.log(`dlaždice u stopčáry načtené za ${sc.loadS} s`);
  if (!sc) { console.log(`${sp.name}: vhodná stopčára nenalezena`); continue; }
  lastSc = sc;
  const kind = ['ambulance', 'fire', 'police'][i];
  await awaitRed(sc);
  const [r] = await Promise.all([runPass(sc, kind), i === 0 ? shootAlongside('day-rescue-lane.png').then((ok) => console.log(`snímek day-rescue-lane.png: ${ok ? 'ano' : 'IZS u kolony nezachycena'}`)) : Promise.resolve()]);
  if (r.error) { console.log(`${sp.name}: ${r.error}`); failed = true; continue; }
  total.runs++; total.overlaps += r.overlaps; total.izsOverlaps += r.izsOverlaps; total.passed += r.passedOnRed ? 1 : 0;
  total.pedHits += r.pedHits; total.tramHits += r.tramHits; total.crashes += r.crashes; total.redJump += r.redJump;
  console.log(`${sp.name.padEnd(28)} ${r.kind} (${sc.cls}, ${sc.lanes} pruh${sc.lanes > 1 ? 'y' : ''}): na červenou projela ${r.passedOnRed ? 'ano' : 'NE'} za ${r.time.toFixed(1)} s (průjezdů ${r.redRuns}, čekání ${r.waits}), kolem kolony ${r.alongside ? 'ano' : 'ne'}, v na stopčáře ${(r.vLine * 3.6).toFixed(1)} km/h, ulička ${r.minLat.toFixed(2)}/${r.maxLat.toFixed(2)} m, překrytí ${r.overlaps} (s IZS ${r.izsOverlaps}), nehody ${r.crashes}, auta přes stopčáru na červenou ${r.redJump}, pedHits ${r.pedHits} tramHits ${r.tramHits}, siréna max ${r.sirenMax.toFixed(3)} hraje ${r.playing}, mesh IZS ${r.izsVisible}, update ⌀ ${r.upd.toFixed(2)} ms`);
  if (r.info.length) console.log('  překrytí s IZS', JSON.stringify(r.info));
  check(r.passedOnRed, `${kind}: projede křižovatkou na červenou`);
  check(r.vLine < 15 / 3.6 + 1, `${kind}: na stopčáře nejvýš ~15 km/h (${(r.vLine * 3.6).toFixed(1)})`);
  check(r.izsOverlaps === 0 && r.crashes === 0, `${kind}: bez nehody a překrytí s IZS`);
  check(r.redJump === 0, `${kind}: ostatní na červenou čekají`);
  check(r.playing && r.sirenMax > 0, `${kind}: siréna hraje`);
}
check(total.pedHits === 0 && total.tramHits === 0, `pedHits ${total.pedHits}, tramHits ${total.tramHits}`);

// ---------- siréna: pauza, ztlumení, hlasitost, interiér, zánik, metro; HUD ----------
const sirenState = () => page.evaluate(() => ({ level: window.game.audio.sirenLevel, playing: window.game.audio.sirenPlaying, ctx: window.game.audio.context?.state ?? 'none' }));
const parkIzs = () => page.evaluate(() => {
  const g = window.game, tr = g.roads.traffic, p = g.player.pos;
  const edges = g.roads.graph.edgesNear(p.x, p.z, 120, (e) => (g.roads.graph.d.edges.flags[e] & 1) !== 0 && g.roads.graph.d.edges.len[e] > 30);
  const e = edges[0];
  const z = tr.spawnEmergency('ambulance', { edge: e, forward: true, s: 15, v: 0 });
  z.stunned = 1e9; // stojí na místě, siréna hraje dál
  return !!z;
});
/** hlášky HUD zachycené při volání (zobrazení trvá skutečný čas, při pár snímcích za sekundu zmizí dřív, než se čte) */
await page.evaluate(() => { const h = window.game.hud, n = h.notify.bind(h); window.__notes = []; h.notify = (t, k, ms) => { window.__notes.push(t); n(t, k, ms); }; });
const noted = (text) => page.evaluate((text) => window.__notes.some((t) => t.includes(text)), text);
if (lastSc) {
  check(await parkIzs(), 'IZS u hráče');
  await simWait(0.8);
  let s = await sirenState();
  check(s.level > 0 && s.playing, `siréna hraje (úroveň ${s.level.toFixed(3)}, AudioContext ${s.ctx})`);
  check(await noted('Blíží se vozidlo s majákem'), 'HUD: hláška traffic.emergency (cs)');
  await page.evaluate(() => window.game.setPaused(true));
  s = await sirenState();
  check(s.level === 0 && !s.playing, 'pauza: siréna utichne');
  await page.evaluate(() => window.game.setPaused(false));
  await simWait(0.6);
  s = await sirenState();
  check(s.level > 0 && s.playing, 'po pauze hraje znovu');
  await page.evaluate(() => { window.game.audio.muted = true; });
  await simWait(0.3);
  s = await sirenState();
  check(s.level === 0 && !s.playing, 'ztlumení: siréna utichne');
  await page.evaluate(() => { window.game.audio.muted = false; });
  await page.evaluate(() => { window.game.audio.volumes.effects = 0; });
  await simWait(0.3);
  s = await sirenState();
  check(s.level === 0 && !s.playing, 'hlasitost efektů 0: ticho');
  await page.evaluate(() => window.game.applySettings());
  await simWait(0.4);
  check((await sirenState()).playing, 'hlasitost zpět: hraje');
  await page.evaluate(() => { const g = window.game; g.interiors.enter('pub', 'x', g.player.pos.x, g.player.pos.z, 7); });
  await simWait(1.5);
  s = await sirenState();
  check(s.level === 0 && !s.playing && (await page.evaluate(() => !!window.game.interiors.scene)), 'interiér: siréna utichne');
  await page.evaluate(() => window.game.interiors.exit());
  await simWait(1.5);
  check((await sirenState()).playing, 'po odchodu z interiéru hraje');
  // zánik vozidla: hráč daleko → vozidlo zmizí
  await page.evaluate(() => { const z = window.game.roads.traffic.izsCar; z.x += 5000; });
  await simWait(0.4);
  s = await sirenState();
  check(s.level === 0 && !s.playing && (await page.evaluate(() => !window.game.roads.traffic.izsCar && !window.game.roads.traffic.view.izsVisible)), 'zánik vozidla: siréna utichne, mesh IZS skrytý');
  // anglická hláška
  await page.evaluate(() => { const gm = window.game; gm.setSettings({ ...gm.settings, language: 'en' }); });
  await page.evaluate(() => { window.game.roads.traffic['izsNotified'] = -1; });
  check(await parkIzs(), 'IZS u hráče (en)');
  await simWait(0.8);
  check(await noted('An emergency vehicle is approaching'), 'HUD: hláška traffic.emergency (en)');
  await page.evaluate(() => { const gm = window.game; gm.setSettings({ ...gm.settings, language: 'cs' }); });
}

// ---------- snímky majáků a barevnosti (noc a den) ----------
for (const [when, hour] of [['night', 22], ['day', 13]]) for (const kind of ['ambulance', 'fire', 'police']) {
  const ok = await runInPage(page, ({ id, kind, hour }) => {
    window.__pageJob.run(id, async () => {
      const g = window.game, tr = g.roads.traffic, gr = g.roads.graph;
      g.time.seconds = hour * 3600;
      const p = g.player.pos;
      const e = gr.edgesNear(p.x, p.z, 150, (e) => (gr.d.edges.flags[e] & 1) !== 0 && gr.d.edges.len[e] > 40)[0];
      if (e === undefined) return null;
      const z = tr.spawnEmergency(kind, { edge: e, forward: true, s: 20, v: 0 });
      z.stunned = 1e9;
      tr['izsNotified'] = z.id; // bez hlášky v HUD na snímku
      await g.waitSim(0.05);
      return true;
    });
  }, { kind, hour }, 60_000);
  if (!ok) { console.log(`snímek ${kind}: silnice nenalezena`); continue; }
  await aimAtIzs(9, 2.5, 0.15, 4);
  await simWait(0.05);
  const n = await shotLit(`${when}-${kind}.png`);
  await releaseCam();
  console.log(`snímek ${when}-${kind}.png (majáků ${n})`);
}

// ---------- metro (naposled: jízda přesune hráče) ----------
{
  check(await parkIzs(), 'IZS u hráče (metro)');
  await simWait(0.6);
  await page.evaluate(() => {
    const g = window.game; const st = g.transit.metroStations;
    const a = st.find((s) => s.name === 'Staroměstská') ?? st[0], z = st.find((s) => s.name === 'Muzeum') ?? st[1];
    g.metro.start(a, z, { minutes: 6, stops: ['Můstek', 'Muzeum'] });
  });
  // stmívačka běží ve skutečném čase, siréna se vypne až v dalším snímku (softwarové WebGL má pár snímků za sekundu)
  const quiet = await page.waitForFunction(() => {
    const g = window.game;
    return !!g.metro.scene && g.audio.sirenLevel === 0 && !g.audio.sirenPlaying;
  }, null, { timeout: 30_000, polling: 50 }).then(() => true, () => false);
  check(quiet, 'metro: siréna utichne');
}

if (errors.length) { console.log('chyby v konzoli:\n  ' + errors.slice(0, 10).join('\n  ')); failed = true; }
else console.log('bez chyb v konzoli');
console.log(`CELKEM běhů ${total.runs}, projetí na červenou ${total.passed}, překrytí ${total.overlaps} (s IZS ${total.izsOverlaps}), nehody ${total.crashes}, pedHits ${total.pedHits}, tramHits ${total.tramHits}`);
await browser.close();
process.exit(failed ? 1 : 0);
