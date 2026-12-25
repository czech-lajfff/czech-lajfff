import { describe, expect, it } from 'vitest';
// @ts-expect-error testovací pomůcka bez deklarací
import { DAILY_STATES, DAILY_VIEWS } from '../dev/lib/daily-views.mjs';

describe('daily-views: pevná sada pohledů', () => {
  it('má 24 pohledů s jedinečnými názvy', () => {
    expect(DAILY_VIEWS).toHaveLength(24);
    expect(new Set(DAILY_VIEWS.map((v: any) => v[0])).size).toBe(24);
  });

  it('každý pohled má 7 nebo 8 položek a souřadnice v Praze', () => {
    for (const view of DAILY_VIEWS) {
      expect([7, 8]).toContain(view.length);
      const [, lat, lon, tLat, tLon] = view;
      for (const value of [lat, lon, tLat, tLon]) expect(Number.isFinite(value)).toBe(true);
      expect(lat).toBeGreaterThan(49.9); expect(lat).toBeLessThan(50.3);
      expect(tLat).toBeGreaterThan(49.9); expect(tLat).toBeLessThan(50.3);
      expect(lon).toBeGreaterThan(14.2); expect(lon).toBeLessThan(14.8);
      expect(tLon).toBeGreaterThan(14.2); expect(tLon).toBeLessThan(14.8);
    }
  });

  it('prvních 16 pohledů je ze země a posledních 8 leteckých', () => {
    for (const view of DAILY_VIEWS.slice(0, 16)) expect(view[6]).toBeLessThan(100);
    for (const view of DAILY_VIEWS.slice(16)) {
      expect(view).toHaveLength(8);
      expect(view[5]).toBe(0.76);
      expect(view[6]).toBe(550);
      expect(view[7]).toBe(470);
    }
  });

  it('letecké pohledy pokrývají praha-1 až praha-8', () => {
    expect(DAILY_VIEWS.slice(16).map((v: any) => v[0])).toEqual([
      'praha-1', 'praha-2', 'praha-3', 'praha-4', 'praha-5', 'praha-6', 'praha-7', 'praha-8',
    ]);
  });

  it('stavy dne a noci sdílejí datum a časy 12:30 a 20:30 bez srážek', () => {
    expect(DAILY_STATES).toHaveLength(2);
    expect(DAILY_STATES.map((s: any) => s.label)).toEqual(['den', 'noc']);
    expect(new Set(DAILY_STATES.map((s: any) => s.date)).size).toBe(1);
    expect(DAILY_STATES.map((s: any) => s.hour)).toEqual([12.5, 20.5]);
    for (const state of DAILY_STATES) {
      expect(state.wet).toBe(0);
      expect(state.snow).toBe(0);
    }
  });
});
