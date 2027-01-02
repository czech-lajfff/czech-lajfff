import { describe, expect, it } from 'vitest';
import { canOfferVehicleExit, drivenSaveSpot, planeCrashSpot, vehicleExit } from '../../src/vehicles/vehicleExit';
import { Collision } from '../../src/world/Collision';

const pos = { x: 0, y: 7, z: 0 };
const dry = { y: 7, bridge: false, water: false, level: 7 };
const wet = { y: 4, bridge: false, water: true, level: 7 };
const clear = { x: 0, z: 0, hit: false, nx: 0, nz: 0 };
const empty = { groundAt: () => dry, inside: () => false, resolve: () => clear, blocksExit: () => false };

describe('výstup z vozidla', () => {
  it('nabídne protější stranu, je-li preferovaná v kolizi', () => {
    const c = { ...empty, resolve: (x: number) => ({ ...clear, hit: x > 0 }) };
    expect(vehicleExit(c, pos, 0, 1, false)).toEqual({ x: -2, yHint: 7, z: 0, swim: false });
  });

  it('ověřuje průnik s celou výškou postavy, ale neblokuje jinou výškovou vrstvu', () => {
    const bbox = { minX: -16, maxX: 16, minZ: -16, maxZ: 16 };
    const c = new Collision({ bbox } as Collision['terrain'], { walls: [] } as unknown as Collision['bridges']);
    c.addSegs('wall', [{ ax: 1, az: -4, bx: 1, bz: 4, base: 8, top: 11, id: -1 }]);
    // Průsečík v y=6,5: samotný paprsek nohama projde, ale hlava narazí.
    expect(c.blocksExit(pos, { x: 2, y: 6, z: 0 })).toBe(true);
    expect(c.blocksExit({ ...pos, y: 5 }, { x: 2, y: 5, z: 0 })).toBe(false);
    expect(c.blocksExit({ ...pos, y: 12 }, { x: 2, y: 12, z: 0 })).toBe(false);
    expect(c.blocksExit({ ...pos, x: 1 }, { x: 2, y: 7, z: 0 })).toBe(false);
  });

  it('v těsné uličce zkusí místo i blíž k vozu, když je standardní odstup za zdí', () => {
    const c = { ...empty, resolve: (x: number, z: number) => ({ ...clear, x, z, hit: Math.max(Math.abs(x), Math.abs(z)) > 1.4 }) };
    const spot = vehicleExit(c, pos, 0, 1, false);
    expect(spot).not.toBeNull();
    expect(Math.max(Math.abs(spot!.x), Math.abs(spot!.z))).toBeLessThanOrEqual(1.4);
    expect(spot!.yHint).toBe(7);
  });

  it('nedosažitelný cíl nabídne jen jako nouzové přemístění z již obsazeného obrysu', () => {
    const blocked = { ...empty, blocksExit: () => true };
    expect(vehicleExit(blocked, pos, 0, 1, false)).toBeNull();
    const trapped = { ...blocked, inside: (x: number, z: number) => x === 0 && z === 0 };
    expect(vehicleExit(trapped, pos, 0, 1, false)).toEqual({ x: 2, yHint: 7, z: 0, swim: false });
    expect(vehicleExit({ ...trapped, blocksExit: (_from: typeof pos, to: typeof pos) => to.x > 0 }, pos, 0, 1, false)?.x).toBe(-2);
  });

  it('použije výšku vozidla a nepustí hráče na vyšší most ani do vody z pevniny', () => {
    const c = { ...empty, groundAt: (x: number, _z: number, hint = Infinity) => {
      if (x > 0) return { ...dry, y: 15, bridge: true };
      return hint < 8 ? wet : dry;
    } };
    expect(vehicleExit(c, pos, 0, 1, false)).toBeNull();
  });

  it('povolí z lodi skok do vody jen na straně bez kolize a na stejné hladině', () => {
    const c = { ...empty, groundAt: (x: number) => x < 0 ? wet : { ...wet, level: 5 } };
    expect(vehicleExit(c, pos, 0, 1, true)).toEqual({ x: -2, yHint: 7, z: 0, swim: true });
    expect(vehicleExit({ ...c, inside: () => true }, pos, 0, 1, true)).toBeNull();
  });
});

describe('havárie letadla', () => {
  const clear = (x: number, z: number) => ({ x, z, hit: false, nx: 0, nz: 0 });

  it('u domu hráče postaví na volnou zem', () => {
    const spot = planeCrashSpot({
      groundAt: () => ({ y: 5, water: false, bridge: false, level: 5 }), inside: () => true, resolve: clear,
      freeSpot: () => ({ x: 12, z: 3 }),
    }, 0, 0);
    expect(spot).toEqual({ x: 12, z: 3, swimY: undefined });
  });

  it('nad řekou ho nechá plavat pod letadlem', () => {
    const spot = planeCrashSpot({
      groundAt: () => ({ y: -3, water: true, bridge: false, level: 0 }), inside: () => false, resolve: clear,
      freeSpot: () => null,
    }, 7, 8);
    expect(spot).toEqual({ x: 7, z: 8, swimY: -1 });
  });
});

describe('uložení za jízdy vlastním autem', () => {
  const car = { owned: true, pos: { x: 100, y: 7, z: -50 }, heading: 0, spec: { radius: 1 } };

  it('uloží hráče vedle vozu, ne na místě nástupu', () => {
    expect(drivenSaveSpot(empty, car)).toEqual({ x: 102, y: 7, z: -50, heading: 0 });
  });

  it('cizí vůz, chůze, voda ani místo bez výstupu polohu nemění', () => {
    expect(drivenSaveSpot(empty, { ...car, owned: false })).toBeUndefined();
    expect(drivenSaveSpot(empty, null)).toBeUndefined();
    expect(drivenSaveSpot({ ...empty, groundAt: () => wet }, car)).toBeUndefined();
    expect(drivenSaveSpot({ ...empty, resolve: () => ({ ...clear, hit: true }) }, car)).toBeUndefined();
  });
});


it.each([
  ['plane', true, false, false, false],
  ['plane', false, false, false, true],
  ['plane', false, true, false, false],
  ['car', false, false, true, false],
  ['car', false, false, false, true],
  ['rowboat', false, false, false, true],
  ['bike', false, false, false, true],
] as const)('běžný výstup %s (ve vzduchu %s, zamčeno %s, Jízda %s)', (kind, airborne, controlsLocked, ride, expected) => {
  expect(canOfferVehicleExit({ kind, airborne, controlsLocked }, ride)).toBe(expected);
});
