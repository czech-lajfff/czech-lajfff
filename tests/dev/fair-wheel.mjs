// Ruské kolo, řetízkový kolotoč a stánky Matějské pouti: jediné dávky, cestující, jízda v gondole i na sedačce, zábrany,
// noční světla a pohledy zblízka. Použití: GAME_URL=http://localhost:5173/ node tests/dev/fair-wheel.mjs [výstup] [--quality=medium|ultra]
import { openFair } from './lib/fair-scene.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const { page, check, until, shot, settle, cam, run, finish } = await openFair('fair-wheel', [375, -2233]);
const W = await page.evaluate(() => { const p = window.game.attractions.fair.wheel.object.position; return [p.x, p.y, p.z]; });
const state = () => page.evaluate(() => {
  const g = window.game, f = g.attractions.fair, w = f.wheel;
  return { turn: w.turn, speed: w.speed, wheel: w.object.children.length, stalls: f.stalls.object.children.length, riders: f.riders.count, bulbs: [w, f.stalls].map((o) => o.shader.uniforms.uBulbs.value), glow: [w, f.stalls].map((o) => o.shader.uniforms.uGlow.value), info: { ...g.renderer.info.render } };
});
const night = (on) => page.evaluate((h) => { window.game.time.seconds = h * 3600; }, on ? 20 : 13);

await cam(W, [16, 3, 34], [0, 16, 0]); await settle();
const a = await state(); await run(1); const b = await state();
check('kolo i stánky kreslí po jedné dávce', a.wheel === 1 && a.stalls === 1);
check('kolo se točí a veze lidi', b.turn !== a.turn && b.riders > 12, `${b.riders} cestujících`);
console.log('kreslení', JSON.stringify(b.info));
await shot('kolo-den');
await night(true); await settle(); await shot('kolo-noc');
const n = await state();
check('večer svítí kolo i stánky', n.bulbs.every((v) => v === 1) && n.glow.every((v) => v > 0.9));
await night(false);
await cam(W, [5.5, 3.2, 8], [0, 2.6, 0]); await settle(); await shot('nastupiste-den');
// gondola s lidmi zblízka, kamera se s ní zvedá
await page.evaluate(() => {
  const f = window.game.attractions.fair, w = f.wheel, i = [...new Set(f.riders.riders.map((r) => r.seat.gondola).filter((g) => g !== undefined))].map((g) => [g, w.hang(g, w.hook).y]).sort((p, q) => Math.abs(p[1] - 9) - Math.abs(q[1] - 9))[0][0];
  window.shotCam = () => { const { x, y } = w.hang(i, w.hook), o = w.object.position; return [[o.x + x + 1.6, o.y + y - 0.2, o.z + 3.4], [o.x + x, o.y + y - 0.9, o.z]]; };
});
await settle(); await shot('gondola-den');

// jízda v gondole
await page.evaluate(() => { window.shotCam = null; const f = window.game.attractions.fair; f.startRide(f.rides[0]); });
await until(() => window.game.attractions.fair.rideActive); await run(2); await waitForSim(page, 0.1, Math.max(30_000, (0.1) * 6000));
const seat = () => page.evaluate(() => { const g = window.game, f = g.attractions.fair, eye = f.wheel.eye(f.riding.gondola, g.camera.position.clone()); return { gap: eye.distanceTo(g.camera.position), y: g.camera.position.y - f.wheel.object.position.y, first: g.rig.firstPerson, spent: 5000 - g.economy.money, leave: g.offers.some((o) => o.key === 'KeyF') }; });
const s = await seat();
check('hráč sedí v nejnižší gondole', s.first && s.gap < 0.15 && s.y < 5, `${s.y.toFixed(1)} m nad zemí, odchylka ${s.gap.toFixed(3)} m`);
check('jízda stojí 150 Kč a dá se vystoupit', s.spent === 150 && s.leave);
await run(37); await settle(); await shot('vyhled-den');
const top = await seat(); check('v polovině otáčky je hráč nahoře', top.y > 30, `${top.y.toFixed(1)} m`);
await page.evaluate(() => { const f = window.game.attractions.fair; f.riding.t = f.riding.len; });
await until(() => !window.game.attractions.fair.rideActive);
const off = await page.evaluate(() => { const g = window.game, p = g.player.pos, w = g.attractions.fair.wheel.object.position; return { mode: g.player.mode, x: p.x - w.x, z: p.z - w.z, run: g.attractions.fair.wheel.run }; });
check('po jízdě stojí vedle kola', off.mode === 'foot' && Math.abs(off.x) < 12 && off.z > 3 && off.run === null, `${off.x.toFixed(1)}, ${off.z.toFixed(1)}`);
const stopped = await page.evaluate(() => { const g = window.game, w = g.attractions.fair.wheel.object.position, r = g.collision.resolve(w.x + 2, w.z + 3.1, 0.35, w.y + 0.3, 1.8); return r.z - w.z; });
check('nástupiště zastaví chodce', stopped > 3.2, stopped.toFixed(2));

// řetízkový kolotoč: celek, sedačky s lidmi zblízka, hráč na sedačce
const S = await page.evaluate(() => { const p = window.game.attractions.fair.swing.object.position; return [p.x, p.y, p.z]; });
await page.evaluate(() => { const w = window.game.attractions.fair.swing; w.run = true; }); await run(12); await page.evaluate(() => { window.game.attractions.fair.swing.run = null; window.game.attractions.fair.swing.clock = 0; });
await cam(S, [-9, 2.6, 17], [0, 4, 0]); await settle(); await shot('retizky-den');
await night(true); await settle(); await shot('retizky-noc'); await night(false);
/** kamera jede se sedačkou: `o` m vně, `f` m vpřed */
const chase = (o, f, up, pick) => page.evaluate(([o, f, up, pick]) => { window.shotCam = () => { const F = window.game.attractions.fair, w = F.swing, p = w.object.position.clone(), h = w.seat(pick ?? F.riding.horse, p), rx = -Math.cos(h), rz = Math.sin(h), fx = Math.sin(h), fz = Math.cos(h); return [[p.x + rx * o + fx * f, p.y + up, p.z + rz * o + fz * f], [p.x, p.y + 0.35, p.z]]; }; }, [o, f, up, pick]);
await chase(1.3, 2.6, 0.7, 1); await settle(); await shot('sedacka-den');
await page.evaluate(() => { const g = window.game, f = g.attractions.fair; g.economy.money = 5000; window.shotCam = null; f.startRide(f.rides[2]); });
await until(() => window.game.attractions.fair.rideActive); await run(12); await waitForSim(page, 0.1, Math.max(30_000, (0.1) * 6000));
const fly = await page.evaluate(() => { const g = window.game, f = g.attractions.fair, p = g.player.pos.clone(); f.swing.seat(f.riding.horse, p); const root = g.player.avatar.root; return { gap: root.position.distanceTo(p), tilt: root.rotation.z, lean: f.swing.lean(f.riding.horse), visible: root.visible, spent: 5000 - g.economy.money }; });
check('hráč sedí na odkloněné sedačce', fly.visible && fly.gap < 0.02 && fly.lean > 0.5 && Math.abs(fly.tilt + fly.lean) < 0.01 && fly.spent === 100, `${(fly.lean * 57.3).toFixed(0)}°, odchylka ${fly.gap.toFixed(3)} m`);
await settle(); await shot('jizda-retizky-den');
await chase(1.2, 2.5, 0.6, null); await settle(); await shot('hrac-na-retizkach-den');
await page.evaluate(() => { const f = window.game.attractions.fair; window.shotCam = null; f.riding.t = f.riding.len; });
await until(() => !window.game.attractions.fair.rideActive);
const down = await page.evaluate(() => { const g = window.game, p = g.player.pos, w = g.attractions.fair.swing.object.position; return { d: Math.hypot(p.x - w.x, p.z - w.z), tilt: g.player.avatar.root.rotation.z, mode: g.player.mode }; });
check('po jízdě stojí rovně před vchodem', down.mode === 'foot' && down.d > 10.4 && Math.abs(down.tilt) < 0.01, `${down.d.toFixed(1)} m`);

// stánky zblízka
const places = await page.evaluate(() => window.game.attractions.fair.stalls.places.slice(4, 8));
const kinds = ['srdce', 'strelnice', 'cukrovinky', 'obcerstveni'];
const near = async (i, when) => {
  const p = places[i], c = Math.cos(p.heading), sn = Math.sin(p.heading), at = (u, v) => [u * c + v * sn, -u * sn + v * c];
  const [x, z] = at(1.1, 4.4), [tx, tz] = at(0, 0.6);
  await cam([p.x, p.y, p.z], [x, 1.75, z], [tx, 1.65, tz]); await settle(); await shot(`stanek-${kinds[i]}-${when}`);
};
for (let i = 0; i < 4; i++) await near(i, 'den');
await cam([400, W[1], -2235], [4, 2.2, -2], [-20, 1.5, 28]); await settle(); await shot('stanky-den');
await night(true); await near(0, 'noc'); await near(3, 'noc');
await cam([400, W[1], -2235], [4, 2.2, -2], [-20, 1.5, 28]); await settle(); await shot('stanky-noc');
await finish();
