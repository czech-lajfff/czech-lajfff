// Nepokryté exporty fragment-seams.mjs (areas, inspectSurface) na malých trojúhelnících.
import { describe, expect, it } from 'vitest';
// @ts-expect-error — sdílený JS modul IPR pipeline
import { areas, inspectSurface } from '../../tools/ipr-3d/fragment-seams.mjs';

const ring = (x0: number, z0: number, x1: number, z1: number): number[][] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]];
const square = (): number[][][][] => [[ring(0, 0, 10, 10)]];
const t1 = [[0, 5, 0], [10, 5, 10], [10, 5, 0]];
const t2 = [[0, 5, 0], [0, 5, 10], [10, 5, 10]];

describe('fragment-seams: plochy a kontrola povrchu', () => {
  it('areas změří přesně pokrytý čtverec dvěma trojúhelníky', () => {
    const r = areas([t1, t2], square());
    expect(r.area).toBeCloseTo(100, 8);
    expect(r.overlap).toBeCloseTo(0, 8);
    expect(r.missing).toBeCloseTo(0, 8);
    expect(r.outside).toBeCloseTo(0, 8);
  });

  it('areas rozliší poloviční krytí, chybějící část a přesah mimo obrys', () => {
    const half = areas([t1], square());
    expect(half.area).toBeCloseTo(50, 8);
    expect(half.missing).toBeCloseTo(50, 8);
    expect(half.outside).toBeCloseTo(0, 8);

    const extra = [[10, 5, 0], [20, 5, 0], [20, 5, 10]];
    const outside = areas([t1, t2, extra], square());
    expect(outside.area).toBeCloseTo(150, 8);
    expect(outside.missing).toBeCloseTo(0, 8);
    expect(outside.outside).toBeCloseTo(50, 8);
  });

  it('areas sečte překryv zdvojených desek a prázdný povrch nechá celý chybět', () => {
    const dup = areas([t1, t1], square());
    expect(dup.area).toBeCloseTo(50, 8);
    expect(dup.overlap).toBeCloseTo(50, 8);
    expect(dup.missing).toBeCloseTo(50, 8);

    const empty = areas([], square());
    expect(empty).toMatchObject({ area: 0, overlap: 0, outside: 0 });
    expect(empty.missing).toBeCloseTo(100, 8);
  });

  it('inspectSurface bez sousedů nebo s jedinou deskou nehlásí vadu', () => {
    for (const surface of [[], [t1]]) {
      const r = inspectSurface(surface);
      expect(r).toMatchObject({ edges: [], defects: [], openArea: 0 });
    }
  });

  it('inspectSurface přijme dvě shodné desky se společnou hranou ve stejné výšce', () => {
    const r = inspectSurface([t1, t2]);
    expect(r.edges.length).toBeGreaterThan(0);
    expect(r.defects).toEqual([]);
    expect(r.openArea).toBeCloseTo(0, 8);
  });

  it('inspectSurface odhalí výškový skok jako otevřenou hranu a změří jeho plochu', () => {
    const raised = t2.map(([x, y, z]) => [x, y + 0.1, z]);
    const r = inspectSurface([t1, raised]);
    expect(r.defects.length).toBeGreaterThan(0);
    const open = r.defects.filter((d: { state: string }) => d.state === 'otevřený');
    expect(open).toHaveLength(1);
    expect(open[0].length).toBeCloseTo(Math.hypot(10, 10), 6);
    expect(r.openArea).toBeCloseTo(Math.hypot(10, 10) * 0.1, 5);
  });
});
