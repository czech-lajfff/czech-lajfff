import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { Zoo } from '../../src/attractions/Zoo';
import { pointInRing } from '../../src/core/util';
import { decodeTile } from '../../src/data/worldCodec.mjs';

it.each([false, true])('výstup z lanovky v zoo je mimo budovy a lze nastoupit zpět (nahoru %s)', up => {
  const { buildings } = decodeTile(readFileSync('public/data/world/t_-3_-7.bin'));
  const pos = new Vector3(), offerInteraction = vi.fn();
  const player = { pos, sync() {}, avatar: { animate() {} }, spawn(x: number, z: number) { pos.set(x, 0, z); } };
  const zoo = Object.assign(Object.create(Zoo.prototype), {
    site: { obj: {}, update() {} }, liftY: { a: -5, b: 43 }, ride: { up, s: up ? .999 : .001 },
    checkT: 1, animate() {}, feedingNotices() {},
    a: { ctx: { player, offerInteraction, rig: { target: new Vector3(), setMode() {} }, hud: { notify() {} } } },
  });
  zoo.update(1);
  expect(zoo.riding).toBe(false);
  expect(buildings.filter(b => pointInRing(pos.x, pos.z, b.p)).map(b => b.id)).toEqual([]);
  zoo.update(.01);
  expect(offerInteraction).toHaveBeenCalledOnce();
});
