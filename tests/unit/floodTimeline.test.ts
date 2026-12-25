import { describe, expect, it } from 'vitest';
import { hydrographGeometry, peakRange, timelineIndex } from '../../src/sim/floodTimeline';

describe('časová osa hodinového průtoku', () => {
  it('volí pouze skutečné hodinové záznamy a drží index v rozsahu', () => {
    expect(timelineIndex(1.7, 4)).toBe(2);
    expect(timelineIndex(-8, 4)).toBe(0);
    expect(timelineIndex(20, 4)).toBe(3);
    expect(timelineIndex(Number.NaN, 4)).toBe(0);
    expect(timelineIndex(1, 0)).toBe(0);
  });

  it('vrátí celé časové okno opakovaného maxima namísto domyšlené minuty kulminace', () => {
    expect(peakRange([113, 1540, 1540, 1540, 1500])).toEqual({ value: 1540, first: 1, last: 3 });
    expect(peakRange([])).toBeNull();
    expect(peakRange([10, Number.NaN])).toBeNull();
  });

  it('vykreslí body na společné stupnici a umístí ukazatel přesně na vybranou hodinu', () => {
    const graph = hydrographGeometry([0, 3000, 6000], 1, 6000, 600, 120);
    expect(graph.points).toEqual([{ x: 0, y: 120 }, { x: 300, y: 60 }, { x: 600, y: 0 }]);
    expect(graph.selected).toEqual({ x: 300, y: 60 });
    expect(graph.line).toBe('0,120 300,60 600,0');
    expect(graph.area).toBe('0,120 0,120 300,60 600,0 600,120');
    expect(hydrographGeometry([7000], 9, 6000, 600, 120).selected).toEqual({ x: 300, y: 0 });
    expect(hydrographGeometry([], 0, 6000, 600, 120).area).toBe('');
    expect(() => hydrographGeometry([1], 0, 0, 20, 20)).toThrow(RangeError);
    expect(() => hydrographGeometry([Number.NaN], 0, 6000, 20, 20)).toThrow(RangeError);
  });
});
