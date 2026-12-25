// Stolní tenis ve Stromovce: pálka v ruce z obou stran, střeh a osm snímků přes jeden úder.
import assert from 'node:assert/strict';
import { toLocal } from '../../../tools/lib/proj.mjs';

export default async function ({ page, ev, series, save, settle, goTo, day }) {
  const [x, z] = toLocal(50.1095461, 14.4205578);
  await day();
  await goTo(x, z + 3);
  await page.waitForFunction(() => window.game.tableTennis?.tables.size > 0, null, { timeout: 180_000 });
  await ev(([x, z]) => {
    const g = window.game, tt = g.tableTennis, t = [...tt.tables.values()].sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
    g.player.spawn(t.x + Math.sin(t.heading) * 2.4, t.z + Math.cos(t.heading) * 2.4, t.heading + Math.PI);
    tt.start(t, 'hard');
  }, [x, z]);
  assert.ok(await ev(() => window.game.tableTennis.active), 'zápas běží');
  const base = () => ev(() => { const g = window.game, tt = g.tableTennis; window.base = tt.table.heading + Math.PI; window.base2 = tt.table.heading; });
  await base();
  await settle(1);
  // hráč podává: míček v levé dlani, pálka připravená
  for (const [name, turn, dist, up, look] of [['tenis-ruka-vpredu', 0.5, 1.15, 1.25, 1.0], ['tenis-ruka-zprava', -1.3, 1.15, 1.3, 1.0], ['tenis-podani', 0.9, 2.1, 1.5, 0.95]]) {
    await ev((a) => window.aim(() => window.base, ...a), [turn, dist, up, look]);
    await settle(0.1);
    await series(name);
  }
  // střeh bez míčku: podává soupeř
  await ev(() => { const tt = window.game.tableTennis; tt.match.server = 1 - tt.playerSide; tt.aiDelay = 9; });
  await ev(() => window.aim(() => window.base, 0.8, 2.1, 1.5, 0.95));
  await settle(1);
  await series('tenis-streh');
  // výměna: hráč odehrává sám, série začne těsně před jeho úderem
  await ev(() => window.aim(() => window.base, 1.25, 2.6, 1.55, 0.95));
  const frames = await ev(async () => {
    const g = window.game, tt = g.tableTennis, shots = [];
    tt.aiDelay = 0;
    const update = tt.update.bind(tt);
    let start = 0;
    tt.update = (dt) => {
      const b = tt.ball;
      if (!start && b && b.lastBounceSide === tt.playerSide && b.lastHitter !== tt.playerSide && Math.abs(b.z) > 0.7) { tt.swingRequested = true; start = g.simTime; }
      update(dt);
    };
    for (let i = 0; i < 1200 && !start; i++) await g.waitSim(1 / 60 - 1e-4);
    for (let i = 0; i < 8; i++) { shots.push(g.renderer.domElement.toDataURL('image/jpeg', 0.92)); await g.waitSim(0.05 - 1e-4); }
    delete tt.update;
    return start ? shots : [];
  });
  assert.equal(frames.length, 8, 'hráč úder odehrál');
  save('tenis-uder', frames);
  await ev(() => window.aim(() => window.base2, 1.0, 2.4, 1.5, 0.95));
  await ev(() => { const g = window.game, tt = g.tableTennis; g.rig.update = () => { if (!tt.ai) return; const a = tt.ai.root.position, h = window.base2 + 1.0; g.camera.position.set(a.x + Math.sin(h) * 2, a.y + 1.5, a.z + Math.cos(h) * 2); g.camera.lookAt(a.x, a.y + 1, a.z); }; });
  await settle(0.2);
  await series('tenis-souper');
  await ev(() => window.game.tableTennis.finish('cancelled', false));
}
