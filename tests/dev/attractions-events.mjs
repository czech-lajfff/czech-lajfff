import { pathToFileURL } from 'node:url';
import { page, ev, evAsync, shot, log, ok, T, wait, waitAtBooth, until, go, press, clearNotes, want, finish } from '../lib/attractions.mjs';
import { withoutRendering } from '../lib/without-rendering.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

// ---------- Silvestr ----------
if (want('silvestr')) {
await clearNotes();
await evAsync(({ id }) => {
  window.__pageJob.run(id, async () => {
    const g = window.game;
    const { toLocal } = await import('/src/geo/proj.ts');
    const [x, z] = toLocal(50.08645, 14.41140);
    g.time.setDate(2026, 12, 31);
    g.time.seconds = 23 * 3600 + 58 * 60 + 50;
    g.player.spawn(x, z);
    g.rig.yaw = 0.5; g.rig.pitch = -0.15; g.rig.targetDistance = 10;
    return true;
  });
});
await until(() => window.game.attractions.newYear.crowdsBuilt, null, 60000);
// odpočet poslední minuty ve skutečném tempu, 10 s před půlnocí se čas přiblíží
// jen se čeká: s davem a ohňostrojem kreslí Mesa pomalu a simulace postupuje nejvýš o 0,05 s na snímek
await withoutRendering(page, async () => {
  await until(() => window.__notes.some((t) => /poslední minut/i.test(t)), null, 60000 * T);
  await ev(() => { window.game.time.seconds = 86400 - 10; });
  await until(() => window.__notes.some((t) => t.includes('Šťastný nový rok')), null, 60000 * T);
  await wait(4000);
});
// po obnovení kreslení nechat vykreslit snímek nového stavu; s davem trvá na Mese i přes 5 s, mez wait(50) nestačí
await waitForSim(page, 0.05, 60_000 * T);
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
const race = await evAsync(({ id }) => {
  window.__pageJob.run(id, async () => {
    const g = window.game, r = g.attractions.race;
    for (let i = 0; i < 400 && r.state === 'racing'; i++) {
      const c = r.course[r.checkpoint];
      const v = g.vehicles.current; v.pos.x = c.x; v.pos.z = c.z;
      await Promise.race([g.waitSim(0.12), new Promise((res) => setTimeout(res, 3000))]);
    }
    return { state: r.state, best: r.best, time: r.time };
  });
}, undefined, 180_000 * T);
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
await waitAtBooth('rink', 60_000);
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
const nm = await evAsync(({ id }) => {
  window.__pageJob.run(id, async () => {
    const { toLocal } = await import('/src/geo/proj.ts');
    const [x, z] = toLocal(50.07985, 14.42965); const [tx, tz] = toLocal(50.07895, 14.43075);
    return { x, z, yaw: Math.atan2(tx - x, tz - z) };
  });
});
await go({ date: [2026, 10, 16], h: 20.5, x: nm.x, z: nm.z, yaw: nm.yaw, pitch: -0.1 });
await until(() => window.game.attractions.signal.active > 0, null, 60000);
await wait(1500);
ok('Signal Festival: projekce', (await ev(() => window.game.attractions.signal.active)) > 0);
await shot('signal');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await finish();
