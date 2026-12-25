// Basketbal: míč propadne obroučkou a síťkou až na zem, řada po 0,06 s; pak ho rozehrává soupeř.
import assert from 'node:assert/strict';
import { toLocal } from '../../../tools/lib/proj.mjs';

export default async function ({ page, ev, series, settle, goTo, day }) {
  await day();
  await ev(() => window.game.physics.loadAfterFrame());
  await page.waitForFunction(() => window.game.physics.ready, null, { timeout: 180_000 });
  await goTo(...toLocal(50.099697, 14.450633));
  const id = await page.waitForFunction(() => {
    const all = [...window.game.pitchFurniture.basketballCourts.values()].flat(), p = window.game.player.pos;
    return all.sort((a, b) => Math.hypot(a.pitch.x - p.x, a.pitch.z - p.z) - Math.hypot(b.pitch.x - p.x, b.pitch.z - p.z))[0];
  }, null, { timeout: 180_000 });
  const { pitch } = await id.jsonValue();
  await goTo(pitch.x, pitch.z, pitch.h);
  await page.waitForFunction(() => window.game.offers.some((o) => /basketbal/i.test(o.label)), null, { timeout: 60_000 });
  await ev(() => window.game.input.press('KeyE'));
  await page.waitForFunction(() => window.game.basketball.active, null, { timeout: 60_000 });
  const shot = async (name, frames, gap, side, dist, up, look) => {
    await ev(([side, dist, up, look]) => {
      const g = window.game, b = g.basketball, m = b.match, r = m.target, h = r.heading + side;
      const V = b.ballPosition.clone().set(r.rimX + 0.05, r.rimY + 0.55, r.rimZ + 0.04), v = V.clone().set(-0.1, -1.5, -0.08);
      b.ball.place(V, v, v.clone().set(2, 0, 1)); b.ballPosition.copy(V); b.ballPrevious.copy(V);
      Object.assign(m, { possession: 'loose', shotBy: 'player', lastShotBy: 'player', scored: null, shotOrigin: { x: pitch(m).x, z: pitch(m).z }, flightSeconds: 0 });
      function pitch(x) { return x.court.pitch; }
      g.rig.update = () => { g.camera.position.set(r.rimX + Math.sin(h) * dist, r.y + up, r.rimZ + Math.cos(h) * dist); g.camera.lookAt(r.rimX, r.y + look, r.rimZ); };
    }, [side, dist, up, look]);
    await settle(0.02);
    await series(name, frames, gap);
  };
  const before = await ev(() => window.game.basketball.snapshot().playerScore);
  await shot('kos-celek', 12, 0.08, 1.1, 4.4, 1.9, 1.75);
  assert.ok(await ev(() => window.game.basketball.snapshot().playerScore) > before, 'koš platí');
  await settle(2.5);
  await shot('kos-sitka', 10, 0.05, 0.9, 1.5, 3.35, 2.9);
  await ev(() => window.game.basketball.stop(true));
}
