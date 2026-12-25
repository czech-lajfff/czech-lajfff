// Po dosednutí tandemu: instruktor drží poutka, odepne cestujícího, dojde k vrchlíku, sbalí ho a vezme na záda.
import assert from 'node:assert/strict';

export default async function ({ ev, series, goTo, day, quality, page }) {
  await day();
  const spot = [-270.3, -1116.4];
  await goTo(...spot);
  await ev(async ([x, z]) => {
    const g = window.game, p = g.player, jump = g.vehicles.skydive;
    jump.reset(); jump.load({ tandemDone: false, best: null }); p.mode = 'vehicle';
    window.longest = 0; let last = 0; window.meter = true;
    const tick = (now) => { if (last) window.longest = Math.max(window.longest, now - last); last = now; if (window.meter) requestAnimationFrame(tick); };
    // v letadle se postava instruktora připraví předem
    jump.equipment.prepare(p.avatar);
    for (let i = 0; i < 400 && !jump.equipment.tandem; i++) { await g.waitSim(0.1); jump.equipment.prepare(p.avatar); }
    requestAnimationFrame(tick);
    jump.begin({ x, y: g.terrain.heightAt(x, z) + 170, z, vx: 0, vy: 0, vz: 9, heading: 0.3 });
    await g.waitSim(0.4); window.meter = false;
    Object.assign(jump.state, { x, z, y: g.terrain.heightAt(x, z) + 5, vy: -3, vz: 1, openFor: 5 });
    window.aim(() => p.heading, 1.35, 3.6, 1.6, 0.95);
    for (let i = 0; i < 200 && jump.active; i++) await g.waitSim(0.03);
  }, spot);
  if (quality === 'ultra') assert.ok(await ev(() => window.game.vehicles.skydive.instructor.avatar.detailed !== null), 'instruktor je podrobný');
  console.log('nejdelší snímek při výskoku (ms, softwarové vykreslení)', await ev(() => Math.round(window.longest)));
  await series('instruktor-dosednuti', 8, 0.4);
  const at = (s) => ev(async (s) => { const g = window.game, i = g.vehicles.skydive.instructor; for (let k = 0; k < 400 && i.at === 'walk'; k++) await g.waitSim(0.05); if (s > i.packed) i.packed = s; await g.waitSim(0.1); }, s);
  await series('instruktor-chuze', 4, 0.45);
  await at(0); await ev(() => { const g = window.game, i = g.vehicles.skydive.instructor; g.rig.update = () => { const p = i.position, a = i.heading - 1.1; g.camera.position.set(p.x + Math.sin(a) * 3.2, p.y + 1.6, p.z + Math.cos(a) * 3.2); g.camera.lookAt(p.x, p.y + 0.8, p.z); }; });
  await at(20); await series('instruktor-baleni', 4, 0.9);
  await at(64.2); await series('instruktor-vak', 12, 0.42);
  await ev(() => window.game.waitSim(1.5)); await series('instruktor-hotovo');
  assert.equal(await ev(() => window.game.vehicles.skydive.instructor.finished), true, 'vrchlík je sbalený');
}
