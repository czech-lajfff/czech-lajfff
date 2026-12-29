// Fyzika objektů (Rapier): líné načtení wasm, sražení bedny autem, odstrčení popelnice hráčem.
// Použití: GAME_URL=http://localhost:5177/ node tests/dev/props.mjs [--shots=test-results]
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser } from '../lib/browser.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const shots = (process.argv.find((a) => a.startsWith('--shots=')) ?? '').slice(8);
const b = await launchBrowser();
const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
const chunks = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('response', (r) => { if (/rapier/i.test(r.url())) chunks.push(r.url().split('/').pop()); });
await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
const beforeStart = [...chunks];
await startGame(page);
await page.evaluate(() => { const g = window.game; g.time.seconds = 12 * 3600; g.economy.money = 100000; });
await page.waitForTimeout(1500);
const info = await page.evaluate(() => {
  const g = window.game, ph = g.physics;
  const kinds = {};
  for (const p of ph.props) kinds[p.kind] = (kinds[p.kind] ?? 0) + 1;
  return { total: ph.props.length, kinds, ready: ph.ready };
});
console.log('objekty v načtených dlaždicích:', JSON.stringify(info), 'rapier před startem:', beforeStart.length ? beforeStart : 'nenačten');

// bedna nebo balík s volným rozjezdem: auto 30 m před ním ve směru osy silnice
const setup = await page.evaluate(() => {
  const g = window.game, col = g.collision;
  const boxes = g.physics.props.filter((p) => p.kind === 'crate' || p.kind === 'parcel');
  for (const c of boxes) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
      const sx = c.x + Math.sin(a) * 30, sz = c.z + Math.cos(a) * 30;
      let free = true;
      for (let s = 0; s <= 30 && free; s += 1.5) {
        const x = sx - Math.sin(a) * s, z = sz - Math.cos(a) * s;
        if (col.resolve(x, z, 1.3, col.groundAt(x, z, 1e9).y + 0.3, 1.5).hit || col.groundAt(x, z, 1e9).water) free = false;
        if (Math.abs(col.groundAt(x, z, 1e9).y - col.groundAt(c.x, c.z, 1e9).y) > 3) free = false;
      }
      if (!free) continue;
      return { box: { x: c.x, z: c.z }, start: { x: sx, z: sz }, heading: a + Math.PI };
    }
  }
  return null;
});
if (!setup) { console.log('CHYBA: žádná bedna s volným rozjezdem'); process.exit(1); }
await page.evaluate((s) => {
  const g = window.game;
  g.player.spawn(s.start.x, s.start.z, s.heading);
  window.__box = g.physics.props.find((p) => (p.kind === 'crate' || p.kind === 'parcel') && Math.hypot(p.x - s.box.x, p.z - s.box.z) < 0.01);
  window.__box0 = window.__box.pos.clone();
}, setup);
// auto na místo startu a jízda na bednu
await page.evaluate((s) => {
  const g = window.game;
  const VehicleCtor = g.vehicles.vehicles.find((v) => v.kind === 'car' || v.kind === 'taxi').constructor;
  const car = new VehicleCtor('car', s.start.x, s.start.z, s.heading, '#c0392b');
  g.vehicles.addVehicle(car);
  g.vehicles.enter(car);
}, setup);
// Rapier se načte až u objektů (ve vozidle do 45 m)
await page.waitForFunction(() => window.game.physics.ready, null, { timeout: 30000 });
const load = await page.evaluate(() => ({ ms: Math.round(window.game.physics.stats.loadMs) }));
console.log('Rapier načten za', load.ms, 'ms, chunky:', chunks.join(', '));
await page.keyboard.down('KeyW');
// simulovaný čas: v softwarovém kreslení běží hra pomaleji než hodiny a auto by k bedně nedojelo
await waitForSim(page, 5, Math.max(30_000, (5) * 6000));
await page.keyboard.up('KeyW');
await page.keyboard.down('Space');
await waitForSim(page, 1, Math.max(30_000, (1) * 6000));
if (shots) await page.screenshot({ path: `${shots}/props-boxes.png` });
await page.keyboard.up('Space');
const res = await page.evaluate(() => {
  const g = window.game, c = window.__box;
  const moved = c.pos.distanceTo(window.__box0);
  // odklon od svislice; samotné natočení kolem svislé osy má předmět už od rozmístění
  const tilt = Math.acos(Math.max(-1, Math.min(1, 1 - 2 * (c.quat.x ** 2 + c.quat.z ** 2))));
  return { moved: +moved.toFixed(2), tiltDeg: Math.round(tilt * 57.3), stats: g.physics.stats, car: g.vehicles.current ? +g.vehicles.current.speed.toFixed(1) : null };
});
console.log('předmět po nárazu:', JSON.stringify(res));
// pěšky do popelnice nebo bedny (kde má dlaždice koše z OSM, popelnice hra nepřidává)
let pushed = null;
await page.evaluate(async () => {
  const g = window.game;
  // z jedoucího auta se vystoupit nedá
  for (let i = 0; i < 40 && g.player.mode === 'vehicle'; i++) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); await g.waitSim(0.1); }
});
const bin = await page.evaluate(() => {
  const g = window.game;
  const p = g.player.pos;
  const bins = g.physics.props.filter((q) => (q.kind === 'bin' || q.kind === 'crate') && !q.active && Math.abs(q.pos.y - g.collision.groundAt(q.x, q.z).y) < 1).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
  const col = g.collision;
  for (const q of bins) for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
    const sx = q.x + Math.sin(a) * 4, sz = q.z + Math.cos(a) * 4;
    // volná dráha od hráče k předmětu i kousek za něj, jinak by předmět opřený o zeď nebylo kam odstrčit
    const y = col.groundAt(sx, sz).y;
    let free = true;
    for (let d = 4; d >= -1.2 && free; d -= 0.4) {
      const x = q.x + Math.sin(a) * d, z = q.z + Math.cos(a) * d, at = col.groundAt(x, z);
      free = !at.water && Math.abs(at.y - y) < 0.4 && !col.resolve(x, z, 0.5, at.y + 0.3, 1.5).hit
        && !g.physics.props.some((o) => o !== q && Math.abs(o.x - x) < 1.2 && Math.abs(o.z - z) < 1.2);
    }
    if (!free) continue;
    g.player.spawn(sx, sz, a + Math.PI);
    g.rig.yaw = a + Math.PI;
    window.__bin = q; window.__bin0 = q.pos.clone();
    return { x: q.x, z: q.z };
  }
  return null;
});
if (bin) {
  await waitForSim(page, 0.3, Math.max(30_000, (0.3) * 6000));
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  await waitForSim(page, 1.8, Math.max(30_000, (1.8) * 6000));
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ShiftLeft');
  await waitForSim(page, 0.6, Math.max(30_000, (0.6) * 6000));
  if (shots) await page.screenshot({ path: `${shots}/props-bin.png` });
  pushed = await page.evaluate(() => +window.__bin.pos.distanceTo(window.__bin0).toFixed(2));
  console.log('popelnice nebo bedna posunuta o', pushed, 'm');
}
console.log(errors.length ? 'CHYBY:\n' + errors.join('\n') : 'konzole bez chyb');
await b.close();
if (!(res.moved > 0.5)) { console.log('NEPROŠLO: předmět se nepohnul'); process.exit(1); }
if (!(pushed > 0.1)) { console.log('NEPROŠLO: hráč popelnici ani bednu neodstrčil'); process.exit(1); }
if (errors.length) process.exit(1);
