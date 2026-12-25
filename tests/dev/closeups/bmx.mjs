// BMX na Pražačce: šlapání z boku, skok, ruce na gripech a nohy na pedálech.
import assert from 'node:assert/strict';

export default async function ({ page, ev, series, settle, goTo, day }) {
  const [x, z] = await ev(async () => {
    const [{ anchor }, { PUMP_TRACK }] = await Promise.all([import('/src/world/skatepark.ts'), import('/src/world/bmxCourse.ts')]);
    return [anchor[0] + PUMP_TRACK.x + PUMP_TRACK.rx - 0.55, anchor[1] + PUMP_TRACK.z - 0.55];
  });
  await day();
  await goTo(x, z, 0);
  await page.waitForFunction(() => !!window.game.collision.sportSurface && !!window.game.scene.getObjectByName('bmx-course'), null, { timeout: 180_000 });
  await ev(() => window.game.input.press('KeyN'));
  await settle(0.3);
  assert.ok(await ev(() => window.game.bmx.riding), 'jezdec sedí na BMX');
  await ev(([x, z]) => {
    const g = window.game;
    /** vrátí kolo na začátek rovného úseku s rychlostí `speed` */
    window.ride = (speed) => { const m = g.bmx.motion; Object.assign(m, { x: x - 1.6, z: z - 3, h: 0, speed, phase: 'roll', vy: 0 }); m.y = g.collision.groundAt(m.x, m.z, m.y + 0.5).y; g.player.pos.set(m.x, m.y, m.z); };
    window.side = (...a) => window.aim(() => g.bmx.motion?.h ?? 0, ...a);
  }, [x, z]);
  const ride = (speed, pedal) => ev(([v, w]) => { window.ride(v); window.game.input.setVirtual('KeyW', w ? 1 : 0); }, [speed, pedal]);
  const riding = async (what) => assert.ok(await ev(() => !!window.game.bmx.motion && !window.game.player.ragdollActive), what);
  for (const [name, count, ...cam] of [['bmx-slape', 6, Math.PI / 2, 2.7, 1.1, 0.75], ['bmx-zepredu', 1, 0.6, 2.4, 1.3, 0.8], ['bmx-ruce', 1, 0.8, 1.35, 1.35, 0.95], ['bmx-pedaly', 1, 1.35, 1.3, 0.65, 0.3]]) {
    await ride(2.6, true);
    await ev((a) => window.side(...a), cam);
    await settle(0.35);
    await series(name, count, 0.1);
    await riding(name);
  }
  await ride(5, false);
  await ev(() => { window.side(Math.PI / 2, 3.2, 1, 0.9); });
  await settle(0.1);
  await ev(() => window.game.input.press('Space'));
  await series('bmx-skok', 6, 0.1);
  await riding('skok');
  await ev(() => { window.game.input.setVirtual('KeyW', 0); window.game.bmx.stop(); });
}
