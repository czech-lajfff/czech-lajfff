// Látka vrchlíku: ve vzduchu proti slunci, na zemi napůl ve stínu stromu, záhyby zblízka. Balení rukama má baleni.mjs.
import assert from 'node:assert/strict';
import { toLocal } from '../../../tools/lib/proj.mjs';

export default async function ({ ev, series, settle, goTo, day, quality }) {
  const [x, z] = toLocal(50.0979, 14.4175);
  await day();
  await goTo(x, z);
  await ev(([x, z]) => {
    const g = window.game, veh = g.vehicles, jump = veh.skydive, ground = g.terrain.heightAt(x, z), update = veh.update;
    jump.load({ tandemDone: true, best: null });
    g.player.mode = 'vehicle';
    jump.begin({ x, y: ground + 170, z, vx: 0, vy: 0, vz: 9, heading: 0.3 });
    const plane = veh.vehicles.find((v) => v.kind === 'plane');
    if (plane) plane.model.root.visible = false;
    veh.update = (dt) => { Object.assign(jump.state, { x, y: ground + 96, z, vx: 0, vy: -5, vz: 9, openFor: 5 }); jump.sync(dt || 1 / 60, 0); };
    window.canopy = () => { let m = null; g.scene.traverse((o) => { if (o.name === 'parachute' && o.visible) m = o; }); return m; };
    /** kamera pod vrchlíkem proti Slunci: `k` = kolik metrů od něj */
    window.against = (k, side) => { g.rig.update = () => { const p = g.player.pos, s = g.sky.lightDir, y = p.y + 4.4; g.camera.position.set(p.x - s.x * k + s.z * side, y - s.y * k, p.z - s.z * k - s.x * side); g.camera.lookAt(p.x, y - 0.8, p.z); }; };
    window.jumpEnd = () => { veh.update = update; jump.finish('cancel'); };
  }, [x, z]);
  await settle(0.6);
  for (const [name, k, side] of [['latka-proti-slunci', 9, 2.5], ['latka-svy', 3.2, 0.6]]) {
    await ev(([k, side]) => window.against(k, side), [k, side]);
    await settle(0.2);
    await series(name);
  }
  await ev(() => window.jumpEnd());

  // dosednutí na trávu u stromu, látka leží napůl ve stínu koruny
  const spot = [-270.3, -1116.4];
  await goTo(...spot);
  await ev(([x, z]) => {
    const g = window.game, p = g.player, jump = g.vehicles.skydive;
    p.mode = 'vehicle';
    jump.begin({ x, y: g.terrain.heightAt(x, z) + 170, z, vx: 0, vy: 0, vz: 9, heading: 0.3 });
    Object.assign(jump.state, { y: g.terrain.heightAt(x, z) + 2, vy: -2, vz: 1, openFor: 5 });
    const c = Math.cos(0.3), s = Math.sin(0.3);
    /** kamera v soustavě ležícího vrchlíku: [vpravo, nahoru, dopředu], cíl stejně */
    window.lie = (from, to) => { g.rig.update = () => { const o = window.canopy()?.position ?? p.pos, at = ([r, u, f]) => [o.x + r * c + f * s, o.y + u, o.z - r * s + f * c]; g.camera.position.set(...at(from)); g.camera.lookAt(...at(to)); }; };
    window.lie([-6.4, 3.6, -1.6], [0, 0.3, -1.9]);
  }, spot);
  await ev(async () => { for (let i = 0; i < 200 && window.game.vehicles.skydive.active; i++) await window.game.waitSim(0.05); });
  assert.equal(await ev(() => window.game.vehicles.skydive.active), false, 'skok skončil dosednutím');
  await ev(() => window.game.waitSim(2.2));
  await series('latka-na-zemi');
  await ev(() => window.lie([1.6, 1.35, -1.4], [0, 0.1, -3]));
  await settle(0.1);
  await series('latka-zblizka');
  const seen = await ev(() => { const m = window.canopy(); return m && [m.castShadow, m.receiveShadow, 'NYLON' in m.material.defines]; });
  console.log('vrchlík stín, příjem, nylon', JSON.stringify(seen));
  assert.deepEqual(seen, [true, true, quality === 'ultra']);
  // kolikrát se vrchlík za snímek kreslí v obraze a do stínových map
  const calls = await ev(async () => {
    const m = window.canopy(), { onBeforeRender, onBeforeShadow } = m, n = { obraz: 0, stin: 0 };
    m.onBeforeRender = function (...a) { n.obraz++; return onBeforeRender.apply(this, a); };
    m.onBeforeShadow = function (...a) { n.stin++; return onBeforeShadow.apply(this, a); };
    const g = window.game, frame = g.frame;
    let frames = 0;
    g.frame = function (...a) { frames++; return frame.apply(this, a); };
    while (frames < 6) await new Promise((r) => setTimeout(r, 20));
    delete g.frame; delete m.onBeforeRender; delete m.onBeforeShadow;
    return { obraz: n.obraz / frames, stin: n.stin / frames };
  });
  console.log('volání vrchlíku na snímek', JSON.stringify(calls));
}
