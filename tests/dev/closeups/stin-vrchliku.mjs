// Kolikrát se ležící vrchlík kreslí do stínových map: v žádném snímku víc než jednou, ani na okraji podrobné mapy (Ultra).
import assert from 'node:assert/strict';

export default async function ({ ev, goTo, day }) {
  await day();
  const spot = [-270.3, -1116.4];
  await goTo(...spot);
  await ev(([x, z]) => {
    const g = window.game, p = g.player, jump = g.vehicles.skydive;
    jump.load({ tandemDone: true, best: null }); p.mode = 'vehicle';
    jump.begin({ x, y: g.terrain.heightAt(x, z) + 170, z, vx: 0, vy: 0, vz: 9, heading: 0.3 });
    Object.assign(jump.state, { y: g.terrain.heightAt(x, z) + 0.5, vy: -2, vz: 1, openFor: 5 });
  }, spot);
  await ev(async () => { const j = window.game.vehicles.skydive; for (let i = 0; i < 200 && j.active; i++) await window.game.waitSim(0.05); await window.game.waitSim(2); });
  await ev(() => {
    const g = window.game, mesh = g.scene.getObjectByName('parachute'), own = mesh.onBeforeShadow;
    let drawn = [];
    mesh.onBeforeShadow = function (...a) { drawn.push(Math.round(a[3].right - a[3].left)); own.apply(this, a); };
    const frame = () => new Promise((done) => requestAnimationFrame(() => done()));
    /** šířky map (m), do kterých se vrchlík kreslil, po snímcích */
    window.shadowDraws = async (far) => {
      window.aim(() => g.player.heading, 0.9, far, 2, 1);
      await frame(); await frame();
      const frames = [];
      for (let i = 0; i < 3; i++) { drawn = []; await frame(); frames.push(drawn); }
      return frames;
    };
  });
  const rows = [];
  for (const far of [4, 10, 16, 22, 26, 28, 30, 34, 45]) {
    const frames = await ev((far) => window.shadowDraws(far), far);
    rows.push(Math.max(...frames.map((f) => f.length)));
    console.log(`stín vrchlíku, kamera ${far} m: šířky map po snímcích ${JSON.stringify(frames)}`);
  }
  assert.ok(rows.some((n) => n > 0), 'vrchlík stín kreslí');
  assert.ok(rows.every((n) => n <= 1), 'vrchlík se do stínu kreslí nejvýš jednou za snímek');
}
