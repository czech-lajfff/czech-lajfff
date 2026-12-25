import { describe, expect, it } from 'vitest';
import { cathedralHours, southTowerHours, josefovHours, josefovTicketUntil } from '../../src/attractions/catalogVisitHours';
import { isOpenAt, VENUES, ymd } from '../../src/attractions/calendar';

const day = (m: number, d: number, y = 2026) => ({ y, m, d });

describe('Sv. Vít', () => {
  it('Sunday admission and last entry to the cathedral', () => {
    expect(cathedralHours(day(6, 14)).open).toBe(12);
    expect(cathedralHours(day(6, 15)).open).toBe(9);
    expect(isOpenAt(cathedralHours(day(6, 14)), 8.5)).toBe(false); // Sunday services at 8.30 and 10.00 precede visitor hours.
    expect(isOpenAt(cathedralHours(day(6, 14)), 10)).toBe(false);
    expect(isOpenAt(cathedralHours(day(12, 15)), 6.5)).toBe(false); // Advent morning services precede the 9.00 opening.
    expect(isOpenAt(cathedralHours(day(6, 12)), 18)).toBe(false); // Friday evening Mass is after closing.
    expect(isOpenAt(cathedralHours(day(6, 15)), 16 + 39 / 60)).toBe(true);
    expect(isOpenAt(cathedralHours(day(6, 15)), 16 + 40 / 60)).toBe(false);
  });

  it('mimořádné hodiny mají přednost a platí jen pro vydaný rozpis', () => {
    expect(cathedralHours(day(12, 24))).toEqual({ open: 9, close: 12, lastEntry: 12 - 20 / 60 });
    expect(cathedralHours(day(1, 1, 2027))).toEqual({ open: 12.5, close: 17, lastEntry: 17 - 20 / 60 });
    expect(cathedralHours(day(12, 24, 2027)).open).toBe(9);
  });

  it('Zlatá ulička v zimě nezavírá před 17. hodinou, kromě 24. prosince', () => {
    expect(isOpenAt(VENUES.zlata.hours(day(12, 10)), 16.5)).toBe(true);
    expect(isOpenAt(VENUES.zlata.hours(day(12, 10)), 17)).toBe(false);
    expect(VENUES.zlata.hours(day(12, 24))).toBeNull();
  });

  it('tower has separate admission and summer/winter hours', () => {
    expect(southTowerHours(day(3, 31))).toEqual({ open: 10, close: 17, lastEntry: 16.5 });
    expect(southTowerHours(day(12, 24))).toBeNull();
    expect(southTowerHours(day(4, 1))).toEqual({ open: 10, close: 18, lastEntry: 17.5 });
    expect(southTowerHours(day(7, 1))?.close).toBe(18);
    expect(southTowerHours(day(10, 31))?.close).toBe(18);
    expect(southTowerHours(day(11, 1))?.close).toBe(17);
    expect(southTowerHours(day(2, 1))?.close).toBe(17);
    expect(VENUES.southTower.price).toBe(200);
    expect(VENUES.cathedral.price).toBe(450);
    expect(VENUES.cathedral.price).toBe(VENUES.zlata.price);
  });
});

describe('Josefov', () => {
  it('sobota, svátky a sezónní změny', () => {
    expect(josefovHours(day(6, 20))).toBeNull();
    expect(josefovHours(day(9, 21), true)).toBeNull();
    expect(josefovHours(day(4, 8))).toBeNull();
    expect(josefovHours(day(8, 31))?.close).toBe(19);
    expect(josefovHours(day(9, 1))?.close).toBe(18);
    expect(josefovHours(day(10, 16))?.close).toBe(18); // 17. 10. připadá na sobotu
    expect(josefovHours(day(10, 18))?.close).toBe(16.5);
    expect(josefovHours(day(12, 24))?.close).toBe(14);
  });

  it('Staronová má v zimě jiný režim a v pátek zavírá dříve', () => {
    expect(josefovHours(day(12, 10), true)?.close).toBe(17);
    expect(josefovHours(day(12, 10))?.close).toBe(16.5);
    expect(josefovHours(day(12, 11), true)?.close).toBeLessThan(16);
    expect(josefovHours(day(7, 23), true)?.open).toBe(11);
    expect(VENUES.oldNew.price).toBe(600);
    expect(VENUES.spanish.price).toBe(VENUES.oldNew.price);
    expect(VENUES.jewishCemetery.price).toBe(VENUES.oldNew.price);
    expect(VENUES.jewishMuseum.price).toBe(600);
    expect(VENUES.jewishMuseum.hours(day(6, 20))).toBeNull();
    expect(VENUES.jewishMuseum.hours(day(9, 21))).toBeNull();
    expect(VENUES.jewishMuseum.hours(day(7, 23))?.close).toBe(19);
    expect(VENUES.jewishMuseum.visitorInfo).toContain('600');
  });

  it('platnost přeskočí sobotu i dvojici svátků a funguje přes nový rok', () => {
    expect(ymd(josefovTicketUntil(day(6, 19)))).toBe(20260622);
    expect(ymd(josefovTicketUntil(day(4, 1)))).toBe(20260406);
    expect(ymd(josefovTicketUntil(day(12, 31)))).toBe(20270103);
  });
});
