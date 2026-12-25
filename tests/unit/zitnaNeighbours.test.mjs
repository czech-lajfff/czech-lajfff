import { describe, expect, it } from 'vitest';
import { contact, frame, height, section } from '../../tools/ipr-3d/zitna-neighbours.mjs';

// Lichoběžník, pro který je t v intervalu mezi dvěma úsečkami.
function strip([a, b], [c, d], y = 0, start = 0, end = 10) {
  const p = [[start, a, y], [start, c, y], [end, d, y + 2], [end, b, y + 2]];
  return [[p[0], p[1], p[2]], [p[0], p[2], p[3]]];
}
const house = strip([-3, -3], [0, 0], 240);
const widths = parts => parts.flatMap(p => p.limits.map(l => l.width));

describe('Řezy nezávislé na společných vrcholech', () => {
  it('měří od natočené osy na správnou stranu', () => {
    const f = frame([100, 100], [103, 104], -1);
    expect(f.length).toBe(5);
    const [x, z] = f.world(2, 1);
    expect(x).toBeCloseTo(102);
    expect(z).toBeCloseTo(101);
    expect(f.local([x, 240, z])).toEqual([2, 1, 240]);
    expect(() => frame([0, 1], [0, 1], 1)).toThrow();
  });

  it('příčně i podélně řeže desky, neinterpoluje přes volno', () => {
    const roof = [...house, ...strip([.03, .03], [3, 3], 246)];
    const cut = section(roof, 3);
    expect(height(cut, -1)).toBeCloseTo(240.6);
    expect(height(cut, .01)).toBeNull();
    expect(height(cut, 1)).toBeCloseTo(246.6);
    expect(height(section(roof, -1, true), 3)).toBeCloseTo(240.6);
    expect(section(roof, .01, true)).toEqual([]);
    expect(height(section(house, 10), 0)).toBe(242);
    expect(height(section(house, 0, true), 5)).toBe(241);
  });

  it('dělí i v průsečíku uvnitř hrany; výškový schod není šířka', () => {
    const other = strip([-.08, .12], [3, 3], 246);
    const parts = contact(house, other, 0, 10, 'boky', .75);
    expect(parts.find(p => p.kind === 'štěrbina').start).toBeCloseTo(4, 8);
    expect(parts[0].kind).toBe('přesah');
    expect(Math.min(...widths(parts))).toBeCloseTo(-.08);
    expect(Math.max(...widths(parts))).toBeCloseTo(.12);
    for (const p of parts) for (const { leftY, rightY } of p.limits) expect(rightY - leftY).toBeCloseTo(6);
  });

  it('rozpozná styk na části různě dělených hran, zbytek nepřemostí', () => {
    const right = [...strip([0, 0], [1, 1], 9, 2, 5), ...strip([0, 0], [1, 1], 4, 5, 9)];
    const parts = contact(house, right, 0, 10, 'boky');
    expect(parts.map(p => p.kind)).toEqual(['nezaměřeno', 'styk', 'styk', 'nezaměřeno']);
    expect(parts[0].limits).toBeNull();
    expect(parts[2].limits[0].rightY).toBe(4);
  });

  it('neprohlásí každé volno za štěrbinu ani za dvůr', () => {
    const right = strip([.04, .1], [1, 1]);
    expect(contact(house, right, 0, 10)[0].kind).toBe('nezaměřeno');
    expect(contact(house, right, 0, 10, 'boky')[0].kind).toBe('štěrbina');
    const wing = strip([6, 6], [8, 8]);
    expect(contact(house, wing, 0, 10, 'dvůr')[0].kind).toBe('dvůr');
    expect(contact(house, wing, 0, 10, 'boky', .75)[0].limits).toBeNull();
    expect(contact(house, [...right, ...wing], 0, 10, 'boky')[0].limits).toBeNull();
    expect(contact(house, [...right, ...wing], 0, 10, 'boky', .75).every(p => p.kind === 'štěrbina')).toBe(true);
  });

  it('nevydává umělý okraj řezu za okraj střechy', () => {
    const wide = strip([-3, -3], [3, 3]);
    const parts = contact(wide, strip([.5, .5], [2, 2]), 0, 10, 'boky', .75);
    expect(parts.every(p => p.kind === 'nezaměřeno' && p.limits === null)).toBe(true);
    expect(() => contact([], [], 3, 3)).toThrow();
  });

  it('neztratí úzký klín mezi dvěma běžnými vzorky', () => {
    const right = [...strip([0, 0], [2, 2], 0, 0, 1.01), ...strip([0, .02], [2, 2], 0, 1.01, 1.02),
      ...strip([.02, 0], [2, 2], 0, 1.02, 1.03), ...strip([0, 0], [2, 2], 0, 1.03, 10)];
    const parts = contact(house, right, 0, 10, 'boky').filter(p => p.kind === 'štěrbina');
    expect(parts.reduce((s, p) => s + p.end - p.start, 0)).toBeCloseTo(.02, 9);
    expect(Math.max(...widths(parts))).toBeCloseTo(.02, 9);
  });
});
