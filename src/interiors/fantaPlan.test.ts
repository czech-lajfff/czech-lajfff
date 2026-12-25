import { describe, expect, it } from 'vitest';
import { FantaCollision } from './fantaCollision';
import {
  FANTA_CAFE, FANTA_DOOR, FANTA_EDGES, FANTA_EXIT, FANTA_SPAWN, FANTA_VIEW, FANTA_VOID, FANTA_FRONT,
  fantaCafeOpen, fantaDaylight, fantaHallOpen, sanitizeFantaResume,
} from './fantaPlan';
import { TOWERS } from '../world/landmarkRules';

describe('Fantova hala', () => {
  it('vestibul má půlnoční přestávku, kavárna vlastní směnu', () => {
    expect([0, 1.249, 1.25, 2, 3.499, 3.5, 23.99].map(fantaHallOpen)).toEqual([true, true, false, false, false, true, true]);
    expect([0, 7.999, 8, 19.999, 20, 23.99].map(fantaCafeOpen)).toEqual([false, false, true, true, false, false]);
  });

  it('dveře leží pod markýzou ve středu vlastního modelu a návrat míří ven', () => {
    const { c, a } = TOWERS.find(t => t.key === 'fantaStation')!;
    const dx = FANTA_DOOR.x - c[0], dz = FANTA_DOOR.z - c[1];
    expect(dx * Math.cos(a) + dz * Math.sin(a)).toBeCloseTo(1.1);
    expect(-dx * Math.sin(a) + dz * Math.cos(a)).toBeCloseTo(-17);
    expect(Math.sin(FANTA_DOOR.heading)).toBeCloseTo(Math.sin(a));
    expect(Math.cos(FANTA_DOOR.heading)).toBeCloseTo(-Math.cos(a));
  });

  it('příchod, východ, pult a prohlídka mají průchozí základy i platné souřadnice v save', () => {
    const collision = new FantaCollision();
    for (const p of [FANTA_SPAWN, FANTA_EXIT, FANTA_CAFE, FANTA_VIEW]) {
      expect(collision.resolve(p.x, p.z, .35, 0).hit).toBe(false);
      expect(sanitizeFantaResume({ ...p, heading: -.7 })).toEqual({ ...p, heading: -.7 });
    }
  });

  it('kolize odpovídá ochozu, stolům a obvodu; nevysune kameru do rohu mimo půlelipsu', () => {
    const collision = new FantaCollision();
    const p = collision.resolve(3, FANTA_VOID.z, .35, 0);
    expect(p.hit).toBe(true);
    expect(p.x).toBeCloseTo(FANTA_VOID.rx + .35);
    expect(collision.resolve(8, 5, .35, 0).hit).toBe(true);
    const q = collision.resolve(12, -9, .35, 0);
    expect(q.hit).toBe(true);
    for (const e of FANTA_EDGES) expect((q.x - e.x) * e.nx + (q.z - e.z) * e.nz).toBeGreaterThanOrEqual(.35 - .01);
    expect(collision.rayDistance(0, 0, 0, 15, 2)).toBeCloseTo(8.2);
    // Šikmý krok u levého konce pultu: stěna hráče nesmí zatlačit zpět do nábytku.
    const nearCounter = collision.resolve(-10.95, .25, .35, 0);
    expect(sanitizeFantaResume({ ...nearCounter, heading: 0 })).toBeDefined();
  });

  it('neobnoví polohu v otvoru, ve vybavení ani mimo sál', () => {
    for (const x of [undefined, 'hala', { ...FANTA_VOID, heading: 0 }, { x: 8, z: 5, heading: 0 },
      { x: 8, z: -13, heading: 1 }, { ...FANTA_SPAWN, heading: Infinity },
      { x: 0, z: FANTA_FRONT - .3, heading: 0 }, { x: FANTA_VOID.rx + .3, z: FANTA_VOID.z, heading: 0 },
      { x: 8.6, z: 5, heading: 0 }])
      expect(sanitizeFantaResume(x)).toBeUndefined();
    const at = new FantaCollision().resolve(0, 9, .35, 0);
    expect(sanitizeFantaResume({ ...at, heading: 0 })).toEqual({ x: at.x, z: at.z, heading: 0 });
  });

  it('nad obzorem stoupá jas a oblačnost ho tlumí', () => {
    expect(fantaDaylight(-.3, 0)).toBe(0);
    expect(fantaDaylight(.9, 0)).toBeGreaterThan(fantaDaylight(.05, 0));
    expect(fantaDaylight(.9, 0)).toBeGreaterThan(fantaDaylight(.9, 1));
  });
});
