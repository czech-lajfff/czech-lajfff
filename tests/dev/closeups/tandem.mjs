// Tandem: instruktor podrobný jako hráč a těsně za ním, v pádu, v letu a při brzdění, ze strany, zepředu a zblízka.
import assert from 'node:assert/strict';

export default async function ({ ev, series, goTo, day, quality, page }) {
  await day();
  const spot = [-270.3, -1116.4];
  await goTo(...spot);
  await ev(async ([x, z]) => {
    const g = window.game, p = g.player, jump = g.vehicles.skydive;
    jump.reset(); jump.load({ tandemDone: false, best: null }); p.mode = 'vehicle';
    jump.begin({ x, y: g.terrain.heightAt(x, z) + 170, z, vx: 0, vy: 0, vz: 9, heading: 0.3 });
    // výšku a rychlost drží kontrola, aby póza zůstala v záběru
    const steer = jump.steer.bind(jump); window.pull = 0; window.high = 100; window.openFor = -1;
    jump.steer = (dt) => { Object.assign(jump.state, { y: g.terrain.heightAt(jump.state.x, jump.state.z) + window.high, vy: -4, openFor: window.openFor }); steer(dt, window.pull, window.pull); };
    window.view = (turn, dist, up, look) => window.aim(() => p.heading, turn, dist, up, look);
    window.view(Math.PI / 2, 3.4, 0.6, 0.3);
    await g.waitSim(0.4);
  }, spot);
  if (quality === 'ultra') {
    await page.waitForFunction(() => window.game.scene.getObjectByName('parachute')?.getObjectByName('avatar-ultra'), null, { timeout: 120_000 });
    assert.ok(await ev(() => window.game.player.avatar.detailed !== null), 'hráč je podrobný');
  }
  await series('tandem-pad-bok');
  await ev(async () => { window.view(0.35, 3.2, -0.6, 0.2); await window.game.waitSim(0.05); });
  await series('tandem-pad-zepredu');
  await ev(async () => { window.openFor = 0; window.view(Math.PI / 2, 3, 1.5, 1.1); await window.game.waitSim(0.05); window.openFor = 5; });
  await series('tandem-otevreni', 3, 0.12);
  await ev(async () => { await window.game.waitSim(0.4); });
  await series('tandem-bok');
  await ev(async () => { window.view(0, 3, 1.5, 1.1); await window.game.waitSim(0.05); });
  await series('tandem-zepredu');
  await ev(async () => { window.view(0.75, 1.7, 1.75, 1.45); await window.game.waitSim(0.05); });
  await series('tandem-zblizka');
  await ev(async () => { window.view(1.2, 3, 1.5, 1.05); window.pull = 1; await window.game.waitSim(0.05); });
  await series('tandem-brzda', 4, 0.15);
  await ev(async () => { window.view(0, 3, 1.4, 1); await window.game.waitSim(0.05); });
  await series('tandem-brzda-zepredu');
  await ev(() => { const j = window.game.vehicles.skydive; delete j.steer; j.reset(); window.game.player.mode = 'foot'; });
}
