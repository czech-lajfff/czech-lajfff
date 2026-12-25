import { describe, expect, it } from 'vitest';
import { BUSKERS, performing, STAND_RADIUS } from '../../src/city/buskers';

const acts = (h: number, m = 6, rain = 0) => BUSKERS.filter(s => performing(s.act, h, m, rain));
describe('Pouliční vystoupení', () => {
  it('v létě přibývají postupně, v zimě je jich méně', () => {
    expect(acts(9)).toHaveLength(1);
    expect(acts(13)).toHaveLength(4);
    expect(acts(13, 1)).toHaveLength(2);
    expect(acts(16, 1)).toHaveLength(0);
  });
  it('v okolí hráče se nikdy nesejdou dvě dávky rekvizit', () => {
    for (const [i, a] of BUSKERS.entries()) {
      expect([10, 20, 50]).toContain(a.tip);
      for (const b of BUSKERS.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(2 * STAND_RADIUS);
    }
  });
  it('v dešti ani v noci nikdo nevystupuje', () => {
    for (const h of [0, 3, 8.99, 20, 23]) expect(acts(h)).toHaveLength(0);
    expect(acts(13, 6, .05)).toHaveLength(0);
  });
});
