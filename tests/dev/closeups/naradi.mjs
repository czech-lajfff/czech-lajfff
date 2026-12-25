// Náčiní v ruce: basketbalový míč při driblování, běhu, nabrání a střele. Vesla pramičky má vesla.mjs.
import assert from 'node:assert/strict';
import { toLocal } from '../../../tools/lib/proj.mjs';

export default async function ({ page, ev, series, settle, goTo, day }) {
  await day();
  await ev(() => window.game.physics.loadAfterFrame());
  await page.waitForFunction(() => window.game.physics.ready, null, { timeout: 180_000 });
  await goTo(...toLocal(50.099697, 14.450633));
  const court = await page.waitForFunction(() => [...window.game.pitchFurniture.basketballCourts.values()].flat()[0], null, { timeout: 180_000 });
  const { pitch } = await court.jsonValue();
  await goTo(pitch.x, pitch.z, pitch.h);
  const start = async () => {
    await page.waitForFunction(() => window.game.offers.some((o) => /basketbal/i.test(o.label)), null, { timeout: 60_000 });
    await ev(() => window.game.input.press('KeyE'));
    await page.waitForFunction(() => window.game.basketball.active, null, { timeout: 60_000 });
    assert.equal(await ev(() => window.game.basketball.snapshot().possession), 'player');
  };
  await start();
  await ev(() => window.aim(() => window.game.player.heading, 0.8, 1.9, 1.4, 1));
  await series('mic-dribling', 10, 0.065);
  await ev(() => window.aim(() => window.game.player.heading, 0.75, 1.1, 1.15, 0.8));
  await series('mic-ruka', 4, 0.1);
  await ev(() => { window.aim(() => window.game.player.heading, 1.3, 2.6, 1.2, 0.95); window.game.input.setVirtual('KeyW', 1); });
  await settle(0.25);
  await series('mic-beh', 8, 0.065);
  // obránce z boku v novém zápase: postoj na místě, pak běh za hráčem, který s míčem utíká; míč mu nesebere
  await ev(() => { window.game.input.setVirtual('KeyW', 0); window.game.basketball.stop(true); });
  await goTo(pitch.x, pitch.z, pitch.h);
  await start();
  await ev(() => {
    const g = window.game, o = g.basketball.opponent.root;
    g.rig.update = () => { if (g.basketball.match) g.basketball.match.stealSeconds = 0; const p = o.position, a = o.rotation.y + Math.PI / 2; g.camera.position.set(p.x + Math.sin(a) * 2.6, p.y + 1.1, p.z + Math.cos(a) * 2.6); g.camera.lookAt(p.x, p.y + 0.9, p.z); };
  });
  await settle(0.8);
  await series('obrance-postoj', 2, 0.3);
  await ev(() => window.game.input.setVirtual('KeyW', 1));
  await settle(0.2);
  await series('obrance-beh', 8, 0.08);
  assert.equal(await ev(() => window.game.basketball.snapshot().possession), 'player');
  // střela v novém zápase: v pomalém snímkování míč z předchozího běhu někdy sebere soupeř
  await ev(() => { window.game.input.setVirtual('KeyW', 0); window.game.basketball.stop(true); });
  await goTo(pitch.x, pitch.z, pitch.h);
  await start();
  await ev(() => window.aim(() => window.game.player.heading, 0.9, 2.4, 1.6, 1.3));
  await settle(0.2);
  // mezera mezi pravou dlaní a nakresleným míčem v každém snímku nabrání
  await ev(() => {
    const b = window.game.basketball, after = b.updateAfterPhysics.bind(b); window.palmGaps = [];
    b.updateAfterPhysics = (dt) => {
      after(dt);
      if (!b.charging) return;
      const a = window.game.player.avatar; a.root.updateMatrixWorld(true);
      window.palmGaps.push(a.palmAt(1, b.ballPosition.clone()).distanceTo(b.ballMesh.position) - 0.12);
    };
  });
  await ev(() => window.game.input.setVirtual('KeyF', 1));
  await series('mic-nabrani', 8, 0.05);
  const gaps = await ev(() => { delete window.game.basketball.updateAfterPhysics; return window.palmGaps.map((g) => +g.toFixed(3)); });
  console.log('mezera dlaň–míč', JSON.stringify(gaps));
  assert.ok(gaps.length > 3 && Math.max(...gaps) < 0.1, 'míč při nabrání neopustí ruku');
  await ev(() => window.game.input.setVirtual('KeyF', 0));
  await series('mic-strela', 8, 0.05);
  await ev(() => window.game.basketball.stop(true));
}
