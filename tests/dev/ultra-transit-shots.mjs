// Vozy MHD ve městě ze stejných kamer před změnou a po ní: v zastávce s otevřenými dveřmi, v oblouku a zevnitř.
// Zastávku i oblouk určují data linky, takže jsou v obou verzích stejné.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/ultra-transit-shots.mjs [složka] [druhy] [--quality=ultra]
//   [--views=predek,podvozek,dvere,zadek,oblouk,uvnitr,cestujici,cestujici-okno,cestujici-dozadu,cestujici-venku] [--states=den,noc,dest]; bez GPU PW_GL=mesa pod xvfb-run
import { mkdirSync, writeFileSync } from 'node:fs';
import { startGame } from '../lib/start-game.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { arg, pos } from './lib/fixed-views.mjs';
import { installQuiet } from './lib/quiet.mjs';

const quality = arg('quality', 'ultra'), out = pos[0] ?? `test-results/ultra-transit-shots/${quality}`, kinds = (pos[1] ?? 'short,kt8,articulated,15t,52t,bus,trolleybus,train').split(',');
const STATES = { den: { hour: 13, weather: 'clear', wet: 0 }, soumrak: { hour: 18.1, weather: 'clear', wet: 0 }, noc: { hour: 21, weather: 'clear', wet: 0 }, dest: { hour: 15, weather: 'rain', wet: 1 }, 'noc-dest': { hour: 21, weather: 'rain', wet: 1 } };
// kamera od čela vozu: vlevo (+) / vpravo (−, strana dveří), výška, dopředu
const VIEWS = {
  predek: { from: [-4.6, 1.8, 6.2], to: [0, 1.6, -2], fov: 48 }, celo: { from: [-2.4, 1.7, 5.4], to: [0, 1.5, 0], fov: 38 }, dvere: { from: [-4.4, 1.7, 0.4], to: [-1, 1.4, -4.2], fov: 55 },
  podvozek: { from: [4.6, 0.9, 1.5], to: [0, 0.5, -4.5], fov: 48 },
  zadek: { from: [-6, 2.2, 7], to: [0, 1.6, -4], fov: 45, back: true }, oblouk: { from: [-9, 4.5, 9], to: [0, 1.6, -9], fov: 58, bend: true }, uvnitr: { from: [0, 2.05, -9], to: [0, 1.7, 0], fov: 68 },
  // skutečná kamera hry po nástupu: ze sedadla, pohled k zadní části vozu a zvenku (klávesa V)
  cestujici: { ride: true, turn: 0 }, 'cestujici-okno': { ride: true, turn: -1.1 }, 'cestujici-dozadu': { ride: true, turn: 2.6 }, 'cestujici-venku': { ride: true, turn: 0, outside: true },
};
mkdirSync(out, { recursive: true });
const browser = await launchBrowser({ longRun: true }), page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' }), errors = [], metrics = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID|WebGL: /.test(m.text())) errors.push(m.text()); });
const url = new URL(process.env.GAME_URL ?? 'http://localhost:5173/');
url.searchParams.set('quality', quality);
await page.goto(url.href);
await checkRenderer(page);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
await startGame(page, { buttonTimeout: 60_000 * T });
await installQuiet(page);
await page.evaluate(() => {
  const g = window.game;
  window.__quiet = true;
  g.hud.notify = () => {}; g.roads.traffic.emergencyAt = Infinity;
  document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
  g.time.setDate(2026, 10, 10); g.time.seconds = 13 * 3600; g.city.weather.force('clear', 999, true); g.player.setVisible(false);
});
if (quality === 'ultra') await page.waitForFunction(() => !!window.game.scene.getObjectByName('ultra-mhd'), null, { timeout: 240_000 }).catch(() => console.log('MHD Ultra v této verzi není'));
const views = arg('views', 'predek,dvere').split(','), states = arg('states', 'den').split(',');
for (const kind of kinds) for (const state of states) for (const name of views) {
  const place = await page.evaluate(async ([kind, view, s]) => {
    const g = window.game, t = g.transitSys, w = g.city.weather, V3 = g.player.pos.constructor;
    window.__quiet = true; window.__resume();
    g.time.seconds = s.hour * 3600; w.force(s.weather, 999, true); w.wet = s.wet;
    delete g.rig.update;
    if (t.riding) { t.riding = null; g.player.mode = 'foot'; t.inside = t.seatNode = null; g.rig.firstPerson = g.rig.firstPersonSeat = false; }
    g.camera.fov = 62; g.camera.updateProjectionMatrix();
    // noční linka přes den nejezdí a její vůz se nekreslí
    t.lineOn.clear();
    const cars = t.cars.filter((c) => !c.historic && (c.tram ?? c.kind) === kind && t.lineActive(c.line));
    if (window.__held) { window.__held.dwell = 0; window.__held = null; }
    // zastávka nejblíž středu, na které se vůz vejde celý; pro oblouk místo s největší změnou směru
    let best = null;
    for (const car of cars) {
      const tr = car.line.track, L = car.length;
      if (view.bend) for (let q = L + 5; q < tr.length - 5; q += 6) {
        const [x, z, a] = tr.sample(q), b = tr.sample(q - L * 0.6)[2], turn = Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
        const score = Math.abs(turn - 1.1) * 900 + Math.hypot(x, z) * 0.4;
        if (!best || score < best.score) best = { car, s: q, i: 0, score };
      } else car.line.stopS.forEach((q, i) => { if (q < L + 5 || q > tr.length - 5) return; const [x, z] = tr.sample(q), score = Math.hypot(x, z); if (!best || score < best.score) best = { car, s: q, i, score }; });
    }
    if (!best) return null;
    const { car, s: at, i } = best, tr = car.line.track;
    for (const c of t.cars) if (c !== car && c.line.track === tr) c.s = Math.abs(c.s - at) < 120 ? Math.max(0, at - 260) : c.s;
    const hold = () => { car.s = at; car.speed = 0; car.dwell = view.bend || view.ride ? 0.4 : 9; car.stoppedAt = view.bend ? -1 : i; car.next = Math.min(i + 1, car.line.stopS.length); };
    hold(); clearInterval(window.__hold); window.__hold = setInterval(hold, 50); window.__held = car;
    const [x, z] = tr.sample(at);
    g.player.spawn(x + 6, z + 6, 0); g.player.setVisible(false);
    for (let k = 0; k < 1800 && !g.world.isAreaLoaded(x, z, 260); k++) await new Promise((r) => setTimeout(r, 100));
    // souprava jiné linky na téže koleji by stála přímo ve voze
    for (const c of t.cars) if (c !== car && Math.hypot(c.mesh.position.x - x, c.mesh.position.z - z) < c.length + car.length) { c.s = c.s > c.line.track.length / 2 ? 0 : c.line.track.length - 1; c.dwell = 600; }
    if (view.ride) {
      t.board(car);
      await g.waitSim(1.5);
      if (view.outside && t.inside) t.inside = false;
      await g.waitSim(view.outside ? 4 : 1.5);
      g.rig.yaw += view.turn; g.rig.idle = -1e6;
    }
    const [fx, fz, h0] = tr.sample(view.back ? at - car.length : at), h = view.back ? h0 + Math.PI : h0, side = view.back ? -1 : 1, y = g.collision.groundAt(fx, fz, car.y + 3).y;
    const p = (v = [0, 0, 0]) => new V3(fx + v[0] * side * Math.cos(h) + v[2] * Math.sin(h), y + v[1], fz - v[0] * side * Math.sin(h) + v[2] * Math.cos(h)), from = p(view.from), to = p(view.to);
    if (!view.ride) g.rig.update = () => { g.camera.position.copy(from); g.camera.lookAt(to); if (g.camera.fov !== view.fov) { g.camera.fov = view.fov; g.camera.updateProjectionMatrix(); } };
    await g.waitSim(3);
    const L = g.city.lamps, busy = () => L.queue.size || L.initialQueue.size || L.parkingQueue.size || L.job || (L.on.value > 0.02 && L.unlit?.length !== 0);
    for (let k = 0; k < 3000 && busy(); k++) await new Promise((r) => setTimeout(r, 100));
    await g.waitSim(0.5);
    // podrobný model druhu vozu se staví až u kamery (transit/nearCoaches.ts); před snímkem na něj počkat
    for (let k = 0; k < 1200 && g.transitSys.ultra?.near?.pending; k++) await new Promise((r) => setTimeout(r, 100));
    await g.waitSim(0.3);
    await window.__shot();
    const r = g.renderer.info.render;
    return { line: car.line.route.short, x: Math.round(fx), z: Math.round(fz), calls: r.calls, triangles: r.triangles };
  }, [kind, VIEWS[name], STATES[state]]);
  if (!place) { console.log(kind, 'na mapě není'); break; }
  await page.screenshot({ path: `${out}/${kind}-${name}-${state}.jpg`, type: 'jpeg', quality: 93, timeout: 180_000 });
  // stejná kamera s původní karoserií místo vnitřku: počet volání kreslení se nesmí lišit
  const same = VIEWS[name].ride && !VIEWS[name].outside && quality !== 'ultra' ? await page.evaluate(async () => {
    const g = window.game, t = g.transitSys, count = async () => { window.__resume(); await window.__shot(2); return g.renderer.info.render.calls; };
    if (!t.rideBody) return null;
    const inside = await count();
    t.rideBody = (node) => t.bodyOf.get(node).g[0];
    const plain = await count(); delete t.rideBody;
    return { inside, plain };
  }) : null;
  if (same) console.log(`  draw cally ze stejné kamery: s vnitřkem ${same.inside}, s původní karoserií ${same.plain}`);
  metrics.push({ kind, name, state, ...place, same });
  console.log(`${kind} ${name} ${state}: linka ${place.line} [${place.x}, ${place.z}], ${(place.triangles / 1000).toFixed(0)}k trojúhelníků, ${place.calls} draw callů`);
}
writeFileSync(`${out}/mereni.json`, JSON.stringify({ metrics, errors }, null, 2) + '\n');
await browser.close();
if (errors.length) { console.error([...new Set(errors)].slice(0, 6).join('\n').slice(0, 5000)); process.exit(1); }
console.log('✓ bez chyb v konzoli');
