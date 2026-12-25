// Klasický krok na běžkách z boku: osm snímků po 0,1 s.
import assert from 'node:assert/strict';

export default async function ({ page, ev, series, settle, goTo, day }) {
  const x = -1027.4, z = -2024, yaw = -2.5;
  await day(true);
  // se skutečným počasím bez měření sníh neplatí a běžky se nestáhnou
  await ev(() => { const g = window.game; g.setSettings({ ...g.settings, weather: 'climate' }); });
  await goTo(x, z, yaw);
  await page.waitForFunction(() => !!window.game.skiing, null, { timeout: 180_000 });
  await ev(() => { const g = window.game; g.skiing.load(g.time.abs + 86400); });
  await settle(0.3);
  await page.keyboard.press('KeyE');
  await settle(0.3);
  assert.ok(await ev(() => !!window.game.skiing.motion), 'běžky jsou nasazené');
  await ev(() => { const g = window.game; g.input.setVirtual('KeyW', 1); window.aim(() => g.skiing.motion?.yaw ?? 0, Math.PI / 2, 2.8, 1.2, 0.85); });
  await settle(1.5);
  await series('bezky-bok', 8, 0.1);
  assert.ok(await ev(() => !!window.game.skiing.motion), 'jízda během série trvá');
  await ev(() => { window.game.input.setVirtual('KeyW', 0); window.game.skiing.motion.speed = 0; });
  await settle(0.3);
  await page.keyboard.press('KeyE');
  await settle(0.3);
}
