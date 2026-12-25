import { describe, expect, it } from 'vitest';
import { InteriorCollision } from './InteriorCollision';
import { leaf, partitions, room, spawn } from './missionPlan';

describe('chodba a obytné pokoje', () => {
  for (const side of [-1,1]) it('průchod na straně '+side+' otevře jen dveřní křídlo', () => {
    const door = leaf(side,false);
    const walls = [...partitions,door];
    const c = new InteriorCollision(room,walls,walls);
    expect(c.resolve(spawn.x,spawn.z,.35,0).hit).toBe(false);
    expect(c.resolve(side*1.35,0,.35,0).hit).toBe(true);
    expect(c.rayDistance(0,0,side*3,0,1.6)).toBeCloseTo(1.37);
    Object.assign(door,leaf(side,true));
    for(let i=0;i<32;i++) expect(c.resolve(side*i*.1,0,.35,0).hit).toBe(false);
    expect(c.rayDistance(0,0,side*3,0,1.6)).toBe(3);
    expect(c.resolve(side*1.35,1.5,.35,0).hit).toBe(true);
    expect(c.rayDistance(0,1.5,side*3,1.5,1.6)).toBeCloseTo(1.32);
  });
});
