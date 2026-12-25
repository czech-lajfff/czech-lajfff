import { describe, expect, it } from 'vitest';
import { MANES_FRAME as f, MANES_PARAPET, MANES_PIER_HALF, manesDeckProfile, manesOrnaments, manesSpans } from '../../src/world/manesBridgeLayout';

describe('Mánesův most', () => {
  const bank = (s: number) => s === 0 ? 3.2 : 4.3;
  const { height, breaks } = manesDeckProfile(f.length, 0, bank);

  it('napojuje ulici spojitě na obou koncích, bez sklonu přes 12 %', () => {
    expect(height(0)).toBe(bank(0));
    expect(height(f.length)).toBe(bank(f.length));
    for (let i = 1; i < breaks.length; i++) {
      const [a, b] = [breaks[i - 1], breaks[i]];
      expect(Math.abs(height(b) - height(a)) / (b - a)).toBeLessThan(0.12);
      expect(height(b - 1e-5)).toBeCloseTo(height(b + 1e-5), 5);
    }
    const raised = manesDeckProfile(f.length, 0.6, bank).height;
    expect(raised(breaks[2]) - height(breaks[2])).toBeCloseTo(0.6);
  });

  it('má čtyři oddělené segmentové klenby a světlé střední plavební otvory', () => {
    const spans = manesSpans(height);
    expect(spans).toHaveLength(4);
    for (const [i, sp] of spans.entries()) {
      expect(sp.b - sp.a).toBeCloseTo([38.2, 41.8, 41.8, 38.2][i], 1);
      expect(sp.rise).toBeLessThan((sp.b - sp.a) / 2);
    }
    for (const i of [1, 2]) expect(spans[i].crown).toBeGreaterThan(6.5);
    for (const [i, s] of f.pierStations.entries()) {
      expect(spans[i].b).toEqual(s - MANES_PIER_HALF);
      expect(spans[i + 1].a).toEqual(s + MANES_PIER_HALF);
    }
  });

  it('osazuje motivy na doložené strany a svítidla do parapetu, ne na chodník', () => {
    const { reliefs, entries, lamps } = manesOrnaments();
    expect(reliefs.filter(p => p.side > 0).map(p => p.motif)).toEqual(['krasno', 'bilek', 'umeni']);
    expect(reliefs.filter(p => p.side < 0).map(p => p.motif)).toEqual(['plavci', 'bilek', 'plavci']);
    expect(reliefs.every(p => Math.abs(p.o) > f.hw)).toBe(true);
    expect(entries.filter(p => p.motif === 'fontana').every(p => p.s > f.length - 2)).toBe(true);
    expect(entries.filter(p => p.motif === 'znak').every(p => p.s < 3)).toBe(true);
    expect(lamps).toHaveLength(10);
    for (const { s, o } of lamps) {
      expect(Math.abs(o)).toBe(MANES_PARAPET.offset);
      const { x, z } = f.at(s, o);
      expect(f.station(x, z)).toBeCloseTo(s);
      expect(f.offset(x, z)).toBeCloseTo(o);
    }
  });
});
