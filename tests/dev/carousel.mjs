// Kolotoč s koníky na Matějské pouti: model, jediná dávka, střídavý zdvih, jízda hráče na koni, sesednutí a noční světla.
// Použití: GAME_URL=http://localhost:5173/ node tests/dev/carousel.mjs [výstup] [--quality=medium|ultra]
import { openFair } from './lib/fair-scene.mjs';

const { page, quality, check, until, shot, settle, cam: camAt, run, finish } = await openFair('carousel', [412, -2218.6]);
const C = await page.evaluate(() => { const p = window.game.attractions.fair.carousel.object.position; return [p.x, p.y, p.z]; });
const cam = (from, to) => camAt(C, from, to);

const state = () => page.evaluate(() => {
  const g = window.game, f = g.attractions.fair, c = f.carousel, b = c.batch.mesh, m = g.camera.matrixWorld.clone();
  const y = c.mounts.map((_, i) => { b.getMatrixAt(c.horses[i], m); return m.elements[13]; });
  return { turn: c.turn, speed: c.speed, y, meshes: c.object.children.length, bulbs: c.shader.uniforms.uBulbs.value, glow: c.shader.uniforms.uGlow.value, lit: f.lit, info: { ...g.renderer.info.render } };
});
await cam([9, 2.4, 9.5], [0, 2.7, 0]); await settle();
const a = await state(); await run(1); const b = await state();
check('kolotoč kreslí jediná dávka', a.meshes === 1);
check('koně se střídavě zvedají', b.speed > 0 && a.turn !== b.turn && a.y.some((v, i) => b.y[i] > v + 0.01) && a.y.some((v, i) => b.y[i] < v - 0.01), `${b.speed.toFixed(2)} rad/s`);
console.log('kreslení', JSON.stringify(b.info));
await shot('celek-den');
const horses = await page.evaluate(() => { const f = window.game.attractions.fair, r = f.riders.riders.filter((q) => q.seat.horse !== undefined); return { n: r.length, all: f.carousel.mounts.length, kids: r.filter((q) => q.seat.kind === 'child').length, first: r[1].seat.horse }; });
check('na zhruba polovině koní jedou lidé, hlavně děti', horses.n > horses.all * 0.4 && horses.n < horses.all * 0.6 && horses.kids > horses.n / 2, `${horses.n} z ${horses.all}, ${horses.kids} dětí`);
/** kamera jede s koněm `i` */
const chase = (i, o, up, ahead) => page.evaluate(([i, o, up, ahead]) => { window.shotCam = () => { const g = window.game, c = g.attractions.fair.carousel, s = g.camera.position.clone(), h = c.saddle(i, s), rx = -Math.cos(h), rz = Math.sin(h), fx = Math.sin(h), fz = Math.cos(h); return [[s.x + rx * o + fx * ahead, s.y + up, s.z + rz * o + fz * ahead], [s.x, s.y + 0.2, s.z]]; }; }, [i, o, up, ahead]);
await chase(horses.first, 2.2, 0.4, 1.3); await settle(); await shot('jezdec-den');
await cam([13, 9, 13], [0, 3.4, 0]); await settle(); await shot('strecha-den');

// jízda: hráč na nejbližším koni
await page.evaluate(() => { window.shotCam = null; const f = window.game.attractions.fair; f.startRide(f.rides[1]); });
await until(() => window.game.attractions.fair.rideActive); await run(9);
const ride = () => page.evaluate(() => {
  const g = window.game, f = g.attractions.fair, c = f.carousel, p = g.player, at = p.pos.clone(), root = p.avatar.root;
  c.saddle(f.riding.horse, at); root.updateMatrixWorld(true);
  const d = p.avatar.dims, inv = root.matrixWorld.clone().invert(), l = d.forearm + d.handLen * 0.5;
  const palms = [5, 7].map((bone, i) => at.clone().set((i ? -1 : 1) * Math.sin(d.armTilt) * l, -Math.cos(d.armTilt) * l, 0).applyMatrix4(p.avatar.bones[bone].matrixWorld).applyMatrix4(inv));
  const seat = at.clone(); c.saddle(f.riding.horse, seat);
  return { gap: root.position.distanceTo(seat), visible: root.visible, hands: palms.map((v) => Math.hypot(v.x * p.avatar.scale, v.z * p.avatar.scale - 0.27)), spent: 5000 - g.economy.money, leave: g.offers.some((o) => o.key === 'KeyF') };
});
const r = await ride();
check('hráč sedí přesně v sedle a je vidět', r.visible && r.gap < 0.01, `${r.gap.toFixed(4)} m`);
// podrobná postava v Ultra má vlastní zápěstí, její sevření měří tests/unit/horseGrip.test.ts
if (quality !== 'ultra') check('obě ruce drží tyč', r.hands.every((h) => h < 0.06), r.hands.map((h) => h.toFixed(3)).join(', '));
check('jízda stojí 80 Kč a dá se ukončit', r.spent === 80 && r.leave);
await page.waitForTimeout(1500); await shot('jizda-den');
// zvenku 3 m od koně, kamera jede s ním
const follow = (out3, up, ahead, look) => page.evaluate(([o, up, ahead, look]) => {
  window.shotCam = () => { const g = window.game, f = g.attractions.fair, c = f.carousel, s = g.player.pos.clone(); const h = c.saddle(f.riding?.horse ?? window.horse, s), rx = -Math.cos(h), rz = Math.sin(h), fx = Math.sin(h), fz = Math.cos(h); return [[s.x + rx * o + fx * ahead, s.y + up, s.z + rz * o + fz * ahead], [s.x + fx * 0.1, s.y + look, s.z + fz * 0.1]]; };
}, [out3, up, ahead, look]);
await follow(2.4, 0.35, 1.2, 0.2); await settle(); await shot('hrac-na-koni-den');
await page.evaluate(() => { const g = window.game; g.time.seconds = 20 * 3600; }); await settle(); await shot('hrac-na-koni-noc');
await page.evaluate(() => { const f = window.game.attractions.fair; window.horse = f.riding.horse; f.riding.t = Math.max(f.riding.t, f.riding.len - 5); });
await until(() => !window.game.attractions.fair.rideActive);
const off = await page.evaluate(() => { const g = window.game, p = g.player.pos, c = g.attractions.fair.carousel.object.position; return { mode: g.player.mode, r: Math.hypot(p.x - c.x, p.z - c.z) }; });
check('po jízdě stojí na zemi u schodu', off.mode === 'foot' && off.r > 7.5 && off.r < 10, `${off.r.toFixed(2)} m od osy`);

// večer
await page.evaluate(() => { window.game.player.spawn(400, -2205, Math.PI); });
await follow(2.6, 0.25, 1.4, -0.1); await settle(); await shot('kun-3m-noc');
await cam([9, 2.4, 9.5], [0, 2.7, 0]); await settle();
const n = await state();
check('večer svítí žárovky i okolí', n.bulbs === 1 && n.glow > 0.9 && n.lit);
await shot('celek-noc');
await page.evaluate(() => { window.game.time.seconds = 13 * 3600; });
await follow(2.6, 0.25, 1.4, -0.1); await settle(); await shot('kun-3m-den');
await cam([4.9, 1.9, 7.6], [4.6, 1.2, 0]); await settle(); await shot('podlaha-a-stred-den');
await page.evaluate(() => { window.game.time.seconds = 23 * 3600; }); await settle();
const closed = await state();
check('po zavírací době stojí a nesvítí', closed.bulbs === 0 && !closed.lit);
await finish();
