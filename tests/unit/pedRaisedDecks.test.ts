// Chodci u zvednutých a zúžených desek na vydaných datech: Záběhlická pod Jižní spojkou a Liberecká.
import { expect, it } from 'vitest';
import { pedRig } from './support/pedRig';
import { walkers } from './support/pedWorld';

it('mostní trasa zůstane na desce 10 m, i když cizí deska leží v 11,5 m', () => {
  const { ctx, peds } = pedRig(0, 0);
  ctx.collision.feetAt = () => 11.5;
  ctx.collision.bridges.deckAt = (_x, _z, _bore, id) => (id === 7 ? 10 : 11.5);
  const rig = peds as unknown as { groundY(p: unknown, x: number, z: number): number };
  expect(rig.groundY({ src: { road: { id: 7 } }, bridge: true }, 0, 0)).toBe(10);
});

it('mostní trasy pod vyšším mostem zůstávají na vlastní desce', async () => {
  const { peds, sources, ctx } = await walkers(4125, 3500);
  let points = 0;
  for (const id of [143766529, 143766536, 189614050]) {
    for (const path of sources.filter((s) => s.road?.id === id).flatMap((s) => peds.build(s))) {
      for (let u = 0; u <= path.len; u += 0.5) {
        const q = peds.sample(path, u), own = ctx.collision.bridges.deckAt(q.x, q.z, undefined, id);
        if (own === null) continue;
        points++;
        expect(Math.abs(peds.groundY(path, q.x, q.z) - own), `way ${id} @${q.x.toFixed(1)},${q.z.toFixed(1)}`).toBeLessThan(0.05);
      }
    }
  }
  expect(points).toBeGreaterThan(10);
}, 120_000);

it('chodník zúžené desky na Liberecké nevede po zemi vedle ní', async () => {
  const id = 13133975;
  const { peds, sources, ctx } = await walkers(3300, -3345);
  let points = 0;
  for (const path of sources.filter((s) => s.road?.id === id).flatMap((s) => peds.build(s))) {
    for (let u = 0; u <= path.len; u += 0.5) {
      const q = peds.sample(path, u);
      // vnitřek mostu, kde je deska metry nad zemí
      if (q.x < 3255 || q.x > 3300) continue;
      points++;
      expect(ctx.collision.bridges.deckAt(q.x, q.z, undefined, id), `@${q.x.toFixed(1)},${q.z.toFixed(1)}`).not.toBeNull();
    }
  }
  expect(points).toBeGreaterThan(50);
}, 120_000);
