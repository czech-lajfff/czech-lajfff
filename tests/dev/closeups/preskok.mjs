// Přeskok skutečné lavičky na Letné v běhu, z boku a zezadu po 0,06 s.
import assert from 'node:assert/strict';

export default async function ({ ev, series, settle, goTo, day }) {
  await day();
  await goTo(-560, 330);
  // prázdné lavičky: přes sedícího se neskáče
  await ev(() => { const s = window.game.seated; s.update = () => {}; s.clear(); });
  const spot = await ev(async () => {
    const { FURN_KINDS } = await import('/src/data/worldCodec.mjs');
    const g = window.game, bench = FURN_KINDS.indexOf('bench');
    for (const { data } of g.world.tiles.values()) for (let i = 0; i < (data.furn?.length ?? 0); i += 4) {
      if (data.furn[i + 2] !== bench) continue;
      const [x, z, , yaw] = data.furn.slice(i, i + 4);
      // zezadu přes opěradlo: rozběh proti směru, kterým se z lavičky dívá
      for (const h of [yaw, yaw + Math.PI]) {
        const sx = x - Math.sin(h) * 4, sz = z - Math.cos(h) * 4, y = g.collision.groundAt(sx, sz).y;
        const clear = [0, 1, 2].every((d) => !g.collision.resolve(sx + Math.sin(h) * d, sz + Math.cos(h) * d, 0.4, y + 0.1).hit);
        const px = x - Math.sin(h) * 1.1, pz = z - Math.cos(h) * 1.1;
        if (clear && g.collision.vaultTarget(px, pz, y, h)) return { sx, sz, h };
      }
    }
    return null;
  });
  assert.ok(spot, 'v okolí je lavička, kterou jde přeskočit');
  await goTo(spot.sx, spot.sz, spot.h);
  for (const [name, turn, dist, up] of [['preskok-bok', Math.PI / 2, 3.4, 1.1], ['preskok-zezadu', Math.PI - 0.6, 3.2, 1.7]]) {
    await ev(([s, turn, dist, up]) => {
      const g = window.game, p = g.player;
      p.spawn(s.sx, s.sz, s.h); g.rig.yaw = s.h;
      window.aim(() => s.h, turn, dist, up, 0.95);
      g.input.setVirtual('KeyW', 1); g.input.setVirtual('ShiftLeft', 1);
      const update = p.update.bind(p);
      window.vaulted = false;
      p.update = (...a) => { window.vaulted ||= p.moveState === 'vault'; if (p.moveState !== 'vault' && p.onGround && g.collision.vaultTarget(p.pos.x, p.pos.z, p.pos.y, p.heading, 0.95)) g.input.press('Space'); update(...a); };
      window.leap = () => { delete p.update; };
    }, [spot, turn, dist, up]);
    await settle(0.42);
    await series(name, 14, 0.06);
    assert.ok(await ev(() => window.vaulted), name);
    await ev(() => { window.leap(); const g = window.game; g.input.setVirtual('KeyW', 0); g.input.setVirtual('ShiftLeft', 0); });
    await settle(0.3);
  }
  await ev(() => { delete window.game.seated.update; });
}
