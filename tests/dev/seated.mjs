// Sedící lidé (#213, část #202): v červnu v poledne u stolků zahrádek a na lavičkách, každý na místě k sezení
// (do 0,8 m od stolku nebo lavičky z OSM), stropy postav (LOD0 ≤ 24, trojúhelníky postav ≤ 45k) platí; v prosinci
// u zahrádek nikdo, v dešti zahrádky prázdné; z výšky nikdo. Na obrubě záhonu u Husova pomníku v červnu odpoledne
// sedí lidé, v prosinci nikdo.
// Použití: GAME_URL=http://localhost:5174/ node tests/dev/seated.mjs; PW_SWIFTSHADER=1 → softwarové WebGL (cloud)
import { startGame } from '../lib/start-game.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import { FURN_KINDS } from '../../src/data/worldCodec.mjs';
import { launchBrowser, soft } from '../lib/browser.mjs';

const T = soft ? 4 : 1;
const b = await launchBrowser({ longRun: true });
const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? '✔' : '✘'} ${msg}`); if (!ok) failed = true; };
await page.goto(new URL('?quality=medium', process.env.GAME_URL ?? 'http://localhost:5173/').href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 * T });
await startGame(page);
await page.waitForTimeout(1500 * T);
// trojúhelníky postav v hlavním průchodu (jako tests/e2e/budget.mjs)
await page.evaluate(() => {
  const g = window.game, P = (window.__seat = { tris: 0 });
  const pm = g.people.mesh, before = pm.onBeforeRender, after = pm.onAfterRender;
  let t0 = 0;
  pm.onBeforeRender = function (...a) { before.apply(this, a); t0 = g.renderer.info.render.triangles; };
  pm.onAfterRender = function (...a) { after.apply(this, a); P.tris = Math.max(P.tris, g.renderer.info.render.triangles - t0); };
});

const KIND = { cafe: FURN_KINDS.indexOf('cafe_table'), bench: FURN_KINDS.indexOf('bench') };
/** přesun, počasí a datum; vrátí sedící podle druhu mobiliáře, nejdál od místa k sezení, stropy postav */
const visit = (lat, lon, date, hour, weather) => page.evaluate(async ([x, z, date, hour, weather, KIND]) => {
  const g = window.game;
  g.time.setDate(...date); g.time.seconds = hour * 3600;
  g.city.weather.force(weather, 999, true);
  // daleko a zpět: obsazení se přepočítá i u hráče (po skoku)
  g.player.spawn(x + 2000, z, 0); await g.waitSim(1);
  g.player.spawn(x, z, 0);
  await new Promise((res) => { const f = () => (g.world.missingAround(x, z).missing === 0 ? res() : setTimeout(f, 200)); f(); });
  await g.waitSim(3);
  const pieces = [];
  for (const t of g.world.tilesNear(x, z, 200)) {
    const a = t.data.furn;
    if (a) for (let i = 0; i < a.length; i += 4) if (a[i + 2] === KIND.cafe || a[i + 2] === KIND.bench) pieces.push([a[i], a[i + 1], a[i + 2]]);
  }
  let cafe = 0, bench = 0, worst = 0;
  for (const p of g.seated.list) {
    if (Math.hypot(p.x + 12.52, p.z + 25.15) < 17) continue; // obruba záhonu u Husova pomníku (zvlášť níž)
    let best = Infinity, kind = -1;
    for (const q of pieces) { const d = Math.hypot(q[0] - p.x, q[1] - p.z); if (d < best) { best = d; kind = q[2]; } }
    worst = Math.max(worst, best);
    if (kind === KIND.cafe) cafe++; else bench++;
  }
  window.__seat.tris = 0;
  for (let k = 0; k < 3; k++) await new Promise((r) => requestAnimationFrame(r));
  const s = g.people.slots;
  let lod0 = 0;
  for (let j = 0; j < s.n; j++) if (s.visible[j] && s.lod[j] === 0) lod0++;
  return { seated: g.seated.count, cafe, bench, worst: Math.round(worst * 100) / 100, lod0, tris: window.__seat.tris };
}, [...toLocal(lat, lon), date, hour, weather, KIND]);

const JUNE = [2026, 6, 15], DEC = [2026, 12, 10];
const PLACES = [
  ['Staroměstské nám. (sever)', 50.0882, 14.4216, 'cafe'],
  ['Mánesova', 50.0772, 14.4401, 'cafe'],
  ['Karlovo nám. (park)', 50.0755, 14.4195, 'bench'],
];
for (const [name, lat, lon, kind] of PLACES) {
  const r = await visit(lat, lon, JUNE, 13, 'clear');
  console.log(`${name}, červen 13 h: ${JSON.stringify(r)}`);
  check(r[kind] >= 3, `${name}: v červnu v poledne sedí ${r.seated} (u stolků ${r.cafe}, na lavičkách ${r.bench})`);
  check(r.worst < 0.8, `${name}: každý sedí na místě (nejdál ${r.worst} m od stolku nebo lavičky)`);
  check(r.lod0 <= 24 && r.tris <= 45000, `${name}: postavy LOD0 ${r.lod0} ≤ 24, ${r.tris} trojúhelníků ≤ 45k`);
}
{
  const r = await visit(50.0772, 14.4401, DEC, 13, 'clear');
  console.log(`Mánesova, prosinec: ${JSON.stringify(r)}`);
  check(r.cafe === 0, `v prosinci u zahrádek nikdo (${r.cafe})`);
  const w = await visit(50.0772, 14.4401, JUNE, 13, 'rain');
  console.log(`Mánesova, déšť: ${JSON.stringify(w)}`);
  check(w.cafe <= 1, `v dešti zahrádky prázdné (${w.cafe})`);
  const n = await visit(50.0755, 14.4195, JUNE, 3, 'clear');
  console.log(`Karlovo nám. ve 3 h: ${JSON.stringify(n)}`);
  check(n.bench <= 3, `v noci na lavičkách skoro nikdo (${n.bench})`);
}
// obruba záhonu kolem Husova pomníku (src/city/stepSeats.ts): v červnu odpoledne tam lidé sedí, v prosinci ne
const steps = (date, hour) => page.evaluate(async ([date, hour]) => {
  const g = window.game, cx = -12.52, cz = -25.15;
  g.time.setDate(...date); g.time.seconds = hour * 3600;
  g.city.weather.force('clear', 999, true);
  g.player.spawn(cx + 2000, cz, 0); await g.waitSim(1);
  g.player.spawn(cx + 6, cz + 20, 0);
  await new Promise((res) => { const f = () => (g.world.missingAround(cx, cz).missing === 0 ? res() : setTimeout(f, 200)); f(); });
  await g.waitSim(3);
  return { onSteps: g.seated.atMonuments, seated: g.seated.count, temp: Math.round(g.peds.dress?.temp ?? NaN) };
}, [date, hour]);
{
  const r = await steps(JUNE, 16.5);
  console.log(`Husův pomník, červen 16.30: ${JSON.stringify(r)}`);
  check(r.onSteps >= 4, `na obrubě záhonu u Husova pomníku sedí v červnu odpoledne ${r.onSteps} lidí (${r.temp} °C)`);
  const d = await steps(DEC, 16.5);
  console.log(`Husův pomník, prosinec: ${JSON.stringify(d)}`);
  check(d.onSteps === 0, `v prosinci u Husova pomníku nikdo (${d.onSteps})`);
}
// zima a noc na místě, bez odchodu: kdo tu seděl v létě, nesmí zůstat ve sněhu (snímky do SEAT_SHOTS)
{
  await visit(50.0755, 14.4195, JUNE, 15, 'clear');
  const look = () => page.evaluate(() => {
    const g = window.game, P = g.player.pos, near = [];
    for (const t of g.world.tilesNear(P.x, P.z, 200)) for (let a = t.data.furn, i = 0; a && i < a.length; i += 4) if (a[i + 2] === window.__bench) near.push([a[i], a[i + 1], a[i + 3]]);
    near.sort((p, q) => Math.hypot(p[0] - P.x, p[1] - P.z) - Math.hypot(q[0] - P.x, q[1] - P.z));
    const [x, z, h] = near[0], y = g.terrain.heightAt(x, z), fx = Math.sin(h), fz = Math.cos(h);
    g.rig.update = () => { g.camera.position.set(x + fx * 5 - fz * 7, y + 1.8, z + fz * 5 + fx * 7); g.camera.lookAt(x + fz * 6, y + 0.7, z - fx * 6); };
  });
  await page.evaluate((k) => { window.__bench = k; }, KIND.bench); await look();
  const stay = (date, hour, weather) => page.evaluate(async ([date, hour, weather]) => {
    const g = window.game; g.time.setDate(...date); g.time.seconds = hour * 3600; g.city.weather.force(weather, 999, true);
    await g.waitSim(4); return { seated: g.seated.count, temp: Math.round(g.peds.dress.temp), snow: +g.city.weather.snowCover.toFixed(2) };
  }, [date, hour, weather]);
  const shot = (name) => process.env.SEAT_SHOTS ? page.screenshot({ path: `${process.env.SEAT_SHOTS}/${name}.png` }) : null;
  const day = await stay(JUNE, 15, 'clear'); await shot('lavicky-leto');
  const snow = await stay([2026, 12, 23], 14, 'snow'); await shot('lavicky-snih');
  const night = await stay(JUNE, 23.5, 'clear'); await shot('lavicky-noc');
  console.log(`Karlovo nám. bez odchodu: ${JSON.stringify({ day, snow, night })}`);
  check(day.seated >= 5, `v červnu odpoledne sedí ${day.seated}`);
  check(snow.seated <= 1, `ve sněhu nanejvýš jeden (${snow.seated}, ${snow.temp} °C)`);
  check(night.seated <= 2, `po 23. hodině skoro nikdo (${night.seated})`);
}
const high = await page.evaluate(async () => {
  const g = window.game, p = g.player.pos;
  g.camera.position.set(p.x, p.y + 200, p.z);
  g.seated.update(0.1, g.camera);
  return g.seated.count;
});
check(high === 0, `z výšky 200 m nikdo (${high})`);
check(!errs.length, errs.length ? `chyby v konzoli: ${errs.slice(0, 5).join(' | ')}` : 'bez chyb v konzoli');
await b.close();
process.exit(failed ? 1 : 0);
