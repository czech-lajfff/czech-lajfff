// Pohyblivá překážka (loď) hlásí změnu s příznakem, aby hlídači stálých překážek nezačínali v každém snímku znovu.
import { expect, it } from 'vitest';
import { Collision } from '../../src/world/Collision';

it('addSegs předá posluchačům, zda se překážka pohybuje', () => {
  const collision = new Collision({ heightAt: () => 0, bbox: { minX: 0, minZ: 0, maxX: 10, maxZ: 10 } } as never, { walls: [] } as never), seen: unknown[] = [];
  collision.onAdded.push((x0, z0, x1, z1, moving) => seen.push([x0, z0, x1, z1, moving]));
  const segs = [{ ax: 1, az: 2, bx: 3, bz: 4, base: 0, top: 1, id: -1 }];
  collision.addSegs('stálá', segs);
  collision.addSegs('loď', segs, true);
  expect(seen).toEqual([[1, 2, 3, 4, false], [1, 2, 3, 4, true]]);
});
