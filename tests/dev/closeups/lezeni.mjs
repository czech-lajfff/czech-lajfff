// Lezení na stěně na Strahově: šest snímků po 0,2 s při přehmatech, detail rukou, nohou a sedáku.
import assert from 'node:assert/strict';

export default async function ({ page, ev, series, settle, goTo, day }) {
  const site = await ev(async () => (await import('/src/data/climbingSites.ts')).STRAHOV_CLIMBING_WALL);
  await day();
  await goTo(site.entryX, site.entryZ, Math.PI);
  await page.waitForFunction(() => !!window.game.scene.getObjectByName('climbing-wall-holds'), null, { timeout: 180_000 });
  const start = (index) => ev(async (index) => {
    const { WALL_CLIMB_ROUTES } = await import('/src/sports/climbingLogic.ts');
    const g = window.game;
    g.climbing.startRoute('wall', WALL_CLIMB_ROUTES[index]);
    // sílu při snímcích neubírá, kroky jdou hned po sobě
    g.input.setVirtual('KeyW', 1);
    const update = g.climbing.update.bind(g.climbing);
    g.climbing.update = (dt) => { const s = g.climbing.current; if (s?.phase === 'climbing') { s.moveWasDown = false; s.attempt = { ...s.attempt, reserve: 90 }; } update(dt); };
    window.climbEnd = () => { delete g.climbing.update; g.input.setVirtual('KeyW', 0); g.climbing.clearSession(); };
    return g.climbing.active;
  }, index);
  assert.ok(await start(1), 'pokus začal');
  await ev(() => window.aim(() => Math.PI, 2.2, 2.6, 1.6, 0.95));
  await settle(8);
  await series('lezeni-prehmat', 6, 0.2);
  await ev(() => window.aim(() => Math.PI, 1.62, 2.6, 1.1, 1));
  await settle(0.2);
  await series('lezeni-bok', 6, 0.2);
  for (const [name, turn, dist, up, look] of [['lezeni-ruce', 1.9, 1.25, 1.9, 1.55], ['lezeni-nohy', 2.0, 1.3, 0.7, 0.25], ['lezeni-sedak', 1.5, 1.2, 1.15, 0.95], ['lezeni-zezadu', 2.9, 2.4, 1.3, 1]]) {
    await ev((a) => window.aim(() => Math.PI, ...a), [turn, dist, up, look]);
    await settle(0.1);
    await series(name);
  }
  // převis
  await settle(26);
  await ev(() => window.aim(() => Math.PI, 1.9, 2.8, 0.6, 1));
  await settle(0.1);
  await series('lezeni-previs', 3, 0.4);
  await ev(() => window.climbEnd());
}
