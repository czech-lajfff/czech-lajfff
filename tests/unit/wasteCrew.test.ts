import { describe, expect, it } from 'vitest';
import { aroundTruck, beside, pushesBin, walkTo, type TruckBox, type Walker } from '../../src/activities/wasteCrew';

const truck: TruckBox = { x: 40, z: -20, heading: 0.7, length: 8.2, width: 2.5 };
const free = (x: number, z: number) => ({ x, z });
const inTruck = (p: { x: number; z: number }) => {
  const dx = p.x - truck.x, dz = p.z - truck.z, s = Math.sin(truck.heading), c = Math.cos(truck.heading);
  return Math.abs(dx * c - dz * s) < 1.25 && Math.abs(dx * s + dz * c) < 4.1;
};

describe('posádka svozového vozu', () => {
  it('nádobu k vozu i zpět tlačí hráč jen bez posádky', () => {
    for (const phase of ['roll', 'return']) {
      expect(pushesBin(false, phase), phase).toBe(true);
      expect(pushesBin(true, phase), phase).toBe(false);
    }
    for (const phase of ['drive', 'tip']) expect(pushesBin(false, phase), phase).toBe(false);
  });
  it('dojde k cíli na kterékoli straně a neprojde vozem', () => {
    for (const [x, z] of [[4, 0], [4, 3.9], [-4, -2], [0, -6], [0, 7], [3, -5]]) {
      const goal = beside(truck, x, z), start = beside(truck, -1.8, 2.8), w: Walker = { ...start, heading: 0, stuck: 0 };
      let t = 0, done = false;
      for (; t < 40 && !done; t += 1 / 30) {
        const next = aroundTruck(w, goal, truck);
        done = walkTo(w, next, 1.45, 1 / 30, free) && next === goal;
        expect(inTruck(w), `${x},${z} v čase ${t.toFixed(1)}`).toBe(false);
      }
      expect(done, `${x},${z}`).toBe(true);
    }
  });
  it('před překážkou neuvázne navždy', () => {
    const w: Walker = { x: 0, z: 0, heading: 0, stuck: 0 };
    let t = 0;
    while (!walkTo(w, { x: 5, z: 0 }, 1.4, 1 / 30, (x, z) => ({ x: Math.min(x, 2), z })) && t < 20) t += 1 / 30;
    expect(t).toBeGreaterThan(5 / 1.4 + 1.5);
    expect(t).toBeLessThan(10);
  });
});
