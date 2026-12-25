// Vesla pramičky: celý záběr zezadu shora a z boku, zastavení u břehu.
import assert from 'node:assert/strict';
import { toLocal } from '../../../tools/lib/proj.mjs';

export default async function ({ page, ev, series, settle, goTo, day, quality }) {
  await day();
  await goTo(...toLocal(50.0793436, 14.4122267));
  await ev(() => {
    const g = window.game, v = g.vehicles.vehicles.find((q) => q.kind === 'rowboat');
    v.rentalUntil = g.time.abs + 3600;
    g.player.spawn(v.pos.x + 0.25, v.pos.z + 0.2, v.heading);
  });
  await settle(0.3);
  await ev(() => window.game.input.press('KeyF'));
  await settle(0.3);
  if (await ev(() => window.game.hud.dialogOpen)) await page.locator('#dialog .opts button').first().click();
  await page.waitForFunction(() => window.game.vehicles.current?.kind === 'rowboat', null, { timeout: 30_000 });
  const depth = () => ev(() => { const g = window.game, v = g.vehicles.current; return g.terrain.waterLevelAt(v.pos.x, v.pos.z) - g.terrain.heightAt(v.pos.x, v.pos.z); });
  assert.ok(await depth() >= 0.5, `loď začíná na hloubce ${await depth()} m`);
  await ev(() => { window.game.input.setVirtual('KeyW', 1); window.board = window.game.vehicles.current; });
  await settle(2);
  // celý záběr zezadu shora: ruce na rukojetích uvnitř lodi
  const count = quality === 'ultra' ? 8 : 4;
  for (const [name, turn, dist, up] of [['zaber', 0.12, 1.9, 2.3], ['zaber-bok', 1.1, 2.4, 1.6]]) {
    await ev(([turn, dist, up]) => window.aim(() => window.board.heading, turn, dist, up, 0.6), [turn, dist, up]);
    for (let i = 0; i < count; i++) {
      await ev((phase) => { const v = window.board; v.strokePhase = phase; v.strokeActive = true; v.oars.update(Infinity, { phase, count: 0, side: 0, active: true }); }, i / count);
      await series(`${name}-${i + 1}`, 1, 0.02);
    }
  }
  // na břeh: loď se natočí k ostrovu a musí zůstat na vodě
  await ev(() => { window.board.heading = Math.PI / 2; window.aim(() => window.board.heading, 0.9, 7, 3, 0.4); });
  await settle(6);
  await series('vesla-breh');
  assert.ok(await depth() >= 0.3, `u břehu má loď pod sebou ${await depth()} m`);
  await ev(() => window.game.input.setVirtual('KeyW', 0));
}
