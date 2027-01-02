// Mobiliář z OSM (#213): lavičky v parku na Karlově náměstí, na Staroměstském a Václavském náměstí, zahrádky kaváren
// v sezóně;
// kusy se kreslí jednou geometrií (1 draw call), lavička je pevná překážka a z výšky se mobiliář nekreslí;
// přístřešek zastávky na Karlově náměstí: sklo, otevřená přední strana, zadní stěna je překážka.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/furniture.mjs [--out=adresář] (snímky míst)
//          PW_SWIFTSHADER=1 → softwarové WebGL (cloud)
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { toLocal, toLatLon } from '../../tools/lib/proj.mjs';
import { FURN_KINDS } from '../../src/data/worldCodec.mjs';
import { launchBrowser, soft } from '../lib/browser.mjs';

const T = soft ? 4 : 1;
const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6);
if (out) mkdirSync(out, { recursive: true });
const b = await launchBrowser({ longRun: true });
const page = await b.newPage({ viewport: { width: 960, height: 540 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✔' : '✘'} ${msg}`); if (!ok) failed = true; };
await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5173/').href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
await startGame(page);
await page.waitForTimeout(1500 * T);

// [název, šířka, délka, druh, nejméně kusů do 60 m]
const PLACES = [
  ['karlovo', 'Karlovo nám. (park)', 50.0755, 14.4195, 'bench', 15],
  ['staromestske', 'Staroměstské nám.', 50.08745, 14.42095, 'bench', 15],
  ['vaclavske', 'Václavské nám.', 50.0815, 14.4270, 'bench', 2],
];
for (const [id, name, lat, lon, kind, min] of PLACES) {
  const [x, z] = toLocal(lat, lon);
  const r = await page.evaluate(async ([x, z]) => {
    const g = window.game;
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.city.weather.force('clear', 999, true);
    g.player.spawn(x, z, 0);
    await new Promise((res) => { const f = () => (g.world.missingAround(x, z).missing === 0 ? res() : setTimeout(f, 200)); f(); });
    await g.waitSim(2);
    const f = g.furniture;
    return { near: f.near(x, z, 60), drawn: f.stats.drawn, tris: f.stats.tris, visible: f.mesh.visible };
  }, [x, z]);
  console.log(`${name}: ${JSON.stringify(r)}`);
  check((r.near[kind] ?? 0) >= min, `${name}: ${kind} do 60 m ${r.near[kind] ?? 0} (nejméně ${min})`);
  check(r.visible && r.drawn > 0 && r.tris < 15000, `${name}: kreslí se ${r.drawn} kusů, ${Math.round(r.tris)} trojúhelníků`);
  if (out) {
    await page.evaluate(() => { const g = window.game; g.rig.snap?.(); });
    await page.waitForTimeout(500 * T);
    await page.screenshot({ path: `${out}/${id}.jpg`, quality: 85 });
  }
}

// lavička je překážka: bod uprostřed lavičky se z kolize vytlačí
const hit = await page.evaluate(() => {
  const g = window.game, p = g.player.pos;
  let best = null;
  for (const t of g.world.tilesNear(p.x, p.z, 300)) {
    const f = t.data.furn;
    if (f) for (let i = 0; i < f.length; i += 4) if (f[i + 2] === 0) { const d = Math.hypot(f[i] - p.x, f[i + 1] - p.z); if (!best || d < best.d) best = { x: f[i], z: f[i + 1], d }; }
  }
  if (!best) return null;
  const y = g.terrain.heightAt(best.x, best.z);
  return g.collision.resolve(best.x, best.z, 0.4, y).hit;
});
check(hit === true, `lavička je překážka (${hit})`);

// přístřešek zastávky (tramvaj Karlovo náměstí): kreslí se i se sklem, vejde se do něj zepředu, zadní stěna drží
{
  const [x, z] = toLocal(50.0753, 14.41915);
  const r = await page.evaluate(async ([x, z, S]) => {
    const g = window.game;
    let best = null;
    for (const t of g.world.tilesNear(x, z, 300)) {
      const f = t.data.furn;
      if (f) for (let i = 0; i < f.length; i += 4) if (f[i + 2] === S) { const d = Math.hypot(f[i] - x, f[i + 1] - z); if (!best || d < best.d) best = { x: f[i], z: f[i + 1], h: f[i + 3], d }; }
    }
    if (!best) return null;
    const fx = Math.sin(best.h), fz = Math.cos(best.h);
    // hráč šikmo před přístřeškem (2,5 m před ním a 7 m stranou podél zastávky), čelem k němu
    const px = best.x + fx * 2.5 + Math.cos(best.h) * 7, pz = best.z + fz * 2.5 - Math.sin(best.h) * 7;
    g.player.spawn(px, pz, Math.atan2(best.x - px, best.z - pz));
    await new Promise((res) => { const f = () => (g.world.missingAround(best.x, best.z).missing === 0 ? res() : setTimeout(f, 200)); f(); });
    await g.waitSim(2);
    g.rig.snap?.();
    g.furniture.update(true);
    const y = g.terrain.heightAt(best.x, best.z), col = g.collision;
    return {
      d: Math.round(best.d), near: g.furniture.near(best.x, best.z, 30).shelter ?? 0, glass: g.furniture.glass.visible, glassTris: g.furniture.stats.glassTris,
      inside: col.resolve(best.x + fx * 0.2, best.z + fz * 0.2, 0.3, y).hit, back: col.resolve(best.x - fx * 0.75, best.z - fz * 0.75, 0.3, y).hit,
    };
  }, [x, z, FURN_KINDS.indexOf('shelter')]);
  console.log(`přístřešek: ${JSON.stringify(r)}`);
  check(!!r && r.d < 40 && r.near >= 2, `přístřešky u zastávky Karlovo náměstí: ${r?.near}`);
  check(!!r && r.glass && r.glassTris > 0, `sklo přístřešku se kreslí (${r?.glassTris} trojúhelníků)`);
  check(!!r && r.inside === false && r.back === true, `do přístřešku se vejde zepředu, zadní stěna je překážka (${r?.inside}, ${r?.back})`);
  if (out) {
    await page.waitForTimeout(800 * T);
    await page.screenshot({ path: `${out}/zastavka.jpg`, quality: 85 });
  }
}

// zahrádky kaváren (#213): v červnu stolky, slunečníky a truhlíky u podniků, v prosinci nic (ani kolize)
const GARDENS = [
  ['zahradky-staromestske', 'Staroměstské nám.', 50.0875, 14.4213, 10],
  ['zahradky-kampa', 'Kampa', 50.0845, 14.4075, 10],
  ['zahradky-manesova', 'Mánesova', 50.0778, 14.4405, 5],
  ['zahradky-jiriho', 'Jiřího z Poděbrad', 50.0778, 14.4499, 10],
];
for (const [id, name, lat, lon, min] of GARDENS) {
  const [x, z] = toLocal(lat, lon);
  const r = await page.evaluate(async ([x, z]) => {
    const g = window.game, f = g.furniture;
    g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.city.weather.force('clear', 999, true);
    g.player.spawn(x, z, 0);
    await new Promise((res) => { const w = () => (g.world.missingAround(x, z).missing === 0 ? res() : setTimeout(w, 200)); w(); });
    await g.waitSim(1);
    const near = f.near(x, z, 250), summer = f.stats.gardens;
    // nejbližší stolek: překážka v létě (kolize je obrys půdorysu, hloubka stolku se židlemi 0,72 m), v zimě se kolize
    // zahrádek odebere (bod může mít i jinou překážku, proto počet klíčů `garden:`)
    // `garden:river-beach` jsou celoroční překážky Žlutých lázní (kreslí se i v zimě), ne zahrádka
    const gardenKeys = () => [...g.collision.tileSegs.keys()].filter((k) => k.startsWith('garden:') && k !== 'garden:river-beach').length;
    let best = null;
    for (const t of g.world.tilesNear(x, z, 300)) {
      const a = t.data.furn;
      if (a) for (let i = 0; i < a.length; i += 4) if (a[i + 2] === 9) { const d = Math.hypot(a[i] - x, a[i + 1] - z); if (!best || d < best.d) best = { x: a[i], z: a[i + 1], h: a[i + 3], d }; }
    }
    const y = best ? g.terrain.heightAt(best.x, best.z) : 0;
    const hitSummer = best ? g.collision.resolve(best.x, best.z, 0.5, y).hit : null, keysSummer = gardenKeys();
    g.time.setDate(2026, 12, 9);
    await g.waitSim(0.5);
    const winter = f.stats.gardens, keysWinter = gardenKeys();
    g.time.setDate(2026, 6, 15);
    await g.waitSim(0.5);
    return { tables: near.cafe_table ?? 0, parasols: near.parasol ?? 0, summer, winter, hitSummer, keysSummer, keysWinter, best };
  }, [x, z]);
  console.log(`${name}: ${JSON.stringify({ ...r, best: undefined })}`);
  check(r.tables >= min, `${name}: stolků zahrádek do 250 m ${r.tables} (nejméně ${min}), slunečníků ${r.parasols}`);
  check(r.summer > 0 && r.winter === 0, `${name}: zahrádky se kreslí v červnu (${r.summer}), v prosinci ne (${r.winter})`);
  check(r.hitSummer === true && r.keysSummer > 0 && r.keysWinter === 0, `${name}: stolek je překážka jen v sezóně (${r.hitSummer}, dlaždic s kolizí zahrádek ${r.keysSummer} / ${r.keysWinter})`);
  if (out && r.best) {
    // záběr podél fasády: 11 m od stolku po ulici, metr a půl od něj ke vozovce (strana bez domu), bez HUD a postavy
    const v = await page.evaluate(async (b) => {
      const g = window.game, ax = Math.sin(b.h), az = Math.cos(b.h), y = g.terrain.heightAt(b.x, b.z) + 1;
      const road = g.collision.inside(b.x + az * 3, b.z - ax * 3, y) ? -1 : 1;
      let px = 0, pz = 0;
      for (const s of [1, -1]) {
        px = b.x + ax * 11 * s + az * 1.5 * road; pz = b.z + az * 11 * s - ax * 1.5 * road;
        if (!g.collision.inside(px, pz, g.terrain.heightAt(px, pz) + 1)) break;
      }
      const yaw = Math.atan2(b.x - px, b.z - pz);
      g.player.spawn(px, pz, yaw); g.rig.yaw = yaw; g.rig.pitch = 0.05;
      g.rig.targetDistance = 0.08; g.rig.distance = 0.08; g.rig.target.copy(g.player.pos); g.rig.snap();
      g.player.avatar.root.visible = false;
      document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; });
      await g.waitSim(1.5);
      return { px, pz };
    }, r.best);
    await page.screenshot({ path: `${out}/${id}.jpg`, quality: 85 });
    await page.evaluate(() => { window.game.player.avatar.root.visible = true; document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = ''; }); });
    const r6 = (q) => Math.round(q * 1e6) / 1e6, a = toLatLon(v.px, v.pz), t = toLatLon(r.best.x, r.best.z);
    console.log(`  záběr: ['${id}', ${r6(a[0])}, ${r6(a[1])}, ${r6(t[0])}, ${r6(t[1])}, 0.05, 0.08],`);
  }
}

// z výšky se nekreslí
const high = await page.evaluate(async () => {
  const g = window.game, p = g.player.pos;
  g.camera.position.set(p.x, g.terrain.heightAt(p.x, p.z) + 200, p.z);
  g.furniture.update(true);
  return g.furniture.mesh.visible;
});
check(high === false, 'z výšky 200 m se mobiliář nekreslí');
check(!errs.length, errs.length ? `chyby v konzoli: ${errs.slice(0, 5).join(' | ')}` : 'bez chyb v konzoli');
await b.close();
process.exit(failed ? 1 : 0);
