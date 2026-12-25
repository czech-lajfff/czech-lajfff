import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { hotelStars } from '../../tools/lib/hotelStars.mjs';

describe('přenos hotelových hvězdiček z OSM', () => {
  it('přenese jen jednoznačnou třídu turistického hotelu', () => {
    expect([2, 3, 4, 5].map(stars => hotelStars({ tourism: 'hotel', stars: String(stars) }))).toEqual([2, 3, 4, 5]);
    expect(hotelStars({ tourism: 'hotel', stars: '2-3' })).toBeUndefined();
    expect(hotelStars({ tourism: 'hostel', stars: '4' })).toBeUndefined();
    expect(hotelStars({ tourism: 'hotel', stars: '6' })).toBeUndefined();
  });

  it('světový index obsahuje anonymní pražské třídy hotelů', () => {
    const world = JSON.parse(readFileSync(new URL('../../public/data/world/index.json', import.meta.url), 'utf8'));
    const ratings = world.hotelStars;
    expect(ratings['3975404560']).toBe(5);
    expect(Object.keys(ratings).length).toBeGreaterThan(100);
    expect(Object.values(ratings).every(stars => [2, 3, 4, 5].includes(stars))).toBe(true);
    expect(world.list).toHaveLength(575);
  });
});
