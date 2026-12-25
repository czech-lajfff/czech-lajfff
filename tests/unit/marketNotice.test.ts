import { afterEach, describe, expect, it } from 'vitest';
import { marketNotice, nearbyMarketNotice } from '../../src/city/marketNotice';
import type { GameCtx } from '../../src/core/ctx';
import { setLanguage } from '../../src/i18n';
import type { MarketSite } from '../../src/world/Landmarks';

afterEach(() => setLanguage('cs'));
describe('otevírací doba na zavřeném stánku vánočního trhu', () => {
  it('Štědrý den má kratší dobu a zítřek jinou, obojí z kalendáře', () => {
    const eve = { y: 2026, m: 12, d: 24 };
    expect(marketNotice(eve, 9)).toBe('Zavřeno, dnes otevřeno 10:00–14:00');
    expect(marketNotice(eve, 12)).toBeNull();
    expect(marketNotice(eve, 21.47)).toBe('Zavřeno, dnes bylo otevřeno 10:00–14:00, zítra 12:00–22:00');
    setLanguage('en');
    expect(marketNotice(eve, 21.47)).toBe('Closed, was open 10:00–14:00 today, tomorrow 12:00–22:00');
  });
  it('poslední večer sezóny další den neslibuje, mimo sezónu mlčí', () => {
    expect(marketNotice({ y: 2027, m: 1, d: 6 }, 23)).toContain('trhy skončily');
    expect(marketNotice({ y: 2026, m: 6, d: 6 }, 23)).toBeNull();
  });
  it('ukáže se jen pěšímu hráči u zavřeného pultu, jako text bez klávesy', () => {
    const site = { shown: () => true, stalls: [{ x: 0, y: 0, z: 0 }], counters: null } as unknown as MarketSite;
    // kontext bez `offerInteraction`: nabídka na klávesu by test shodila
    const at = (x: number, hours: number, mode = 'foot') => !!nearbyMarketNotice({ outdoors: true, player: { mode, pos: { x, y: 0, z: 0 } }, time: { today: { y: 2026, m: 12, d: 24 }, hours } } as unknown as GameCtx, site);
    expect([at(2, 21), at(4, 21), at(2, 12), at(2, 21, 'vehicle')]).toEqual([true, false, false, false]);
  });
});
