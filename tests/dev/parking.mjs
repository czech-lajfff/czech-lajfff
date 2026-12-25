// Zaparkovaná auta podél ulic (#213): Mánesova a Dělnická mají auta po obou stranách, Nerudova (zásobování) žádná;
// auta se kreslí jednou geometrií, jsou překážkou, chodci nechodí skrz ně a vozidlo k použití stojí na jejich místě.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/parking.mjs [--out=adresář] (snímky míst)
//          PW_SWIFTSHADER=1 → softwarové WebGL (cloud)
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { PARIZSKA_CARRIAGE } from '../../src/data/parizskaParking.mjs';
import { checkRenderer, launchBrowser, soft } from '../lib/browser.mjs';

const T = soft ? 4 : 1;
const only04 = process.argv.includes('--only=04');
const expected = process.env.PARKING_EXPECT; // legacy | oriented (povinné pro lokální A/B)
const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6);
if (out) mkdirSync(out, { recursive: true });
const b = await launchBrowser({ longRun: true });
const page = await b.newPage({ viewport: only04 ? { width: 1280, height: 720 } : { width: 960, height: 540 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✔' : '✘'} ${msg}`); if (!ok) failed = true; };
await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5173/').href);
await checkRenderer(page);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
await startGame(page);
await page.waitForTimeout(1500 * T);

// [název, šířka, délka, nejméně a nejvíc aut do 60 m]
const PLACES = [
  ['manesova', 'Mánesova', 50.0778, 14.4420, 20, 200],
  ['delnicka', 'Dělnická', 50.1032, 14.4500, 20, 200],
  ['nerudova', 'Nerudova', 50.0884, 14.4005, 0, 0],
];
if (!only04) {
  for (const [id, name, lat, lon, min, max] of PLACES) {
    const [x, z] = toLocal(lat, lon);
    const r = await page.evaluate(async ([x, z]) => {
      const g = window.game;
      g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.city.weather.force('clear', 999, true);
      g.player.spawn(x, z, 0);
      await new Promise((res) => { const f = () => (g.world.missingAround(x, z).missing === 0 ? res() : setTimeout(f, 200)); f(); });
      await g.waitSim(20);
      const P = g.parking, s = P.stats;
      // chodci uvnitř zaparkovaného auta (blíž než 0,8 m ke středu místa)
      const slots = [];
      for (const t of g.world.tilesNear(x, z, 300)) { const c = t.data.cars; if (c) for (let i = 0; i < c.length; i += 3) if (Math.hypot(c[i] - x, c[i + 1] - z) < 150) slots.push(c[i], c[i + 1]); }
      let inCar = 0; const inCarInfo = [];
      for (const q of g.city.peds['peds']) for (let i = 0; i < slots.length; i += 2) if (Math.hypot(q.x - slots[i], q.z - slots[i + 1]) < 0.8) {
        inCar++;
        inCarInfo.push(Object.fromEntries(Object.entries(q).filter(([, v]) => typeof v !== 'object').map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 100) / 100 : v])));
        break;
      }
      // první místo, které není uvolněné pro vozidlo hráče (to schválně kolizi nemá)
      let k = 0;
      while (k < slots.length && P.freed.has(`${Math.round(slots[k] * 10)},${Math.round(slots[k + 1] * 10)}`)) k += 2;
      const hit = k < slots.length ? g.collision.resolve(slots[k], slots[k + 1], 1.0, g.terrain.heightAt(slots[k], slots[k + 1])).hit : null;
      return { n60: P.countNear(x, z, 60), drawn: s.drawn, near: s.near, tris: s.tris, visible: P.mesh.visible, inCar, inCarInfo: inCarInfo.slice(0, 3), hit, slotVehicles: g.vehicles.vehicles.filter((v) => v.slot).length };
    }, [x, z]);
    console.log(`${name}: ${JSON.stringify(r)}`);
    check(r.n60 >= min && r.n60 <= max, `${name}: aut do 60 m ${r.n60} (${min}–${max})`);
    if (max > 0) {
      check(r.visible && r.drawn > 0 && r.tris < 25000, `${name}: kreslí se ${r.drawn} aut (${r.near} zblízka), ${Math.round(r.tris)} trojúhelníků`);
      check(r.hit === true, `${name}: zaparkované auto je překážka`);
      check(r.inCar <= 1, `${name}: chodců v autech ${r.inCar}`);
    }
    if (out) {
      await page.waitForTimeout(500 * T);
      await page.screenshot({ path: `${out}/${id}.jpg`, quality: 85 });
    }
  }
  const sv = await page.evaluate(() => window.game.vehicles.vehicles.filter((v) => v.slot).length);
  check(sv > 0, `vozidla k použití na místech podél ulic: ${sv}`);
  // vozidlo na místě podél ulice nestojí v kolizi a vyjede rovně (místo před ním je volné)
  const out2 = await page.evaluate(async () => {
    const g = window.game;
    g.parking.update(true);
    const vs = g.vehicles.vehicles.filter((v) => v.slot);
    let stuck = 0, blocked = 0;
    for (const v of vs) {
      const y = g.terrain.heightAt(v.pos.x, v.pos.z);
      // úsečky zaparkovaných aut blíž než polovina šířky vozidla = vozidlo stojí v cizím autě
      for (const [key, segs] of g.collision['tileSegs']) {
        if (!key.startsWith('park:')) continue;
        if (segs.some((q) => {
          const ex = q.bx - q.ax, ez = q.bz - q.az, l2 = ex * ex + ez * ez || 1;
          const t = Math.max(0, Math.min(1, ((v.pos.x - q.ax) * ex + (v.pos.z - q.az) * ez) / l2));
          return Math.hypot(q.ax + ex * t - v.pos.x, q.az + ez * t - v.pos.z) < 0.8;
        })) { stuck++; break; }
      }
      const fx = v.pos.x + Math.sin(v.heading) * 4, fz = v.pos.z + Math.cos(v.heading) * 4;
      if (g.collision.resolve(fx, fz, 0.9, y).hit) blocked++;
    }
    return { n: vs.length, stuck, blocked };
  });
  console.log(`vozidla na místech: ${JSON.stringify(out2)}`);
  check(out2.stuck === 0, `vozidlo na místě podél ulice nestojí v kolizi (${out2.stuck}/${out2.n})`);
  check(out2.blocked <= Math.ceil(out2.n * 0.2), `vozidlo vyjede rovně, blokovaných ${out2.blocked}/${out2.n}`);
}

// 04 · Pařížská od Jáchymovy: stejné stanoviště, azimut a oči jako v auditu III (#521).
await page.evaluate(async ([x, z]) => {
  const g = window.game, yaw = (180 - 340) * Math.PI / 180;
  g.time.setDate(2026, 12, 11); g.time.seconds = 12 * 3600; g.time.paused = true;
  g.city.weather.force('clear', 999, true);
  g.city.weather.snowCover = g.city.weather.wet = 0;
  g.player.spawn(x, z, yaw);
  g.player.avatar.root.visible = false;
  g.rig.yaw = yaw;
  g.rig.update = () => {
    const eye = g.terrain.heightAt(x, z) + 1.7;
    g.camera.position.set(x, eye, z);
    g.camera.lookAt(x + Math.sin(yaw) * 10, eye + Math.tan(5 * Math.PI / 180) * 10, z + Math.cos(yaw) * 10);
  };
  document.querySelectorAll('#hud, #minimap, .hud').forEach(e => { e.style.visibility = 'hidden'; });
  await g.waitSim(1);
}, toLocal(50.088750, 14.419778));
await page.waitForFunction(() => {
  const g = window.game, p = g.camera.position;
  return !g.world.missingAround(p.x, p.z).missing && !g.world.pendingApply && g.world.lodDone && !g.terrain.uploading && !g.detail.busy;
}, null, { timeout: 60000 * T });
if (out) await page.screenshot({ path: `${out}/04-parizska.jpg`, quality: 89 });
const view04 = await page.evaluate(async (carriage) => {
  const { parkedLook, slotKey } = await import('/src/vehicles/StreetParking.ts');
  const { BODY_SPECS } = await import('/src/vehicles/carSpecs.ts');
  const g = window.game, r = g.renderer, p = g.camera.position, ids = new Set([4353653, 4353797]);
  const tiles = g.world.tilesNear(p.x, p.z, 300);
  const roads = tiles.flatMap(t => t.data.roads).filter(w => ids.has(w.id));
  const cars = tiles.flatMap(t => Array.from(t.data.cars ?? []));
  let parallel = 0, oblique = 0, transverse = 0, lane = 0;
  const cross = [];
  for (let i = 0; i < cars.length; i += 3) {
    const [x, z, h] = cars.slice(i, i + 3);
    let best = 7, diff = NaN, width = 0;
    for (const w of roads) for (let k = 0; k + 3 < w.p.length; k += 2) {
      const dx = w.p[k + 2] - w.p[k], dz = w.p[k + 3] - w.p[k + 1];
      const l = Math.hypot(dx, dz) || 1, ax = x - w.p[k], az = z - w.p[k + 1];
      const s = (ax * dx + az * dz) / l;
      const d = Math.abs(ax * dz - az * dx) / l;
      if (s < 9 || s > l - 9 || d >= best) continue;
      best = d; width = w.w;
      diff = Math.abs((Math.sin(h) * dx + Math.cos(h) * dz) / l);
    }
    if (!Number.isFinite(diff)) continue;
    if (diff < 0.75) {
      const look = parkedLook(x, z), { length, width: carWidth } = BODY_SPECS[look.body];
      const reach = (length * Math.sqrt(1 - diff * diff) + carWidth * diff) / 2;
      if (best - reach < width / 2 - 0.001) lane++;
      if (diff < 0.15) {
        transverse++;
        cross.push({ x, z, h, length, carWidth, look, key: slotKey(x, z) });
      } else oblique++;
    } else parallel++;
  }
  const auto = r.shadowMap.autoUpdate, mesh = g.parking.mesh, fn = mesh.onBeforeRender, end = mesh.onAfterRender;
  let calls = 0, tris = 0, c0, t0;
  mesh.onBeforeRender = function (...a) { fn.apply(this, a); c0 = r.info.render.calls; t0 = r.info.render.triangles; };
  mesh.onAfterRender = function (...a) { end.apply(this, a); calls += r.info.render.calls - c0; tris += r.info.render.triangles - t0; };
  try {
    r.shadowMap.autoUpdate = false;
    r.render(g.scene, g.camera);
    const allCalls = r.info.render.calls, allTris = r.info.render.triangles;
    const rebuilt = roads.some(w => w.w === carriage);
    const driving = g.vehicles;
    const sources = [...new Set(roads.map(w => w.id))].map(id => g.world.manifest.parkingNoWalk?.[id]);
    const old = { x: g.player.pos.x, z: g.player.pos.z, h: g.player.heading };
    const neighborOf = s => cross.find(q => {
      const dx = q.x - s.x, dz = q.z - s.z;
      const d = Math.hypot(dx, dz);
      return d > 2 && d < 4.6 && Math.abs(dx * Math.sin(s.h) + dz * Math.cos(s.h)) < 0.5;
    });
    const spot = cross.find(s => neighborOf(s) && !g.parking.freed.has(s.key) && driving.parkSpots.some(v => v.slot === s.key));
    let low = false, high = false, vehicle = false, freed = false, neighbor = false;
    if (spot && rebuilt) {
      const { x, z, h, key } = spot, ground = g.terrain.heightAt(x, z);
      const ray = (y, dx, dz, d) => g.collision.rayDistance(x, z, x + dx * d, z + dz * d, ground + y);
      const fx = Math.sin(h), fz = Math.cos(h), l = spot.length / 2, w = spot.carWidth / 2;
      low = Math.abs(ray(0.5, fx, fz, l + 0.2) - l) < 0.02 && Math.abs(ray(0.5, fz, -fx, w + 0.2) - w) < 0.02;
      high = ray(1.0, fx, fz, l + 0.2) > l + 0.1;
      // Vyber při skutečném streamování jen jeden doložený slot; pravděpodobnost výběru jinak závisí na okolí.
      const prev = driving.parkSpots;
      try {
        for (const v of [...driving.vehicles]) if (!v.persistent) driving.removeVehicle(v);
        driving.parkSpots = [prev.find(v => v.slot === key)];
        g.player.spawn(x + 75, z, 0);
        driving.streamParked();
        const v = driving.vehicles.find(v => v.slot === key);
        vehicle = !!v && Math.abs(v.heading - h) < 1e-6 && v.carSpec.body === spot.look.body && '#' + v.paint.getHexString() === spot.look.color;
        g.parking.update(true);
        freed = g.parking.freed.has(key) && ray(0.5, fx, fz, l + 0.2) > l + 0.1;
        neighbor = !g.parking.freed.has(neighborOf(spot).key);
      } finally {
        driving.parkSpots = prev;
        g.player.spawn(old.x, old.z, old.h);
      }
    }
    const pedsInCross = g.city.peds.peds.filter(ped => cross.some(s => {
      const dx = ped.x - s.x, dz = ped.z - s.z, fx = Math.sin(s.h), fz = Math.cos(s.h);
      return Math.abs(dx * fx + dz * fz) < s.length / 2 && Math.abs(dx * fz - dz * fx) < s.carWidth / 2;
    })).length;
    return { roads: new Set(roads.map(w => w.id)).size, rebuilt, parallel, oblique, transverse, lane,
      calls, tris, allCalls, allTris,
      sources, pedsInCross, low, high, vehicle, freed, neighbor };
  } finally {
    r.shadowMap.autoUpdate = auto; mesh.onBeforeRender = fn; mesh.onAfterRender = end;
  }
}, PARIZSKA_CARRIAGE);
console.log('04-parizska:', JSON.stringify(view04));
check(view04.roads === 2 && view04.calls === 1, '04: obě cesty a jedna dávka zaparkovaných vozů');
if (expected === 'oriented' || (expected == null && view04.rebuilt)) {
  check(view04.transverse > 0 && view04.oblique > 0, '04: na Pařížské jsou příčná i šikmá stání');
  check(view04.lane === 0, '04: příčná a šikmá auta zůstávají mimo jízdní pás');
  check(view04.sources.every(m => m === 3) && view04.pedsInCross === 0, '04: chodníky nejsou odvozené z osy; chodci mimo příčná auta');
  check(view04.low && view04.high, '04: příčná karoserie má správně otočenou nízkou kolizi');
  check(view04.vehicle && view04.freed, '04: vozidlo k použití přebírá úhel a vzhled, statická kolize mizí');
  check(view04.neighbor, '04: sousední příčné auto zůstalo na místě');
} else if (expected === 'legacy') {
  check(view04.transverse + view04.oblique === 0, '04: původní stání jsou podélná');
}
check(!errs.length, errs.length ? `chyby v konzoli: ${errs.slice(0, 5).join(' | ')}` : 'bez chyb v konzoli');
await b.close();
process.exit(failed ? 1 : 0);
