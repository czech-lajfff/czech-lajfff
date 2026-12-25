// Jednoznačné hvězdičky hotelů z OSM (tools/lib/hotelStars.mjs).
import { describe, expect, it } from 'vitest';
// @ts-expect-error — sdílený JS modul pipeline
import { hotelStars } from '../../tools/lib/hotelStars.mjs';

describe('hotelStars: jednoznačná třída hotelu', () => {
  it('přijme jen 2 až 5 po odříznutí mezer, číslo i řetězec', () => {
    expect([2, 3, 4, 5].map((stars) => hotelStars({ tourism: 'hotel', stars: String(stars) }))).toEqual([2, 3, 4, 5]);
    expect(hotelStars({ tourism: 'hotel', stars: 4 })).toBe(4);
    expect(hotelStars({ tourism: 'hotel', stars: ' 5 ' })).toBe(5);
  });

  it('odmítne rozsahy, desetinná čísla, nečíselné a chybějící hodnoty', () => {
    expect(hotelStars()).toBeUndefined();
    expect(hotelStars({})).toBeUndefined();
    expect(hotelStars({ tourism: 'hotel' })).toBeUndefined();
    expect(hotelStars({ tourism: 'hotel', stars: '' })).toBeUndefined();
    expect(hotelStars({ tourism: 'hotel', stars: '2-3' })).toBeUndefined();
    expect(hotelStars({ tourism: 'hotel', stars: '4.0' })).toBeUndefined();
    expect(hotelStars({ tourism: 'hotel', stars: '04' })).toBeUndefined();
    expect(hotelStars({ tourism: 'hotel', stars: '3;4' })).toBeUndefined();
    expect(hotelStars({ tourism: 'hotel', stars: 'abc' })).toBeUndefined();
  });

  it('odmítne jiný druh ubytování, i s platnými hvězdami, a hranice 1 a 6', () => {
    expect(hotelStars({ tourism: 'hostel', stars: '4' })).toBeUndefined();
    expect(hotelStars({ tourism: 'guest_house', stars: '3' })).toBeUndefined();
    expect(hotelStars({ tourism: 'Hotel', stars: '4' })).toBeUndefined();
    expect(hotelStars({ tourism: 'hotel', stars: '1' })).toBeUndefined();
    expect(hotelStars({ tourism: 'hotel', stars: '0' })).toBeUndefined();
    expect(hotelStars({ tourism: 'hotel', stars: '6' })).toBeUndefined();
    expect(hotelStars({ tourism: 'hotel', stars: '-4' })).toBeUndefined();
  });
});
