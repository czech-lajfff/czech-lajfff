// Auta mimo Ultra se nesmějí změnit: porovná dvě běžící verze hry ve stejné úrovni kvality na stejném místě.
// Počty draw callů a trojúhelníků celého snímku i samotných aut, laky a karoserie všech stojících aut a obraz aut
// bod po bodu; v druhé verzi navíc po zapnutí a vypnutí Ultra. Pohyblivé skupiny (lidé, provoz, MHD, ptáci) jsou skryté.
// Použití: node tests/dev/ultra-cars-high.mjs http://localhost:5175/ http://localhost:5174/ [--quality=high] [--only=ulice-noc,centrum-den]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { checkRenderer, launchBrowser, T } from '../lib/browser.mjs';
import { arg, pos } from './lib/fixed-views.mjs';

const quality = arg('quality', 'high'), only = arg('only'), PLACES = { ulice: [50.07777, 14.442, 0.4], centrum: [50.0855, 14.4245, 1.2] };
const STATES = { den: [13, 'clear', 0], noc: [21, 'clear', 0], dest: [15, 'rain', 1] };
const hash = (v) => createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex').slice(0, 16);

/** každé místo a stav v nově spuštěné hře: jeden běh nesmí ovlivnit další */
async function measure(browser, url, place, state, toggle) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID|WebGL: /.test(m.text())) errors.push(m.text()); });
  await page.addInitScript(() => { let s = 1; Math.random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; });
  const u = new URL(url); u.searchParams.set('quality', quality);
  await page.goto(u.href);
  await checkRenderer(page);
  await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180_000 * T });
  await startGame(page, { buttonTimeout: 60_000 * T });
  const [lat, lon, yaw] = PLACES[place], [x, z] = toLocal(lat, lon), [hour, weather, wet] = STATES[state];
  const shot = () => page.evaluate(() => {
    const g = window.game, r = g.renderer, gl = r.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
    // trojúhelníky podle vrstev scény (oba průchody), aby bylo vidět, čeho se případný rozdíl týká
    const direct = r.renderBufferDirect, layers = {};
    r.renderBufferDirect = function (c, s, geo, m, o, group) {
      const t0 = r.info.render.triangles, res = direct.call(r, c, s, geo, m, o, group);
      let p = o; while (p.parent && p.parent !== g.scene) p = p.parent;
      const k = p.name || o.name || m.name || o.type; layers[k] = (layers[k] ?? 0) + r.info.render.triangles - t0;
      return res;
    };
    try { g.view.render(g.scene, g.camera); } finally { r.renderBufferDirect = direct; }
    const calls = r.info.render.calls, tris = r.info.render.triangles;
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const bytes = [...new Uint32Array(px.buffer)];
    let s = 5381; for (const v of bytes) s = (Math.imul(s, 33) ^ v) >>> 0;
    return { calls, tris, layers, obraz: s, barev: new Set(bytes).size };
  });
  await page.evaluate(async ([x, z, yaw, hour, weather, wet]) => {
    const g = window.game, w = g.city.weather;
    // vozidla k použití přibývají náhodně podle toho, kdy se načetla která dlaždice: tady se rozmístí až po načtení a z pevného semínka
    const V = g.vehicles, stream = V.streamParked.bind(V);
    V.streamParked = () => {};
    for (const v of V.vehicles.filter((v) => !v.persistent && !v.occupied)) V.removeVehicle(v);
    g.hud.notify = () => {}; g.roads.traffic.emergencyAt = Infinity;
    g.renderer.setAnimationLoop((t) => { window.__t = t; g.frame(t); });
    g.time.setDate(2026, 10, 10); g.time.seconds = hour * 3600; g.time.paused = true; w.force(weather, 999, true); w.wet = wet;
    g.player.spawn(x, z, yaw); g.player.setVisible(false); g.rig.yaw = yaw; g.rig.pitch = 0.2; g.rig.target.copy(g.player.pos); g.rig.snap();
    for (let i = 0; i < 1800 && !(g.world.isAreaLoaded(x, z, 600) && g.world.missingAround(x, z).missing === 0 && g.world.lodPending === 0 && !g.terrain.uploading); i++) await new Promise((r) => setTimeout(r, 100));
    await g.waitSim(1);
    let s = 7;
    V.rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    V.parkSpots = V.parkSpots.filter((p) => Math.hypot(p.x - x, p.z - z) < 300).sort((p, q) => p.x - q.x || p.z - q.z);
    for (let i = 0; i < 5; i++) stream();
    await g.waitSim(6);
    // lampy se rozmísťují a rozsvěcují po částech podle volného času snímku
    const L = g.city.lamps, busy = () => L.queue.size || L.initialQueue.size || L.parkingQueue.size || L.job || (L.on.value > 0.02 && L.unlit?.length !== 0);
    for (let i = 0; i < 3000 && busy(); i++) await new Promise((r) => setTimeout(r, 100));
    await g.waitSim(1);
    window.__still = () => {
      g.renderer.setAnimationLoop(null);
      const y = g.collision.groundAt(x, z).y;
      g.camera.position.set(x, y + 1.7, z); g.camera.lookAt(x + Math.sin(yaw) * 10, y + 1, z + Math.cos(yaw) * 10); g.camera.updateMatrixWorld();
      for (const o of [g.people.mesh, g.peds.view.umbrellas, g.roads.traffic.view.group, g.transitSys.group, g.city.geese.mesh, g.city.pigeons.mesh, g.city.skyBirds.mesh, ...['vehicle-beams', 'pedestrian-luggage'].map((n) => g.scene.getObjectByName(n))]) if (o) o.visible = false;
    };
    window.__cars = () => {
      const keep = new Set([g.parking.mesh, g.vehicles.group]);
      const hidden = g.scene.children.filter((o) => o.visible && !keep.has(o) && !o.isLight);
      for (const o of hidden) o.visible = false;
      return () => { for (const o of hidden) o.visible = true; };
    };
    window.__still();
  }, [x, z, yaw, hour, weather, wet]);
  const whole = await shot();
  await page.evaluate(() => { window.__show = window.__cars(); });
  const cars = await shot();
  const colors = await page.evaluate(async ([x, z]) => {
    const g = window.game, { parkedLook } = await import('/src/vehicles/StreetParking.ts'), a = g.parking.mesh.geometry.attributes, sum = {};
    for (const [k, v] of Object.entries(a)) { let s = 0; for (const n of v.array.subarray(0, g.parking.mesh.geometry.drawRange.count * v.itemSize)) s = (Math.imul(s, 31) + Math.round(n * 1000)) | 0; sum[k] = s; }
    const near = (o) => Math.hypot(o.x - x, o.z - z) < 250, fix = (n) => Math.round(n * 100) / 100;
    return {
      ulice: g.parking.slotsNear(x, z, 250).map((s) => ({ x: fix(s.x), z: fix(s.z), ...parkedLook(s.x, s.z) })).sort((p, q) => p.x - q.x || p.z - q.z),
      vozidla: g.vehicles.vehicles.filter((v) => near(v.pos)).map((v) => [v.kind, v.carSpec?.body, String(v.color), fix(v.pos.x), fix(v.pos.z)]).sort((p, q) => p[3] - q[3] || p[4] - q[4]), geometrie: sum,
    };
  }, [x, z]);
  const row = { calls: whole.calls, trojúhelníky: whole.tris, 'auta: calls': cars.calls, 'auta: trojúhelníky': cars.tris, 'obraz aut': cars.obraz, odstínů: cars.barev,
    'aut v ulici': colors.ulice.length, 'laky v ulici': hash(colors.ulice), vozidel: colors.vozidla.length, 'laky vozidel': hash(colors.vozidla), geometrie: hash(colors.geometrie) };
  if (toggle) {
    // tentýž okamžik znovu bez přepnutí (kontrola metody) a po zapnutí a vypnutí Ultra; snímek se spočítá s nulovým krokem
    const again = (ultra) => page.evaluate(async (ultra) => {
      const g = window.game, old = { ...g.settings }, step = () => { window.__show(); g.frame(window.__t); };
      if (ultra) {
        g.setSettings({ ...old, quality: 'ultra', ultraEffects: true });
        await g.view.ready;
        for (let i = 0; i < 1200 && !g.scene.getObjectByName('ultra-cars'); i++) await new Promise((r) => setTimeout(r, 100));
        if (!g.scene.getObjectByName('ultra-cars')) throw new Error('auta Ultra se nezapnula');
        step(); step();
        window.__ultra = g.scene.getObjectByName('ultra-cars').children[0].instanceCount;
        g.setSettings(old);
        if (g.scene.getObjectByName('ultra-cars')) throw new Error('auta Ultra zůstala ve scéně');
      }
      step(); step();
      window.__still(); window.__show = window.__cars();
    }, ultra);
    await again(false);
    const control = await shot();
    await again(true);
    const back = await shot(), same = (p, q) => p.calls === q.calls && p.tris === q.tris && p.obraz === q.obraz;
    row['stejný okamžik znovu'] = same(control, cars) ? 'stejné' : `JINÉ ${JSON.stringify(control)}`;
    row['po návratu z Ultra'] = same(back, control) ? 'stejné' : `JINÉ ${JSON.stringify(back)}`;
  }
  await page.close();
  assert.deepEqual(errors, []);
  return { row, layers: whole.layers };
}

const browser = await launchBrowser({ longRun: true });
let bad = 0;
for (const place of Object.keys(PLACES)) for (const state of Object.keys(STATES)) {
  if (only && !only.split(',').includes(`${place}-${state}`)) continue;
  const { row: a, layers: la } = await measure(browser, pos[0], place, state, false), { row: b, layers: lb } = await measure(browser, pos[1], place, state, true);
  for (const f of Object.keys(b)) {
    const same = f in a ? a[f] === b[f] : b[f] === 'stejné';
    if (!same) bad++;
    console.log(`${same ? '=' : '≠'} ${place} ${state} | ${f}: ${f in a ? `${a[f]} | ` : ''}${b[f]}`);
  }
  const other = [...new Set([...Object.keys(la), ...Object.keys(lb)])].filter((k) => la[k] !== lb[k]).map((k) => `${k} ${la[k] ?? 0} | ${lb[k] ?? 0}`);
  if (other.length) console.log(`  ${place} ${state}: vrstvy s jiným počtem trojúhelníků: ${other.join('; ')}`);
}
await browser.close();
console.log(bad ? `${bad} rozdílů` : `✓ úroveň ${quality} je v obou verzích stejná`);
process.exit(bad ? 1 : 0);
