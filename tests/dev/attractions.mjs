import { captureScreenshot } from '../lib/screenshot.mjs';
// Test atrakcí v prohlížeči: Zoo (vstupenka, zvířata, fotopas, krmení, lanovka, kontrola vstupu), Křižíkova fontána
// večer (pronájem show), Zlatá ulička, NTM a Strahov, kresba na Lennonově zdi (save), Silvestr, závod lodí,
// Matějská pouť, kluziště a Signal Festival. Datum a čas se nastavují přes window.game.time.
// Použití: GAME_URL=http://localhost:5176/ node tests/dev/attractions.mjs [výstupní složka]
import { startGame } from '../lib/start-game.mjs';
import { mkdirSync } from 'node:fs';
import { launchBrowser, soft, scenarioUrl } from '../lib/browser.mjs';

const out = process.argv[2] ?? 'test-results';
mkdirSync(out, { recursive: true });
const b = await launchBrowser();
const page = await b.newPage({ viewport: { width: 1280, height: 720 }, locale: 'cs-CZ' }); // české texty (jazyk podle prohlížeče)
const errs = [];
page.on('pageerror', (e) => errs.push(e.message + '\n' + e.stack));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(scenarioUrl(process.env.GAME_URL ?? 'http://localhost:5173/', 'low').href);
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 180000 });
await page.evaluate(() => localStorage.removeItem('prague-life-save'));
await startGame(page);
await page.evaluate(() => {
  const g = window.game; g.economy.money = 100000;
  const n = g.hud.notify.bind(g.hud); window.__notes = [];
  g.hud.notify = (t, k, ms) => { window.__notes.push(t); n(t, k, ms); };
});
const ev = (fn, arg) => page.evaluate(fn, arg);
const shot = (n) => captureScreenshot(page, { path: `${out}/attr-${n}.png` });
const log = (...a) => console.log(...a);
const results = {};
const ok = (name, cond, info = '') => { results[name] = !!cond; log(cond ? '✔' : '✘', name, info); };
const T = soft ? 5 : 1;
/** čekání v simulovaném čase (SwiftShader má 3–8 FPS), pojistka v reálném čase, když simulace stojí (dialog, pauza) */
const wait = (ms) => ev(([s, limit]) => Promise.race([window.game.waitSim(s), new Promise((r) => setTimeout(r, limit))]), [ms / 1000, Math.max(1000, ms * 3) * T]);
const until = (fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { timeout, polling: 200 }).then(() => true, () => false);
/** teleport: datum, čas, pozice, natočení kamery */
const go = (o) => ev((o) => {
  const g = window.game;
  if (o.date) g.time.setDate(...o.date);
  if (o.h !== undefined) g.time.seconds = o.h * 3600;
  if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); }
  g.player.mode = 'foot';
  g.player.spawn(o.x, o.z, o.heading ?? 0);
  g.rig.firstPerson = false;
  if (o.yaw !== undefined) g.rig.yaw = o.yaw;
  if (o.pitch !== undefined) g.rig.pitch = o.pitch;
  g.rig.target.copy(g.player.pos); g.rig.snap();
}, o);
const press = async (code) => { await page.keyboard.press(code); await wait(150); };
const notes = () => ev(() => window.__notes.slice());
const clearNotes = () => ev(() => { window.__notes.length = 0; });
const ONLY = (process.env.ONLY ?? '').split(',').filter(Boolean);
const want = (k) => !ONLY.length || ONLY.includes(k);

// ---------- Zoo ----------
if (want('zoo')) {
const zoo = await ev(() => ({ gate: window.game.attractions.zoo.gate }));
await go({ date: [2026, 12, 5], h: 10.7, x: zoo.gate.x + 6, z: zoo.gate.z, yaw: -Math.PI / 2, pitch: 0.15 });
await until(() => window.game.attractions.zoo.built, null, 90000);
// bez vstupenky dovnitř → ostraha vyvede
await go({ x: -900, z: -3300 });
await wait(1500);
const ejected = await ev(() => { const p = window.game.player.pos; return { x: p.x, z: p.z }; });
ok('zoo: bez vstupenky vyvedení k pokladně', Math.hypot(ejected.x - zoo.gate.x, ejected.z - zoo.gate.z) < 25, JSON.stringify(ejected));
await go({ x: zoo.gate.x + 1.5, z: zoo.gate.z, yaw: -Math.PI / 2 });
await wait(600);
await press('KeyE');
await wait(300);
await press('Digit1');
ok('zoo: koupě vstupenky u pokladny', await ev(() => window.game.attractions.hasTicket('zoo')), await ev(() => window.game.economy.money));
await shot('zoo-gate');
// sloni
await go({ x: -1085, z: -3480, yaw: Math.PI * 0.8, pitch: 0.2 });
await wait(2500);
const zooInfo = await ev(() => ({ animals: window.game.attractions.zoo.animalCount(), inside: window.game.player.pos.x }));
ok('zoo: zvířata postavená', zooInfo.animals >= 40, `${zooInfo.animals} zvířat`);
// vyfotit nejbližší zvíře
const photo = await ev(async () => {
  const g = window.game, z = g.attractions.zoo;
  const an = z.animals.slice().sort((a, b) => Math.hypot(a.x - g.player.pos.x, a.z - g.player.pos.z) - Math.hypot(b.x - g.player.pos.x, b.z - g.player.pos.z))[0];
  g.rig.yaw = Math.atan2(an.x - g.player.pos.x, an.z - g.player.pos.z);
  g.rig.pitch = 0.05;
  await new Promise((r) => setTimeout(r, 400));
  g.camera.lookAt(an.x, g.collision.groundAt(an.x, an.z).y + 1, an.z);
  g.photo.shoot();
  return { sp: an.sp, pass: [...z.pass] };
});
ok('zoo: fotopas Zoo', photo.pass.length >= 1, JSON.stringify(photo));
await wait(800);
await shot('zoo-elephants');
// krmení: 10:49:55 → upozornění na 11:00 (tučňáci, žirafy) o víkendu
await clearNotes();
await go({ h: 10 + 49 / 60 + 55 / 3600, x: -800, z: -3215, yaw: Math.PI, pitch: 0.25 });
await until(() => window.__notes.some((t) => /Za 10\s+minut/.test(t)), null, 60000 * T);
ok('zoo: upozornění na krmení', (await notes()).some((t) => /Za 10\s+minut/.test(t)), (await notes()).find((t) => t.includes('krmení')) ?? '');
await shot('zoo-penguins');
// lanovka (sobota 5. 12. jezdí 9:30–16)
const lift = await ev(() => window.game.attractions.zoo.liftStations);
await go({ h: 12, x: lift.lower.x + 3, z: lift.lower.z, yaw: 0 });
await wait(600);
await press('KeyE');
await wait(1500);
const riding = await ev(() => ({ riding: window.game.attractions.zoo.riding, mode: window.game.player.mode }));
await shot('zoo-chairlift');
ok('zoo: jízda lanovkou', riding.riding, JSON.stringify(riding));
await until(() => !window.game.attractions.zoo.riding, null, 60000);
}

// ---------- Křižíkova fontána večer ----------
if (want('fountain')) {
const fb = await ev(() => window.game.attractions.fountain.booth);
await go({ date: [2027, 7, 15], h: 21.8, x: fb.x, z: fb.z + 1 });
await until(() => window.game.attractions.fountain.built, null, 90000);
await wait(500);
await ev(() => window.game.attractions.fountain.rent());
await wait(300);
await press('Digit1');
await wait(400);
const fc = await ev(() => window.game.attractions.fountain.center);
// pohled z hlediště (severozápadní strana bazénu)
await ev((fc) => { const g = window.game; g.player.spawn(fc.x - 4.3, fc.z - 15.5, 0); g.rig.firstPerson = true; g.rig.yaw = Math.atan2(fc.x - g.player.pos.x, fc.z - g.player.pos.z); g.rig.pitch = -0.3; g.rig.targetDistance = 5; g.rig.target.copy(g.player.pos); g.rig.snap(); }, fc);
await wait(14000);
ok('fontána: show po pronájmu', await ev(() => window.game.attractions.fountain.running));
await shot('fountain');
await ev(() => { window.game.rig.firstPerson = false; });
}

// ---------- Zlatá ulička ----------
if (want('zlata')) {
// vchod do Zlaté uličky (bod z OSM), počkat na dlaždice, pak k vchodu
const door = await ev(async () => {
  const g = window.game;
  const { toLocal } = await import('/src/geo/proj.ts');
  g.time.setDate(2026, 12, 1); g.time.seconds = 11 * 3600;
  const [x, z] = toLocal(50.09206, 14.40427);
  g.player.spawn(x + 3, z + 3);
  return { x, z };
});
await until((d) => window.game.world.isAreaLoaded(d.x, d.z, 60), door, 60000);
await wait(1200);
await ev((d) => window.game.player.spawn(d.x, d.z), door);
await wait(700);
await press('KeyE');
await wait(300);
await press('Digit1');
await until(() => window.game.interiors.current?.type === 'zlata-ulicka', null, 8000);
ok('Zlatá ulička: vstup s vstupenkou Hradu', await ev(() => window.game.interiors.current?.type === 'zlata-ulicka'), await ev(() => JSON.stringify(window.game.interiors.current)));
await ev(() => { const g = window.game; g.rig.yaw = Math.PI; g.rig.pitch = 0.15; });
await wait(1200);
await shot('zlata-ulicka');
await ev(() => window.game.interiors.exit());
await wait(1500);
}

// ---------- NTM a Strahovská knihovna (vlastní interiéry) ----------
if (want('interiors')) {
for (const [type, name] of [['ntm', 'Národní technické muzeum'], ['strahov', 'Strahovská knihovna'], ['fatamorgana', 'Fata Morgana']]) {
  await ev(([type, name]) => window.game.interiors.enter(type, name, window.game.player.pos.x, window.game.player.pos.z, 1), [type, name]);
  await until((t) => window.game.interiors.current?.type === t, type, 8000);
  await ev((type) => { const g = window.game; g.rig.yaw = Math.PI; g.rig.pitch = type === 'ntm' ? 0.35 : 0.1; if (type === 'strahov') { g.player.pos.set(0.6, 0, 8); g.player.sync(); g.rig.yaw = Math.PI / 2; g.rig.pitch = 0.05; g.rig.target.copy(g.player.pos); g.rig.snap(); } }, type);
  await wait(1200);
  await shot(`interior-${type}`);
  ok(`interiér ${type}`, await ev((t) => window.game.interiors.current?.type === t, type));
  await ev(() => window.game.interiors.exit());
  await wait(1200);
}
}

// ---------- Lennonova zeď ----------
if (want('lennon')) {
await ev(async () => {
  const g = window.game;
  const { toLocal } = await import('/src/geo/proj.ts');
  const [x, z] = toLocal(50.0864, 14.40685);
  g.time.seconds = 13 * 3600;
  g.player.spawn(x, z);
});
await until(() => window.game.attractions.lennon.built, null, 60000);
const panel = await ev(() => { const p = window.game.attractions.lennon.panel; return { x: p.x, z: p.z }; });
await ev((p) => { const g = window.game; g.player.spawn(p.x, p.z); }, panel);
await wait(600);
await press('KeyE');
await wait(400);
const open = await ev(() => window.game.attractions.lennon.isOpen);
// kresba myší na overlay
const box = await page.locator('#lennon-ui canvas').boundingBox();
if (box) {
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
  await page.mouse.down();
  for (let i = 0; i <= 20; i++) await page.mouse.move(box.x + box.width * (0.2 + i * 0.03), box.y + box.height * (0.3 + Math.sin(i / 3) * 0.2));
  await page.mouse.up();
}
await ev(() => { const l = window.game.attractions.lennon; l.paintStroke(4, 1, [300, 40, 340, 80, 380, 40, 420, 80]); l.paintStroke(2, 2, [60, 150, 200, 150]); });
await shot('lennon-ui');
await press('Escape');
await wait(300);
const lennon = await ev(() => { const g = window.game; g.save(); const s = JSON.parse(localStorage.getItem('prague-life-save')); return { open: g.attractions.lennon.isOpen, strokes: g.attractions.lennon.strokes.length, saved: s.attractions?.lennon?.s?.length ?? 0, bytes: JSON.stringify(s.attractions.lennon).length }; });
ok('Lennonova zeď: kreslení a uložení', open && !lennon.open && lennon.strokes >= 3 && lennon.saved === lennon.strokes, JSON.stringify(lennon));
// pohled na zeď od severu (malovaná strana)
await ev((p) => { const g = window.game; g.player.spawn(p.x, p.z - 4, 0); g.rig.yaw = 0; g.rig.pitch = 0.05; g.rig.targetDistance = 4; g.rig.target.copy(g.player.pos); g.rig.snap(); }, panel);
await wait(1500);
await shot('lennon-wall');
}

// ---------- Silvestr ----------
if (want('silvestr')) {
await clearNotes();
await ev(async () => {
  const g = window.game;
  const { toLocal } = await import('/src/geo/proj.ts');
  const [x, z] = toLocal(50.08645, 14.41140);
  g.time.setDate(2026, 12, 31);
  g.time.seconds = 23 * 3600 + 58 * 60 + 50;
  g.player.spawn(x, z);
  g.rig.yaw = 0.5; g.rig.pitch = -0.15; g.rig.targetDistance = 10;
});
await until(() => window.game.attractions.newYear.crowdsBuilt, null, 60000);
// odpočet poslední minuty ve skutečném tempu, 10 s před půlnocí se čas přiblíží
await until(() => window.__notes.some((t) => /poslední minut/i.test(t)), null, 60000 * T);
await ev(() => { window.game.time.seconds = 86400 - 10; });
await until(() => window.__notes.some((t) => t.includes('Šťastný nový rok')), null, 60000 * T);
await wait(4000);
const ny = await ev(() => ({ crowds: window.game.attractions.newYear.crowdsBuilt, bursts: window.game.attractions.newYear.bursts, date: window.game.time.today, notes: window.__notes.filter((t) => t.includes('rok')) }));
ok('Silvestr: davy, odpočet a ohňostroje na obzoru', ny.crowds && ny.bursts > 0 && ny.date.y === 2027, JSON.stringify(ny));
await shot('silvestr');
}

// ---------- závod lodí ----------
if (want('race')) {
const kiosk = await ev(() => window.game.attractions.race.kiosk);
await go({ date: [2027, 6, 12], h: 14, x: kiosk.x, z: kiosk.z });
await wait(2500);
await press('KeyE');
await wait(300);
await press('Digit1');
await until(() => window.game.attractions.race.state !== 'idle', null, 20000 * T);
await until(() => window.game.attractions.race.state === 'racing', null, 30000 * T);
await shot('race-start');
const raceStart = await ev(() => ({ state: window.game.attractions.race.state, cps: window.game.attractions.race.checkpoints, inBoat: window.game.vehicles.current?.kind }));
// projetí bójek (teleport člunu k bójkám, logika časomíry a pořadí)
const race = await ev(async () => {
  const g = window.game, r = g.attractions.race;
  for (let i = 0; i < 400 && r.state === 'racing'; i++) {
    const c = r.course[r.checkpoint];
    const v = g.vehicles.current; v.pos.x = c.x; v.pos.z = c.z;
    await Promise.race([g.waitSim(0.12), new Promise((res) => setTimeout(res, 3000))]);
  }
  return { state: r.state, best: r.best, time: r.time };
});
ok('závod lodí: start, bójky a cíl', raceStart.state !== 'idle' && raceStart.cps > 8 && race.state === 'finished', JSON.stringify({ raceStart, race }));
await shot('race-finish');
await ev(() => { const g = window.game; if (g.vehicles.current) { g.vehicles.current.speed = 0; g.vehicles.tryExit(); } });
await wait(500);
}

// ---------- Matějská pouť ----------
if (want('fair')) {
await go({ date: [2026, 3, 7], h: 16, x: 400, z: -2185, yaw: Math.PI, pitch: 0.12 });
await until(() => window.game.attractions.fair.built, null, 90000);
await wait(2000);
await shot('matejska');
const fair = await ev(() => ({ built: window.game.attractions.fair.built, open: window.game.attractions.fair.open }));
await ev(() => window.game.attractions.fair.startRide(window.game.attractions.fair.rides[0]));
await wait(6000);
await shot('matejska-wheel');
ok('Matějská pouť: atrakce a jízda', fair.built && fair.open && (await ev(() => window.game.attractions.fair.rideActive)), JSON.stringify(fair));
await ev(() => { const f = window.game.attractions.fair; f.riding.t = f.riding.len; });
await until(() => !window.game.attractions.fair.rideActive, null, 60000);
}

// ---------- kluziště ----------
if (want('rink')) {
const rink = await ev(() => ({ b: window.game.attractions.rink.booth, c: window.game.attractions.rink.center }));
await go({ date: [2026, 12, 1], h: 16, x: rink.b.x, z: rink.b.z });
await ev(() => { Object.defineProperty(window.game.city.weather, 'temp', { configurable: true, get: () => -3, set: () => {} }); });
await until(() => window.game.attractions.rink.built, null, 60000);
await wait(500);
await press('KeyE');
await wait(300);
await press('Digit1');
log('kluziště: vstup', JSON.stringify(await ev(() => ({ entry: window.game.attractions.rink.hasEntry, dialog: window.game.hud.dialogOpen, offers: window.game.offers.map((o) => o.label) }))));
await go({ x: rink.c.x, z: rink.c.z, yaw: 0.8, pitch: 0.3 });
await page.keyboard.down('KeyW'); await wait(1500); await page.keyboard.up('KeyW');
const skating = await ev(() => window.game.player.skating);
await shot('rink');
ok('kluziště: bruslení', skating);
await ev(() => { Object.defineProperty(window.game.city.weather, 'temp', { configurable: true, writable: true, value: -3 }); });
}

// ---------- Signal Festival ----------
if (want('signal')) {
const nm = await ev(async () => { const { toLocal } = await import('/src/geo/proj.ts'); const [x, z] = toLocal(50.07985, 14.42965); const [tx, tz] = toLocal(50.07895, 14.43075); return { x, z, yaw: Math.atan2(tx - x, tz - z) }; });
await go({ date: [2026, 10, 16], h: 20.5, x: nm.x, z: nm.z, yaw: nm.yaw, pitch: -0.1 });
await until(() => window.game.attractions.signal.active > 0, null, 60000);
await wait(1500);
ok('Signal Festival: projekce', (await ev(() => window.game.attractions.signal.active)) > 0);
await shot('signal');
}

const tele = await ev(() => window.game.telemetry.snapshot());
log('telemetrie', JSON.stringify({ calls: tele.calls, triangles: tele.triangles }));
log(errs.length ? `CHYBY (${errs.length}):\n` + errs.slice(0, 10).join('\n') : 'bez chyb v konzoli');
const failed = Object.entries(results).filter(([, v]) => !v).map(([k]) => k);
log(failed.length ? `NEPROŠLO: ${failed.join(', ')}` : 'všechny kontroly prošly');
await b.close();
process.exit(failed.length || errs.length ? 1 : 0);
