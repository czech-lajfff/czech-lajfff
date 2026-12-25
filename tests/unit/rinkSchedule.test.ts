import { describe, expect, it } from 'vitest';
import { iceWear, kidsOnIce, RINK_SEASON, rinkInSeason, rinkOpen, rinkSessions, skaterCount, spectatorCount } from '../../src/attractions/rinkSchedule';

const D = (y: number, m: number, d: number) => ({ y, m, d });
describe('veřejné bruslení 2026/27', () => {
  it('každé kluziště má vlastní doloženou sezónu včetně mezních dní', () => {
    expect(rinkInSeason('letna', D(2026, 11, 13))).toBe(false);
    expect(rinkInSeason('letna', D(2026, 11, 14))).toBe(true);
    expect(rinkInSeason('wenceslas', D(2026, 11, 27))).toBe(false);
    expect(rinkInSeason('wenceslas', D(2026, 11, 28))).toBe(true);
    expect(rinkInSeason('wenceslas', D(2027, 2, 14))).toBe(true);
    expect(rinkInSeason('wenceslas', D(2027, 2, 15))).toBe(false);
    expect(rinkInSeason('letna', D(2027, 3, 7))).toBe(true);
    expect(rinkInSeason('letna', D(2027, 3, 8))).toBe(false);
    expect(rinkSessions('letna', D(2027, 12, 10))).toEqual([]);
  });

  it('respektuje začátky a konce bloků, údržbu a oblevu', () => {
    for (const id of ['letna', 'wenceslas'] as const) {
      const open = (h: number, temp = -1) => rinkOpen(id, D(2026, 12, 10), h, temp);
      expect([8.99, 9, 12, 12.5, 15, 15.75, 18, 18.5].map((h) => open(h)))
        .toEqual([false, true, false, true, false, true, false, true]);
      expect(open(13, 0)).toBe(true);
      expect(open(13, 0.1)).toBe(false);
      expect(open(13, NaN)).toBe(false);
      expect(open(21.5)).toBe(id === 'wenceslas');
    }
  });

  it('má zkrácené svátky a přerušení Letné 15. listopadu', () => {
    expect(rinkSessions('letna', D(2026, 11, 15))).toEqual([
      { open: 9, close: 12 }, { open: 16.5, close: 18 }, { open: 18.5, close: 21 },
    ]);
    expect(rinkOpen('letna', D(2026, 12, 24), 15.9, -1)).toBe(true);
    expect(rinkOpen('letna', D(2026, 12, 24), 16, -1)).toBe(false);
    expect(rinkOpen('letna', D(2026, 12, 31), 20, -1)).toBe(false);
    expect(rinkOpen('wenceslas', D(2026, 12, 31), 18, -1)).toBe(false);
  });

  it('účtuje vstup a půjčení podle místa; srážky snižují obsazenost', () => {
    expect(RINK_SEASON.wenceslas.entry + RINK_SEASON.wenceslas.rental).toBe(350);
    expect(RINK_SEASON.letna.entry + RINK_SEASON.letna.rental).toBe(280);
    expect(skaterCount('letna', 17, 0, 0)).toBeGreaterThan(skaterCount('letna', 10, 0, 0));
    expect(skaterCount('letna', 17, 0, 0.8)).toBeLessThan(skaterCount('letna', 17, 0, 0));
  });

  it('na větším ledě je víc lidí a stop do konce bloku přibývá', () => {
    expect(skaterCount('letna', 17, 0, 0)).toBeGreaterThan(skaterCount('wenceslas', 17, 0, 0));
    expect(spectatorCount(skaterCount('letna', 17, 0, 0))).toBeGreaterThanOrEqual(8);
    expect([kidsOnIce(17), kidsOnIce(20.5)]).toEqual([true, false]);
    const s = rinkSessions('letna', D(2026, 12, 10)), wear = [15.75, 16.5, 17.9].map((h) => iceWear(s, h));
    expect(wear[0]).toBeLessThan(wear[1]);
    expect(wear[1]).toBeLessThan(wear[2]);
    expect(iceWear(s, 18.2)).toBeLessThan(wear[0]);
  });
});
