import { expect, it } from 'vitest';
import type { Seg } from '../../src/world/Collision';
import { cutLanes } from '../../src/world/laneCuts';

const seg = (z: number): Seg => ({ ax: -5, az: z, bx: 5, bz: z, base: 10, endBase: 10, top: 11, topB: 11, deckGuard: true, id: -1 });

it('řez v pruhu se promítne do všech skupin a neřezané zábrany zůstanou týmž objektem', () => {
  const cut = seg(0), beside = seg(3), all = [cut, beside], group = [cut, beside];
  // osa jízdy napříč přes x = 0 od z = -2 do 2; druhá zábrana leží v předvýběru, ale mimo šířku auta
  cutLanes([all, group], [[0, -2, 0, 2, 10]]);
  expect(all).toHaveLength(3);
  expect(all).toContain(beside);
  expect(group).toHaveLength(3);
  for (const [i, g] of group.entries()) expect(g).toBe(all[i]);
  expect(all.filter((g) => g !== beside).every((g) => Math.min(Math.abs(g.ax), Math.abs(g.bx)) >= .9)).toBe(true);
});
