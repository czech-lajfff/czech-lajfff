import { waitInSim } from '../lib/sim-wait.mjs';
import { pathToFileURL } from 'node:url';
import { page, ev, evAsync, shot, ok, T, wait, waitAtBooth, until, go, press, notes, clearNotes, want, finish } from '../lib/attractions.mjs';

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
const photo = await evAsync(({ id }) => {
  window.__pageJob.run(id, async () => {
    const g = window.game, z = g.attractions.zoo;
    const an = z.animals.slice().sort((a, b) => Math.hypot(a.x - g.player.pos.x, a.z - g.player.pos.z) - Math.hypot(b.x - g.player.pos.x, b.z - g.player.pos.z))[0];
    g.rig.yaw = Math.atan2(an.x - g.player.pos.x, an.z - g.player.pos.z);
    g.rig.pitch = 0.05;
    await new Promise((r) => setTimeout(r, 400));
    g.camera.lookAt(an.x, g.collision.groundAt(an.x, an.z).y + 1, an.z);
    g.photo.shoot();
    return { sp: an.sp, pass: [...z.pass] };
  });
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
// Za jízdy lanovka každý snímek vrací hráče na sedačku i po přesunu k fontáně.
const exitStart = performance.now();
const exited = await waitInSim(page, () => !window.game.attractions.zoo.riding, { sim: 60 });
if (!exited) throw new Error('Lanovka v zoo nedojela do stanice');
console.log(`zoo: výstup z lanovky za ${Math.round(performance.now() - exitStart)} ms`);
}

// ---------- Křižíkova fontána večer ----------
if (want('fountain')) {
const fb = await ev(() => window.game.attractions.fountain.booth);
await go({ date: [2027, 7, 15], h: 21.8, x: fb.x, z: fb.z + 1 });
await waitAtBooth('fountain', 90_000);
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
const door = await evAsync(({ id }) => {
  window.__pageJob.run(id, async () => {
    const g = window.game;
    const { toLocal } = await import('/src/geo/proj.ts');
    g.time.setDate(2026, 12, 1); g.time.seconds = 11 * 3600;
    const [x, z] = toLocal(50.09206, 14.40427);
    g.player.spawn(x + 3, z + 3);
    return { x, z };
  });
});
await until((d) => window.game.world.isAreaLoaded(d.x, d.z, 60), door, 60000);
await wait(1200);
await ev((d) => window.game.player.spawn(d.x, d.z), door);
await wait(700);
await page.keyboard.press('KeyE');
// Otevřený dialog už může přijmout volbu, i když simulace mezitím nepokročí.
await page.waitForFunction(() => {
  const title = document.querySelector('#dialog-heading');
  return window.game.hud.dialogOpen && title?.textContent === 'Zlatá ulička' &&
    title.parentElement.querySelector('.opts button .opt-key')?.textContent.trim() === '1.';
}, null, { timeout: 1000 * T });
await page.keyboard.press('Digit1');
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
await evAsync(({ id }) => {
  window.__pageJob.run(id, async () => {
    const g = window.game;
    const { toLocal } = await import('/src/geo/proj.ts');
    const [x, z] = toLocal(50.0864, 14.40685);
    g.time.seconds = 13 * 3600;
    g.player.spawn(x, z);
    return true;
  });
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

if (import.meta.url === pathToFileURL(process.argv[1]).href) await finish();
