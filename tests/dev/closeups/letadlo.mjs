// Přilba skokana: vezme si ji při nástupu do letadla, vidět je po výskoku.
import assert from 'node:assert/strict';

const helmet = () => window.game.player.avatar.kayakHelmet?.visible === true;

export default async function ({ page, ev, series, settle, goTo, day, quality }) {
  await day();
  const spot = [-270.3, -1116.4];
  await goTo(...spot);
  // letadlo na Letenské pláni
  await ev(() => { const g = window.game, v = g.vehicles.vehicles.find((o) => o.kind === 'plane'); g.vehicles.skydive.load({ tandemDone: true, best: null }); g.player.spawn(v.pos.x + 3, v.pos.z, 0); g.vehicles.enter(v); });
  await settle(0.3);
  assert.equal(await ev(helmet), true, 'v letadle má přilbu');
  // v kabině se postava nekreslí: přilbu je vidět hned po výskoku
  await ev(([x, z]) => {
    const g = window.game, jump = g.vehicles.skydive, v = g.vehicles.current;
    g.vehicles.current = null; v.occupied = false;
    jump.begin({ x, y: g.terrain.heightAt(x, z) + 600, z, vx: 0, vy: 0, vz: 20, heading: 0.3 });
    const head = g.player.pos.clone();
    g.rig.update = () => { g.player.avatar.bones[3].getWorldPosition(head); const a = g.player.heading + 0.9; g.camera.position.set(head.x + Math.sin(a) * 1.9, head.y + 0.4, head.z + Math.cos(a) * 1.9); g.camera.lookAt(head.x, head.y, head.z); };
  }, spot);
  await settle(0.4);
  assert.equal(await ev(() => window.game.vehicles.skydive.active && window.game.player.avatar.root.visible), true, 'padá volným pádem');
  if (quality === 'ultra') await page.waitForFunction(() => window.game.player.avatar.ultra?.gear.head === 'helmet', null, { timeout: 120_000 });
  await series('prilba-vyskok');
  await ev(() => window.game.vehicles.skydive.finish('cancel'));
}
