// Oblečení obránce v basketbalu v teple a v chladu.
import { toLocal } from '../../../tools/lib/proj.mjs';

export default async function ({ page, ev, series, settle, goTo, day, quality }) {
  await day();
  // obránce v teple a v chladu
  await ev(() => window.game.physics.loadAfterFrame());
  await page.waitForFunction(() => window.game.physics.ready, null, { timeout: 180_000 });
  await goTo(...toLocal(50.099697, 14.450633));
  const court = await page.waitForFunction(() => [...window.game.pitchFurniture.basketballCourts.values()].flat()[0], null, { timeout: 180_000 });
  const { pitch } = await court.jsonValue();
  for (const [name, temp] of [['teplo', 24], ['chlad', 4]]) {
    await goTo(pitch.x, pitch.z, pitch.h);
    await ev((temp) => { Object.defineProperty(window.game.city.weather, 'temp', { configurable: true, get: () => temp, set: () => {} }); }, temp);
    await page.waitForFunction(() => window.game.offers.some((o) => /basketbal/i.test(o.label)), null, { timeout: 60_000 });
    await ev(() => window.game.input.press('KeyE'));
    await page.waitForFunction(() => window.game.basketball.active, null, { timeout: 60_000 });
    await ev(() => {
      const g = window.game, o = g.basketball.opponent.root;
      g.rig.update = () => { if (g.basketball.match) g.basketball.match.stealSeconds = 0; const p = o.position, a = o.rotation.y + 0.8; g.camera.position.set(p.x + Math.sin(a) * 2.5, p.y + 1.3, p.z + Math.cos(a) * 2.5); g.camera.lookAt(p.x, p.y + 0.9, p.z); };
    });
    if (quality === 'ultra') await page.waitForFunction(() => window.game.basketball.opponent.ultra, null, { timeout: 120_000 });
    await settle(1);
    await series('obrance-' + name);
    await ev(() => window.game.basketball.stop(true));
  }
}
