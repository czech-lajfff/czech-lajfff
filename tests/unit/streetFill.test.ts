import { describe, expect, it } from 'vitest';
import { streetFill, type FillWay } from '../../src/roads/streetFill';

const rect = { minX: 0, minZ: 0, maxX: 100, maxZ: 100 }, top = () => 5, ground = () => 2;
const way = (z: number, hw: number, h?: FillWay['h'], from = 20, to = 80): FillWay => ({ p: [from, z, to, z], hw, h });
const at = (f: ReturnType<typeof streetFill>, x: number, z: number) => f.rects.filter((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1).length;

describe('výplň mezer zvednuté ulice', () => {
  it('zakryje mezeru mezi vozovkou a kolejemi, vně ulice nic', () => {
    const f = streetFill([way(40, 3, top), way(48, 2, top)], rect, ground);
    for (const x of [30.5, 50.5, 70.5]) { expect(at(f, x, 44.5)).toBe(1); expect(at(f, x, 36.2)).toBe(0); expect(at(f, x, 51.5)).toBe(0); expect(at(f, x, 40.5)).toBe(0); }
    expect(f.rects.every((r) => r.h === top)).toBe(true);
    // volné okraje jen na obou koncích mezery
    expect(f.edges.every((e) => e.ax < 26 || e.ax > 74)).toBe(true); expect(f.edges.length).toBeGreaterThan(0);
  });

  it('širokou mezeru, cestu dole v mezeře a ulici ležící na zemi nechá být', () => {
    expect(streetFill([way(30, 3, top), way(48, 3, top)], rect, ground).rects).toHaveLength(0);
    expect(at(streetFill([way(40, 3, top), way(50, 3, top), way(45, 1)], rect, ground), 50.5, 45.5)).toBe(0);
    expect(streetFill([way(40, 3, top), way(48, 2, top)], rect, top).rects).toHaveLength(0);
    expect(streetFill([way(40, 3), way(48, 2)], rect, ground).rects).toHaveLength(0);
  });
});
