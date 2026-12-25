import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { buildingStyle } from '../../src/world/buildingGeometry';

const p = [0, 0, 10, 0, 10, 10, 0, 10];
const hsl = (hex: string) => new Color(hex).getHSL({ h: 0, s: 0, l: 0 }, 'srgb');

describe('barvy budov z OSM jako materiál', () => {
  it('syté názvy z CSS se ztlumí (red ≠ #ff0000)', () => {
    const s = buildingStyle({ id: 1, h: 10, p, c: 'red', rc: 'red' });
    const chroma = (hex: string) => { const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255); return Math.max(...v) - Math.min(...v); };
    expect(chroma(s.roof)).toBeLessThanOrEqual(0.46);
    expect(chroma(s.facade)).toBeLessThanOrEqual(0.41);
    expect(hsl(buildingStyle({ id: 1, h: 10, p, rc: 'maroon' }).roof).s).toBeLessThanOrEqual(0.61);
    expect(s.roof).not.toBe('#ff0000');
  });

  it('zelená střecha je měděná patina, žlutá fasáda okrová', () => {
    const roof = hsl(buildingStyle({ id: 1, h: 10, p, rc: 'green' }).roof);
    expect(roof.h * 360).toBeCloseTo(160, 0);
    expect(roof.s).toBeLessThanOrEqual(0.23);
    const wall = hsl(buildingStyle({ id: 1, h: 10, p, c: 'yellow' }).facade);
    expect(wall.h * 360).toBeCloseTo(46, 0);
    expect(wall.l).toBeGreaterThanOrEqual(0.6);
  });

  it('tlumené barvy zůstanou (šedá, pastelová)', () => {
    expect(buildingStyle({ id: 1, h: 10, p, c: 'gray', rc: 'gray' }).roof).toBe('#808080');
    expect(buildingStyle({ id: 1, h: 10, p, c: '#e8dcc0' }).facade).toBe('#e8dcc0');
  });
});
