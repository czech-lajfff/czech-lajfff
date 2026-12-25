// Přilba po dosednutí, plný vak a jeho přehození na záda.
import assert from 'node:assert/strict';

const helmet = () => window.game.player.avatar.kayakHelmet?.visible === true;

export default async function ({ ev, series, settle, goTo, day }) {
  await day();
  const spot = [-270.3, -1116.4];
  await goTo(...spot);
  await ev(([x, z]) => {
    const g = window.game, p = g.player, jump = g.vehicles.skydive;
    jump.load({ tandemDone: true, best: null }); p.mode = 'vehicle';
    jump.begin({ x, y: g.terrain.heightAt(x, z) + 170, z, vx: 0, vy: 0, vz: 9, heading: 0.3 });
    Object.assign(jump.state, { y: g.terrain.heightAt(x, z) + 0.5, vy: -2, vz: 1, openFor: 5 });
  }, spot);
  await ev(async () => { const j = window.game.vehicles.skydive; for (let i = 0; i < 200 && j.active; i++) await window.game.waitSim(0.05); });
  await ev(() => window.aim(() => window.game.player.heading, 0.9, 2.2, 1.5, 1));
  await series('prilba-dosednuti');
  // balení od plného vaku: práce se posune, okolí okamžiku běží dál
  await ev(async () => {
    const g = window.game, j = g.vehicles.skydive;
    j.equipment.laid.t = 1.75; j.unclip = 0.001; await g.waitSim(0.6);
    const l = j.equipment.packSpot(); g.player.spawn(l.x, l.z, l.yaw);
    window.aim(() => g.player.heading, -1.25, 2.7, 1.4, 0.75);
    j.packing = 'work'; j.packed = 53.4; await g.waitSim(0.4);
  });
  assert.equal(await ev(helmet), true, 'při balení má přilbu');
  await series('vystroj-vak');
  await ev(async () => { window.game.vehicles.skydive.packed = 64.7; await window.game.waitSim(0.1); });
  await series('vystroj-prehozeni', 16, 0.25);
  await settle(0.4);
  assert.equal(await ev(helmet), false, 's vakem na zádech přilbu nemá');
}
