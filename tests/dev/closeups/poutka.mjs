// Ruce na poutkách řidiček: v letu, při brzdění a po dosednutí; přilba z hlavy na vak a stažení vaku do batohu.
import assert from 'node:assert/strict';

export default async function ({ ev, series, goTo, day }) {
  await day();
  const spot = [-270.3, -1116.4];
  await goTo(...spot);
  await ev(([x, z]) => {
    const g = window.game, p = g.player, jump = g.vehicles.skydive;
    jump.load({ tandemDone: true, best: null }); p.mode = 'vehicle';
    jump.begin({ x, y: g.terrain.heightAt(x, z) + 170, z, vx: 0, vy: 0, vz: 9, heading: 0.3 });
    Object.assign(jump.state, { y: g.terrain.heightAt(x, z) + 60, vy: -4, vz: 1, openFor: 5 });
    window.aim(() => p.heading, 0.7, 3.4, 1.5, 1.2);
  }, spot);
  await ev(() => window.game.waitSim(0.3));
  await series('poutka-let');
  await ev(async () => {
    const g = window.game, own = g.input.value.bind(g.input);
    g.input.value = (code) => (code === 'KeyS' ? 1 : own(code)); await g.waitSim(0.25);
    window.brake = () => { g.input.value = own; };
  });
  await series('poutka-brzda', 3, 0.2);
  await ev(async () => {
    const g = window.game, j = g.vehicles.skydive, s = j.state;
    s.y = g.terrain.heightAt(s.x, s.z) + 0.6;
    for (let i = 0; i < 200 && j.active; i++) await g.waitSim(0.05);
    window.brake(); window.aim(() => g.player.heading, 0.9, 2.6, 1.5, 0.95);
  });
  await series('poutka-dosednuti', 4, 0.4);
  await ev(async () => {
    const g = window.game, j = g.vehicles.skydive;
    j.equipment.laid.t = 1.75; j.unclip = 0.001; await g.waitSim(0.6);
    const l = j.equipment.packSpot(); g.player.spawn(l.x, l.z, l.yaw);
    window.aim(() => g.player.heading, -1.25, 2.7, 1.4, 0.75);
    j.packing = 'work'; j.packed = 64; await g.waitSim(0.6);
  });
  await series('prilba-na-vak', 12, 0.24);
  await ev(async () => { const g = window.game, j = g.vehicles.skydive; j.packed = 70.45; await g.waitSim(0.05); });
  await series('vak-na-batoh', 12, 0.13);
  assert.equal(await ev(() => !!window.game.scene.getObjectByName('carried-helmet')), true, 'přilba je na batohu');
  // tandem: instruktor za cestujícím brzdí
  await goTo(...spot);
  await ev(async ([x, z]) => {
    const g = window.game, p = g.player, jump = g.vehicles.skydive;
    jump.reset(); jump.load({ tandemDone: false, best: null }); p.mode = 'vehicle';
    jump.begin({ x, y: g.terrain.heightAt(x, z) + 170, z, vx: 0, vy: 0, vz: 9, heading: 0.3 });
    Object.assign(jump.state, { y: g.terrain.heightAt(x, z) + 60, vy: -4, vz: 1, openFor: 5 });
    window.aim(() => p.heading, 1.1, 3.8, 1.6, 1.25);
    // instruktor řídí sám; brzdu zde určuje kontrola
    const steer = jump.steer.bind(jump); window.pull = 0; jump.steer = (dt) => steer(dt, window.pull, window.pull);
    await g.waitSim(0.3);
  }, spot);
  await series('tandem-let');
  await ev(async () => { window.pull = 1; await window.game.waitSim(0.2); });
  await series('tandem-brzda', 3, 0.2);
  await ev(() => { delete window.game.vehicles.skydive.steer; });
}
