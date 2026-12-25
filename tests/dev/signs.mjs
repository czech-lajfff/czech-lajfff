// Svislé dopravní značky a chodecké semafory ze silničního grafu (#213): počty druhů v okolí míst, doba výpočtu
// dlaždice, jedna geometrie, sloupek je překážka, chodecký semafor svítí podle fáze, z výšky se nekreslí.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/signs.mjs [--out=adresář] (snímky značek)
//          PW_SWIFTSHADER=1 → softwarové WebGL (cloud)
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { toLocal, toLatLon } from '../../tools/lib/proj.mjs';
import { launchBrowser, soft } from '../lib/browser.mjs';

const T = soft ? 4 : 1;
const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6);
if (out) mkdirSync(out, { recursive: true });
const b = await launchBrowser({ longRun: true });
const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✔' : '✘'} ${msg}`); if (!ok) failed = true; };
await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5173/').href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
await startGame(page);
await page.waitForTimeout(1500 * T);
await page.evaluate(() => { const g = window.game; g.hud.notify = () => {}; document.querySelectorAll('#hud, #minimap, .hud').forEach((e) => { e.style.visibility = 'hidden'; }); });
await page.waitForFunction(() => !!window.game.roads.graph, null, { timeout: 120000 * T });

/** hráč na místo, počkat na dlaždice a výpočet značek všech načtených dlaždic */
const goTo = (x, z) => page.evaluate(async ([x, z]) => {
  const g = window.game;
  g.time.setDate(2026, 6, 15); g.time.seconds = 13 * 3600; g.city.weather.force('clear', 999, true);
  g.player.spawn(x, z, 0);
  await new Promise((res) => { const f = () => (g.world.missingAround(x, z).missing === 0 ? res() : setTimeout(f, 200)); f(); });
  await new Promise((res) => { const f = () => (g.signs.queue.length === 0 ? res() : setTimeout(f, 100)); f(); });
  await g.waitSim(1);
}, [x, z]);

// [id, název, šířka, délka, poloměr, nejméně kusů podle druhu]
const PLACES = [
  ['karlovo', 'Karlovo nám.', 50.0752, 14.4189, 200, { pedSignal: 4, crossing: 1 }],
  ['vinohrady', 'Vinohrady (Mánesova, Slezská)', 50.0768, 14.4400, 300, { crossing: 2, giveWay: 2, oneWay: 1, noEntry: 1 }],
  ['delnicka', 'Dělnická', 50.1032, 14.4485, 300, { crossing: 1, giveWay: 1 }],
];
for (const [id, name, lat, lon, r, min] of PLACES) {
  const [x, z] = toLocal(lat, lon);
  await goTo(x, z);
  const res = await page.evaluate(([x, z, r]) => {
    const s = window.game.signs, by = {};
    for (const q of s.near(x, z, r)) by[q.kind] = (by[q.kind] ?? 0) + 1;
    return { by, drawn: s.stats.drawn, tris: Math.round(s.stats.tris), visible: window.game.furniture.mesh.visible, peds: window.game.roads.traffic.view.pedSignalCount };
  }, [x, z, r]);
  console.log(`${name}: ${JSON.stringify(res)}`);
  for (const [k, n] of Object.entries(min)) check((res.by[k] ?? 0) >= n, `${name}: ${k} do ${r} m ${res.by[k] ?? 0} (nejméně ${n})`);
  check(res.visible && res.drawn > 0 && res.tris < 20000, `${name}: kreslí se ${res.drawn} značek, ${res.tris} trojúhelníků`);
  if (out) {
    // snímky: nejbližší značka každého druhu z pohledu chodce 9 m před lícem
    const kinds = Object.keys(min);
    for (const kind of kinds) {
      const ok = await page.evaluate(async ([x, z, kind]) => {
        const g = window.game, list = g.signs.near(x, z, 300).filter((q) => q.kind === kind);
        if (!list.length) return null;
        list.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
        const q = list[0], fx = Math.sin(q.h), fz = Math.cos(q.h);
        // stranou o 2 m, ať se díváme šikmo jako řidič
        const px = q.x + fx * 9 - fz * 2, pz = q.z + fz * 9 + fx * 2, yaw = Math.atan2(q.x - px, q.z - pz);
        g.player.spawn(px, pz, yaw); g.rig.yaw = yaw; g.rig.pitch = 0.08;
        g.rig.targetDistance = 0.08; g.rig.distance = 0.08; g.rig.target.copy(g.player.pos); g.rig.snap();
        g.player.avatar.root.visible = false;
        await g.waitSim(1.5);
        return { px, pz, tx: q.x, tz: q.z };
      }, [x, z, kind]);
      if (!ok) continue;
      await page.screenshot({ path: `${out}/${id}-${kind}.jpg`, type: 'jpeg', quality: 88 });
      // záběr pro srovnávací snímky (street-shots.mjs): [název, odkud, kam, pitch, vzdálenost]
      const r6 = (v) => Math.round(v * 1e6) / 1e6, a = toLatLon(ok.px, ok.pz), t = toLatLon(ok.tx, ok.tz);
      console.log(`  záběr: ['${id}-${kind}', ${r6(a[0])}, ${r6(a[1])}, ${r6(t[0])}, ${r6(t[1])}, 0.08, 0.08],`);
    }
  }
}

// doba výpočtu dílu dlaždice (125 m, na hlavním vlákně po jednom za snímek)
const ms = await page.evaluate(() => {
  const g = window.game, s = g.signs, times = [];
  for (const k of g.world.tiles.keys()) for (let p = 0; p < 16; p++) { const t0 = performance.now(); s.signsOfTile(k, p); times.push(performance.now() - t0); }
  times.sort((a, b) => a - b);
  return { n: times.length, median: times[times.length >> 1], max: times[times.length - 1], total: s.stats.total, byKind: s.stats.byKind };
});
console.log(`výpočet dílu dlaždice: ${JSON.stringify(ms)}`);
check(ms.max < (soft ? 12 : 2), `výpočet značek dílu dlaždice nejvýš ${ms.max.toFixed(1)} ms (medián ${ms.median.toFixed(1)} ms)`);

// sloupek je překážka
const hit = await page.evaluate(() => {
  const g = window.game, p = g.player.pos, list = g.signs.near(p.x, p.z, 300);
  if (!list.length) return null;
  const q = list[0];
  return g.collision.resolve(q.x + 0.05, q.z, 0.3, q.y).hit;
});
check(hit === true, `sloupek značky je překážka (${hit})`);

// chodecký semafor: zelená pro chodce právě když auta na přecházené silnici stojí
const ped = await page.evaluate(() => {
  const tr = window.game.roads.traffic;
  let agree = 0, n = 0;
  for (let t = 0; t < 88; t += 1.7) {
    tr.t = t;
    for (const c of tr.crossings.list) {
      if (c.ctrl < 0) continue;
      const green = tr.pedGreen(c.ctrl, c.group);
      const stop = tr.colorOf({ ctrl: c.ctrl, group: c.group });
      n++;
      if (!green || stop === 'red') agree++;
    }
  }
  return { agree, n };
});
check(ped.n > 0 && ped.agree === ped.n, `chodci mají zelenou jen při červené pro auta (${ped.agree}/${ped.n})`);

// z výšky se nekreslí
const high = await page.evaluate(() => {
  const g = window.game, p = g.player.pos;
  g.camera.position.set(p.x, g.terrain.heightAt(p.x, p.z) + 200, p.z);
  g.furniture.update(true);
  return g.furniture.mesh.visible;
});
check(high === false, 'z výšky 200 m se značky nekreslí');
check(!errs.length, errs.length ? `chyby v konzoli: ${errs.slice(0, 5).join(' | ')}` : 'bez chyb v konzoli');
await b.close();
process.exit(failed ? 1 : 0);
