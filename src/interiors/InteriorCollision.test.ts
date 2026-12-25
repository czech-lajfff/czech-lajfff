import { describe, expect, it } from 'vitest';
import { InteriorCollision } from './InteriorCollision';
import { FantaCollision } from './fantaCollision';

describe('paprsek kamery v interiéru', () => {
  const room = new InteriorCollision({ x0: -4, x1: 4, z0: -3, z1: 3 }, [], [{ x0: 1, x1: 1.2, z0: -3, z1: 0 }]);

  it('volný paprsek nic nezkracuje', () => {
    expect(room.rayDistance3d(0, 1.6, 1, 2, 2, 1)).toBeNull();
    expect(room.rayDistance3d(0, 1.6, 1, 0, 3, 1)).toBeNull();
  });

  it('před stěnou zastaví ve 3D vzdálenosti', () => {
    // stěna x = 4 s odstupem 0,3 m: 3,7 z 8 m vodorovně, stejný podíl z 10 m šikmého paprsku
    expect(room.rayDistance3d(0, 0, 1, 8, 6, 1)).toBeCloseTo(3.7 / 8 * 10);
  });

  it('respektuje příčku a přepsaný půdorys místnosti', () => {
    expect(room.rayDistance3d(0, 1.6, -1, 3, 1.6, -1)).toBeCloseTo(1);
    expect(new FantaCollision().rayDistance3d(0, 2, 0, 0, 2, 15)).toBeCloseTo(8.2);
  });
});
