// Paddleboard u Žlutých lázní: záběr z boku, výměna stran zepředu, klek a stopa za prknem.
import assert from 'node:assert/strict';
import { toLocal } from '../../../tools/lib/proj.mjs';

export default async function ({ page, ev, series, settle, goTo, day }) {
  await day();
  await goTo(...toLocal(50.0515, 14.4145));
  await ev(() => {
    const g = window.game, v = g.vehicles.vehicles.find((q) => q.kind === 'paddleboard');
    v.rentalUntil = g.time.abs + 3600;
    g.player.spawn(v.pos.x + 0.25, v.pos.z + 0.2, v.heading);
  });
  await settle(0.3);
  await ev(() => window.game.input.press('KeyF'));
  await settle(0.3);
  if (await ev(() => window.game.hud.dialogOpen)) await page.locator('#dialog .opts button').first().click();
  await page.waitForFunction(() => window.game.vehicles.current?.kind === 'paddleboard', null, { timeout: 30_000 });
  await ev(() => { window.game.input.setVirtual('KeyW', 1); window.board = window.game.vehicles.current; });
  /** kamera u prkna; `count` a `phase` nastaví začátek řady */
  const shoot = async (name, frames, gap, count, phase, side, ...cam) => {
    await ev(([count, phase, side, cam]) => {
      const v = window.board;
      window.aim(() => v.heading, ...cam);
      Object.assign(v, { strokeCount: count, strokePhase: phase, strokeSide: side });
    }, [count, phase, side, cam]);
    await settle(0.02);
    await series(name, frames, gap);
    assert.equal(await ev(() => window.game.vehicles.current?.kind), 'paddleboard', name);
  };
  await settle(2.5);
  await shoot('sup-zaber', 8, 0.2, 0, 0.05, -1, -Math.PI / 2, 3.2, 1.3, 0.95);
  await shoot('sup-vymena', 8, 0.15, 3, 0.6, -1, 0.5, 3.6, 1.5, 0.95);
  await shoot('sup-ruce', 1, 0.1, 0, 0.35, -1, -1, 1.7, 1.5, 1.1);
  await shoot('sup-stopa', 1, 0.1, 0, 0.3, -1, Math.PI + 0.35, 8, 3.2, 0.3);
  await ev(() => window.game.input.press('KeyV'));
  await settle(1);
  await shoot('sup-klek', 8, 0.2, 3, 0.1, -1, 0.9, 2.9, 1.3, 0.65);
  await ev(() => window.game.input.setVirtual('KeyW', 0));
}
