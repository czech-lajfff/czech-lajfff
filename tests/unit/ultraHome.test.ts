import { describe, expect, it } from 'vitest';
import type { InteriorCollision } from '../../src/interiors/InteriorCollision';
import { buildHotelRoom } from '../../src/interiors/hotelRoom';
import { buildLodgingRoom } from '../../src/interiors/lodgingRooms';
import type { HomeKind } from '../../src/interiors/ultra/roomHome';
import { buildRoom } from '../../src/interiors/ultra/ultraRoom';

type Box = { x0: number; x1: number; z0: number; z1: number };
const no = (): void => {};
interface Room { kind: HomeKind; W: number; D: number; H: number; boxes: readonly Box[] }
const built = [...([2, 3, 4, 5] as const).map((s) => buildHotelRoom(s, no, no, no)), ...(['hostel', 'guest_house', 'botel', 'apartment'] as const).map((k) => buildLodgingRoom(k, no, undefined, no, no))];
const rooms: Room[] = [
  { kind: 'flat', W: 5, D: 6, H: 3.6, boxes: [{ x0: 0.825, x1: 2.275, z0: -2.75, z1: -0.65 }, { x0: -2.175, x1: -0.625, z0: -2.89, z1: -2.25 }] },
  ...built.map(({ ultra, collision }) => ({ kind: ultra!.type as HomeKind, W: ultra!.W, D: ultra!.D, H: ultra!.H, boxes: (collision as InteriorCollision).boxes })),
];

describe('byt a pokoje Ultra', () => {
  for (const { kind, W, D, H, boxes } of rooms) it(`${kind}: vybavení stojí na kolizi běžného pokoje, u zdi nebo v koupelně`, () => {
    const r = buildRoom(kind, { W, D, H, seed: 5, tables: [] }), wrong: string[] = [];
    let triangles = 0;
    for (const b of [r.shell, r.solid, r.glass, r.lamps]) {
      triangles += b.triangles;
      expect(b.nor.every(Number.isFinite)).toBe(true);
      for (let i = 0; i < b.pos.length; i += 3) {
        const [x, y, z] = b.pos.slice(i, i + 3), floor = y < 0.01 ? 0.45 : 0.05;
        if (!(Math.abs(x) < W / 2 + floor && Math.abs(z) < D / 2 + floor && y > -0.1 && y < H + 0.05)) wrong.push(`mimo ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`);
      }
    }
    for (const b of [r.solid, r.glass]) for (let i = 0; i < b.pos.length; i += 3) {
      const [x, y, z] = b.pos.slice(i, i + 3);
      if (y < 0.03 || y > 2 || Math.min(W / 2 - Math.abs(x), D / 2 - Math.abs(z)) < 0.42 || W / 2 - Math.abs(x) + D / 2 - Math.abs(z) < 1.2) continue;
      if (kind.startsWith('hotel') && x > W / 2 - 1.62 && z < -D / 2 + 2.4) continue;
      if (!boxes.some((q) => x > q.x0 - 0.07 && x < q.x1 + 0.07 && z > q.z0 - 0.07 && z < q.z1 + 0.07)) wrong.push(`průchod ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`);
    }
    expect([...new Set(wrong)].slice(0, 12)).toEqual([]);
    expect(triangles).toBeLessThan(500_000);
    expect(r.lights.length).toBeLessThanOrEqual(8);
  });
});
