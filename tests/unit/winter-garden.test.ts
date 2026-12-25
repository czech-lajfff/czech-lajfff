import { describe, expect, it } from 'vitest';
import { winterEventAt, winterEventsOn, winterGardenOccupancy } from '../../src/city/winterGardenCalendar';

const on = (day: number, month = 12, year = 2026) => winterEventsOn(new Date(year, month - 1, day, 12));

describe('Doložené adventní termíny zahrádek', () => {
  it('hudba zdarma na Letné, se začátkem včetně a koncem mimo interval', () => {
    for (const [day, open, close] of [[5, 15, 18], [12, 15, 18], [13, 13, 17], [19, 15, 18], [20, 15, 16]]) {
      expect(winterEventAt(on(day), 'letna', open - 1 / 3600)).toBeUndefined();
      expect(winterEventAt(on(day), 'letna', open)).toMatchObject({ open, close, price: 0, layout: 'kiosk' });
      expect(winterEventAt(on(day), 'letna', close)).toBeUndefined();
    }
  });

  it('ceny patří jen dílnám v Riegrových sadech a platí ve vlastním čase', () => {
    expect(winterEventAt(on(13), 'riegrovy', 15)).toMatchObject({ open: 14, close: 16, price: 1200, layout: 'garland' });
    expect(winterEventAt(on(19), 'riegrovy', 14)).toMatchObject({ open: 14, close: 17, price: 250, layout: 'tent' });
    expect(winterEventAt(on(19), 'riegrovy', 17)).toBeUndefined();
    for (const day of [6, 12]) expect(winterEventAt(on(day), 'riegrovy', 15)).toBeUndefined();
  });

  it('nerozšiřuje program na jiné dny, měsíce ani roky', () => {
    for (const events of [on(11), on(21), on(31), on(19, 11), on(19, 12, 2027)]) expect(events).toHaveLength(0);
  });

  it('déšť i sníh vyprázdní venek, pod střechou lze zůstat; chlad ubírá hosty', () => {
    const clear = { temp: 4, rain: 0, snow: 0 };
    for (const wet of [{ ...clear, rain: 0.6 }, { ...clear, snow: 0.03 }]) {
      expect(winterGardenOccupancy(wet, false)).toBe(0);
      expect(winterGardenOccupancy(wet, true)).toBeGreaterThan(0);
      expect(winterGardenOccupancy(wet, true)).toBeLessThan(winterGardenOccupancy(clear, true));
    }
    expect(winterGardenOccupancy({ ...clear, temp: 1 }, false)).toBeLessThan(winterGardenOccupancy(clear, false));
  });
});
