import { describe, expect, it } from 'vitest';
import { overlaps, quietSpot, type LabelBox } from '../../src/ui/mapGrid';

const label: LabelBox = { x0: -40, y0: -9, x1: 40, y1: 9 };
const mark = (x: number, y: number): LabelBox => ({ x0: x - 9, y0: y - 9, x1: x + 9, y1: y + 9 });

describe('název čtvrti mezi značkami', () => {
  it('na volném místě zůstane ve středu čtvrti', () => {
    expect(quietSpot(label, [], [])).toEqual(label);
  });
  it('uhne značkám metra i památek na nejbližší volné místo', () => {
    const places = [mark(0, 0), mark(30, -20), mark(-30, 20)];
    const spot = quietSpot(label, [], places)!;
    expect(overlaps(places, spot)).toBe(false);
    expect(Math.abs(spot.y0 - label.y0)).toBeLessThanOrEqual(46);
  });
  it('v husté zástavbě zakryje nejméně značek, cíl nikdy', () => {
    const places = Array.from({ length: 121 }, (_, i) => mark((i % 11 - 5) * 25, (Math.floor(i / 11) - 5) * 25));
    const goal = mark(0, 0), spot = quietSpot(label, [goal], places)!;
    expect(overlaps([goal], spot)).toBe(false);
    expect(places.filter(p => overlaps([p], spot)).length).toBeLessThanOrEqual(places.filter(p => overlaps([p], label)).length);
  });
  it('z dálky se název od své čtvrti neposune dál než o řádek', () => {
    const wall = [{ x0: -200, y0: -30, x1: 200, y1: 30 }];
    const spot = quietSpot(label, [], wall, 1, 18)!;
    expect(Math.hypot(spot.x0 - label.x0, spot.y0 - label.y0)).toBeLessThanOrEqual(18);
  });
  it('bez jediného místa se název nekreslí', () => {
    expect(quietSpot(label, [{ x0: -500, y0: -500, x1: 500, y1: 500 }], [])).toBeNull();
  });
});
