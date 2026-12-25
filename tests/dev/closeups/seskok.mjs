// Parašutista ve volném pádu a pod vrchlíkem: zezadu, z boku, zepředu a detail postroje.
import assert from 'node:assert/strict';
import { toLocal } from '../../../tools/lib/proj.mjs';

export default async function ({ ev, series, settle, goTo, day }) {
  const [x, z] = toLocal(50.0979, 14.4175);
  await day();
  await goTo(x, z);
  await ev(([x, z]) => {
    const g = window.game, veh = g.vehicles, jump = veh.skydive, ground = g.terrain.heightAt(x, z);
    jump.load({ tandemDone: true, best: null });
    g.player.mode = 'vehicle';
    jump.begin({ x, y: ground + 170, z, vx: 0, vy: 0, vz: 33, heading: 0.3 });
    const plane = veh.vehicles.find((v) => v.kind === 'plane');
    if (plane) plane.model.root.visible = false;
    const update = veh.update;
    // poloha stojí na místě, póza i vrchlík běží dál
    window.jump = (open) => { veh.update = (dt) => { Object.assign(jump.state, { x, y: ground + (open ? 96 : 160), z, vx: 0, vy: open ? -5 : -26, vz: 9, openFor: open ? 2 : -1 }); jump.sync(dt || 1 / 60, 0); }; };
    window.jumpEnd = () => { veh.update = update; jump.finish('cancel'); };
    // v pádu leží tělo vodorovně: kamera se dívá na střed trupu
    window.look = (dx, dy, dz, up) => { g.rig.update = () => { const p = g.player.pos; g.camera.position.set(p.x + dx, p.y + dy, p.z + dz); g.camera.lookAt(p.x + Math.sin(0.3) * up[1], p.y + up[0], p.z + Math.cos(0.3) * up[1]); }; };
  }, [x, z]);
  const worn = () => ev(() => { let n = 0; window.game.player.avatar.root.traverse((o) => { if (o.name === 'body-gear') n++; }); return n; });
  await ev(() => window.jump(false));
  await settle(1);
  assert.equal(await worn(), 1, 've volném pádu má skokan postroj a obal');
  for (const [name, at] of [['pad-zeshora', [0.7, 2.6, -0.5]], ['pad-z-boku', [2.6, 0.9, -0.2]], ['pad-zespodu', [1.1, -1.7, 1.9]]]) {
    await ev((at) => window.look(...at, [0.3, 0.9]), at);
    await settle(0.2);
    await series(name);
  }
  await ev(() => window.jump(true));
  await settle(1);
  assert.equal(await worn(), 1, 'postroj zůstává i pod vrchlíkem');
  for (const [name, at, up] of [['vrchlik-ramena', [0.55, 1.75, 1.05], [1.4, 0]], ['vrchlik-ridicky', [0.45, 2.05, 1.15], [1.85, 0]], ['vrchlik-celek', [5, 1.5, 9], [3, 0]], ['vrchlik-zepredu', [1.2, 1.6, 2.6], [1.35, 0]], ['vrchlik-zezadu', [-1.2, 1.9, -2.6], [1.35, 0]]]) {
    await ev(([at, up]) => window.look(...at, up), [at, up]);
    await settle(0.2);
    await series(name);
  }
  await ev(() => window.jumpEnd());

  // skutečný let: otevření vrchlíku a přistání s přibrzděním, kamera drží odstup
  await ev(([x, z]) => {
    const g = window.game, jump = g.vehicles.skydive, ground = g.terrain.heightAt(x, z);
    g.player.mode = 'vehicle';
    jump.begin({ x, y: ground + 330, z, vx: 0, vy: -20, vz: 20, heading: 0.3 });
    window.look(4.5, 1.5, 7, [2.6, 0]);
  }, [x, z]);
  await settle(0.6);
  await ev(() => { window.game.vehicles.skydive.openRequested = true; });
  await series('vrchlik-otevreni', 10, 0.25);
  assert.ok(await ev(() => window.game.vehicles.skydive.state.openFor > 0), 'vrchlík je otevřený');
  await ev(() => {
    const g = window.game, s = g.vehicles.skydive.state;
    s.y = g.terrain.heightAt(s.x, s.z) + 7; window.look(3, 0.6, 5, [1.6, 0]);
  });
  await settle(0.5);
  await ev(() => window.game.input.setVirtual('KeyS', 1));
  await series('vrchlik-pristani', 6, 0.25);
  // od dosednutí z boku: vrchlík si lehne za skokana a sbalí se, postroj se mezitím odepne
  await ev(async () => {
    const g = window.game;
    window.look(8.5, 3, -4.8, [1.3, -2]);
    for (let i = 0; i < 400 && g.vehicles.skydive.active; i++) await g.waitSim(0.05);
  });
  assert.equal(await ev(() => window.game.vehicles.skydive.active), false, 'skok skončil dosednutím');
  await ev(() => window.game.input.setVirtual('KeyS', 0));
  assert.equal(await worn(), 1, 'po dosednutí má skokan ještě postroj');
  await series('vrchlik-lehnuti', 8, 0.25);
  await series('vrchlik-baleni', 8, 0.7);
  assert.equal(await worn(), 0, 'postroj je po dosednutí odepnutý');
  const chute = () => ev(() => { let seen = false; window.game.scene.traverse((o) => { if (o.name === 'parachute' && o.visible) seen = true; }); return seen; });
  await ev(() => window.look(3.2, 2.2, -3.6, [0.3, -1.6]));
  await settle(0.2);
  await series('vrchlik-hromadka');
  assert.ok(await chute(), 'hromádka leží u nohou');
  await ev(() => { const g = window.game, p = g.player; p.spawn(p.pos.x + 18, p.pos.z, p.heading); });
  await settle(0.2);
  assert.ok(await chute(), 'z 18 m v záběru hromádka ještě leží');
  await ev(() => window.look(-3.2, 2.2, 3.6, [1, 0]));
  await settle(0.2);
  assert.ok(!(await chute()), 'mimo záběr hromádka zmizí');
}
