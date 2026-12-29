import { describe, expect, it } from 'vitest';
import { GridIndex } from '../../src/city/spatial';

describe('GridIndex', () => {
  it('po odebrání dlaždice nebo podle podmínky zůstanou jen ostatní položky', () => {
    const g = new GridIndex<string>(10);
    g.add('a', 'dlouha', 0, 0, 25, 0);
    g.add('a', 'kratka', 1, 1);
    g.add('b', 'vedle', 2, 2);
    expect(g.query(5, 0, 30).sort()).toEqual(['dlouha', 'kratka', 'vedle']);
    expect(g.removeWhere((it) => it === 'kratka')).toEqual(['kratka']);
    expect(g.query(5, 0, 30).sort()).toEqual(['dlouha', 'vedle']);
    expect(g.removeChunk('a')).toEqual(['dlouha']);
    expect(g.query(5, 0, 30)).toEqual(['vedle']);
    expect(g.hasChunk('a')).toBe(false);
  });
});
