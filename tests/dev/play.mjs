// Test hratelnosti: vozidla, letadlo, tramvaj, lanovka, metro, interiér, fotopas.
import { startGame } from '../lib/start-game.mjs';
import { launchBrowser } from '../lib/browser.mjs';
const out = process.argv[2] ?? 'test-results';
const b = await launchBrowser();
const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message + '\n' + e.stack));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(process.env.GAME_URL ?? 'http://localhost:5173/');
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
await startGame(page);
await page.evaluate(() => { const g = window.game; g.time.seconds = 11 * 3600; g.economy.money = 100000; const n = g.hud.notify.bind(g.hud); window.__notes = []; g.hud.notify = (t, k, ms) => { window.__notes.push(t); n(t, k, ms); }; });
await page.waitForTimeout(1000);
const ev = (fn, arg) => page.evaluate(fn, arg);
const key = async (code, ms) => { await page.keyboard.down(code); await page.waitForTimeout(ms); await page.keyboard.up(code); };
const shot = (n) => page.screenshot({ path: `${out}/play-${n}.png` });
const log = (...a) => console.log(...a);

for (const kind of ['ebike', 'escooter', 'car', 'boat', 'paddle']) {
  const r0 = await ev((kind) => {
    const g = window.game; const v = g.vehicles.vehicles.find((v) => v.kind === kind);
    if (!v) return null;
    g.player.spawn(v.pos.x + 2, v.pos.z + 2); g.vehicles.enter(v);
    return { kind, inside: g.vehicles.current === v, x: v.pos.x, z: v.pos.z };
  }, kind);
  if (!r0) { log(kind, 'NENALEZENO'); continue; }
  await key('KeyW', 2500);
  await page.waitForTimeout(300);
  const r1 = await ev(() => { const g = window.game; const v = g.vehicles.current; return v ? { x: v.pos.x, z: v.pos.z, speed: +(v.speed * 3.6).toFixed(0), y: +v.pos.y.toFixed(1) } : null; });
  await shot(kind);
  log(kind, 'nastoupeno', r0.inside, 'ujeto', r1 ? Math.hypot(r1.x - r0.x, r1.z - r0.z).toFixed(1) + ' m' : '-', r1 ? `${r1.speed} km/h y=${r1.y}` : '');
  await key('Space', 1500);
  await ev(() => { const g = window.game; if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); } });
}

// letadlo
await ev(() => { const g = window.game; const v = g.vehicles.vehicles.find((v) => v.kind === 'plane'); g.player.spawn(v.pos.x + 3, v.pos.z + 3); g.vehicles.enter(v); v.throttle = 1; });
await key('KeyS', 200);
await page.waitForTimeout(5000);
await page.keyboard.down('KeyS'); await page.waitForTimeout(1800); await page.keyboard.up('KeyS');
await page.waitForTimeout(1500);
const pl = await ev(() => { const v = window.game.vehicles.current; return v ? { airborne: v.airborne, alt: +v.pos.y.toFixed(1), speed: +v.speed.toFixed(1) } : 'havárie/vystoupil'; });
await shot('plane');
log('letadlo', JSON.stringify(pl));
await ev(() => { const g = window.game; const v = g.vehicles.current; if (v) { v.airborne = false; g.vehicles.tryExit(); } });

// tramvaj: najdi stojící vůz poblíž zastávky
const tram = await ev(async () => {
  const g = window.game;
  for (let i = 0; i < 200; i++) {
    const car = g.transitSys.cars.find((c) => c.kind === 'tram' && c.dwell > 3);
    if (car) {
      g.player.spawn(car.mesh.position.x, car.mesh.position.z);
      g.transitSys.board(car);
      return { line: car.line.route.short, headsign: car.line.variant.headsign };
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
});
await page.waitForTimeout(20000);
const tr = await ev(() => { const g = window.game; return { mode: g.player.mode, riding: !!g.transitSys.riding, speed: +(g.player.speed * 3.6).toFixed(0) }; });
await shot('tram');
log('tramvaj', JSON.stringify(tram), JSON.stringify(tr));
await ev(() => { const g = window.game; const c = g.transitSys.riding; if (c) g.transitSys.exit(c); });

// lanovka
const fun = await ev(() => { const g = window.game; const c = g.transitSys.cars.find((c) => c.kind === 'funicular'); return c ? { s: +c.s.toFixed(0), len: +c.line.track.length.toFixed(0), y: +c.mesh.position.y.toFixed(1) } : null; });
log('lanovka', JSON.stringify(fun));

// metro
const metro = await ev(async () => {
  const g = window.game; const st = g.transit.metroStations;
  const a = st.find((s) => s.name === 'Staroměstská'), z = st.find((s) => s.name === 'Muzeum');
  g.player.spawn(a.entrances[0].x, a.entrances[0].z);
  g.metro.start(a, z, { minutes: 6, stops: ['Můstek', 'Muzeum'] });
  await new Promise((r) => setTimeout(r, 1500));
  return { active: !!g.metro.scene, mode: g.player.mode };
});
await shot('metro');
await page.waitForTimeout(9000);
const m2 = await ev(() => { const g = window.game; return { active: !!g.metro.scene, mode: g.player.mode, pos: [Math.round(g.player.pos.x), Math.round(g.player.pos.z)] }; });
log('metro', JSON.stringify(metro), '→', JSON.stringify(m2));

// interiér
const door = await ev(async () => {
  const g = window.game, pubs = g.places.doors.filter((d) => d.type === 'pub');
  // Použij skutečnou nabídku dveří (i bezejmenné POI potřebuje přeložený název); hospoda může mít podle OSM ještě zavřeno.
  let d, door;
  for (d of pubs.length ? pubs : g.places.doors) {
    g.player.spawn(d.x, d.z);
    const start = g.offers.length;
    g.places.update(0);
    door = g.offers.slice(start).find(o => o.key === 'KeyE' && o.dist < .01);
    if (door) break;
  }
  if (!door) throw Error('U vstupu schází nabídka dveří');
  door.action();
  return d.type;
});
// Stejně jako hráč čekáme na dokončení skutečného přechodu, ne pevně 1,2 s.
await page.waitForFunction(() => !!window.game.interiors.scene && !window.game.fading);
await key('KeyW', 1200);
await shot('interior');
const out2 = await ev(async () => { const g = window.game; await g.interiors.exit(); return { inside: !!g.interiors.scene, mode: g.player.mode }; });
log('interiér', door, '→ po výstupu', JSON.stringify(out2));

// fotopas: zamiř na Týn ze Staroměstského náměstí
const photo = await ev(async () => {
  const g = window.game;
  g.player.spawn(-30, 0, Math.PI / 2); g.rig.yaw = Math.atan2(104 + 30, -31); g.rig.pitch = -0.3; g.rig.targetDistance = 3; g.rig.distance = 3; g.rig.target.copy(g.player.pos); g.rig.snap();
  await new Promise((r) => setTimeout(r, 800));
  const before = g.economy.money; g.photo.shoot();
  return { taken: [...g.photo.taken], money: g.economy.money - before };
});
log('fotopas', JSON.stringify(photo));
// jízdenka + save
const save = await ev(() => { const g = window.game; g.economy.buyTicket('90'); g.save(); return { ticket: g.economy.ticketLabel(), saved: !!localStorage.getItem('prague-life-save') }; });
log('save', JSON.stringify(save));
await ev(() => { window.game.maps.toggleBig(true); });
await page.waitForTimeout(500);
await shot('bigmap');
console.log('notifikace:', JSON.stringify(await ev(() => window.__notes.slice(-40))));
console.log(errs.length ? 'CHYBY:\n' + errs.slice(0, 8).join('\n---\n') : 'bez chyb v konzoli');
await b.close();
if (errs.length) process.exitCode = 1;
