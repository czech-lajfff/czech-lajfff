// Balení vrchlíku rukama: chůze k látce, shrnování vkleče, plnění vaku, zvednutí a vak na zádech.
import assert from 'node:assert/strict';

export default async function ({ page, ev, series, settle, goTo, day }) {
  await day();
  // dosednutí na trávu u stromu
  const spot = [-270.3, -1116.4];
  await goTo(...spot);
  await ev(([x, z]) => {
    const g = window.game, p = g.player, jump = g.vehicles.skydive;
    jump.load({ tandemDone: true, best: null });
    window.canopy = () => { let m = null; g.scene.traverse((o) => { if (o.name === 'parachute' && o.visible) m = o; }); return m; };
    p.mode = 'vehicle';
    jump.begin({ x, y: g.terrain.heightAt(x, z) + 170, z, vx: 0, vy: 0, vz: 9, heading: 0.3 });
    Object.assign(jump.state, { y: g.terrain.heightAt(x, z) + 2, vy: -2, vz: 1, openFor: 5 });
    const c = Math.cos(0.3), s = Math.sin(0.3);
    /** kamera v soustavě ležícího vrchlíku: [vpravo, nahoru, dopředu], cíl stejně */
    window.lie = (from, to) => { g.rig.update = () => { const o = (window.lying ??= window.canopy()?.position.clone()) ?? p.pos, at = ([r, u, f]) => [o.x + r * c + f * s, o.y + u, o.z - r * s + f * c]; g.camera.position.set(...at(from)); g.camera.lookAt(...at(to)); }; };
    window.lie([-6.4, 3.6, -1.6], [0, 0.3, -1.9]);
  }, spot);
  await ev(async () => { for (let i = 0; i < 200 && window.game.vehicles.skydive.active; i++) await window.game.waitSim(0.05); });
  assert.equal(await ev(() => window.game.vehicles.skydive.active), false, 'skok skončil dosednutím');
  // balení: chůze k látce, shrnování vkleče, plnění vaku, zvednutí a vak na zádech; kamera z boku
  await ev(() => window.game.waitSim(3.7));
  await ev(() => { window.lying = null; window.lie([3.6, 1.35, -0.9], [0, 0.5, -1.7]); });
  await page.waitForFunction(() => window.game.offers.some((o) => /padák/i.test(o.label)), null, { timeout: 120_000 });
  await ev(() => window.game.offers.find((o) => /padák/i.test(o.label)).action());
  await settle(0.5);
  await series('baleni-chuze', 6, 0.3);
  await ev(async () => { const j = window.game.vehicles.skydive; for (let i = 0; i < 200 && j.packed < 0.7; i++) await window.game.waitSim(0.05); });
  assert.equal(await ev(() => window.game.player.workPose), 'kneel', 'skokan u látky klekl');
  /** přeskočí nudnou část práce, pohyb kolem okamžiku běží dál */
  const at = async (t) => { await ev((t) => { window.game.vehicles.skydive.packed = t; }, t); await settle(0.15); };
  await series('baleni-zaber', 9, 0.4);
  for (const [name, t] of [['shrnuti-1', 12.4], ['shrnuti-2', 27.6], ['shrnuti-3', 44.6]]) { await at(t); await series('baleni-' + name); }
  await ev(() => window.lie([2.3, 1.15, -1.5], [0, 0.35, -2.15]));
  await at(47.2);
  await series('baleni-vak', 6, 1.8);
  await at(60.8);
  await series('baleni-zatazeni', 4, 0.9);
  await ev(() => window.lie([2.6, 1.4, -1.2], [0, 0.8, -2]));
  await at(64.4);
  await series('baleni-zvednuti', 9, 0.32);
  await settle(0.4);
  await series('baleni-hotovo');
  await ev(() => window.lie([1.5, 1.5, -0.1], [0, 0.95, -1.9]));
  await settle(0.1);
  await series('baleni-na-zadech');
  assert.equal(await ev(() => window.canopy()), null, 'látka je ve vaku');
}
