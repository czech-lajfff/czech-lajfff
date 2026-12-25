// Celetná ze street-shots.mjs, tentokrát stejní chodci 5 m od objektivu:
// pohyb o stejnou dráhu přes produkční PedRender (ne náhodný kolemjdoucí).
import { pos, shootViews } from './lib/fixed-views.mjs';

await shootViews({
  views: [['celetna', 50.08714, 14.4251, 50.08722, 14.4232, 0.05, 0.08]],
  states: [{ label: 'leto', date: '2026-07-15', hour: 13 }, { label: 'zima', date: '2026-01-15', hour: 13 }],
  out: pos[0] ?? 'test-results/wardrobe', settle: 1,
  prepareView: (page, _, state) => page.evaluate(async (summer) => {
    const { generatePerson } = await import('/src/people/generator.ts');
    const { STATE } = await import('/src/people/rig.ts');
    const g = window.game, sys = g.city.peds, yaw = g.rig.yaw, origin = g.player.pos;
    const weather = { temp: summer ? 27 : -5, month: summer ? 7 : 1 };
    sys.update = () => {};
    const walkers = [1, 23, 12, 7, 19].map((seed, i) => {
      const side = i - 2, dist = 5 + Math.abs(side) * 0.25;
      const x = origin.x + Math.sin(yaw) * dist + Math.cos(yaw) * side;
      const z = origin.z + Math.cos(yaw) * dist - Math.sin(yaw) * side;
      return { x, z, y: g.terrain.heightAt(x, z), h: yaw + 2.8, look: generatePerson(seed, weather),
        seed, state: STATE.WALK, umbrella: false, umbrellaColor: 0, draw: null };
    });
    sys.view.write(walkers, false, 0.016, g.camera.position);
    for (const p of walkers) { p.x += Math.sin(p.h) * 0.3; p.z += Math.cos(p.h) * 0.3; }
    sys.view.write(walkers, false, 0.016, g.camera.position);
    if (!walkers.every(p => p.draw?.id >= 0)) throw new Error('Chybí postava v dávce');
  }, state.label === 'leto'),
});
