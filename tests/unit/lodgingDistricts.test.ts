import { describe, expect, it } from 'vitest';
import { localApartmentOffers, lodgingSupplyAt, type LodgingOffer } from '../../src/activities/lodgingDistricts';
import { toLocal } from '../../src/geo/proj';

const CENTER = toLocal(50.07964, 14.41765);
const ZIZKOV = toLocal(50.08425, 14.44982);
const SMICHOV = toLocal(50.07620, 14.40660);

const offer = (id: number, x: number, z: number, kind: LodgingOffer['p']['kind'] = 'apartment'): LodgingOffer =>
  ({ p: { id, kind }, x, z, dist: 0 });

describe('místní nabídka ubytování', () => {
  it('omezuje nabídku doložených apartmánů podle tří různých vah', () => {
    const districts = [CENTER, ZIZKOV, SMICHOV];
    const offers = districts.flatMap(([x, z], i) => Array.from({ length: 4 }, (_, n) => offer(i * 10 + n, x, z)));
    for (const [i, [x, z]] of districts.entries()) {
      const result = localApartmentOffers(offers, x, z, () => true);
      expect(result.source).toBe('ipr-reference');
      if (result.source === 'default') throw new Error('Chybí místní nabídka');
      expect(result.apartments.map(({ p }) => p.id)).toEqual(Array.from({ length: 3 - i }, (_, n) => i * 10 + n));
    }
  });

  it('upřednostní volné místní dveře a ponechá prostor jen pro apartmány', () => {
    const [x, z] = SMICHOV;
    const offers = [offer(1, x, z), offer(2, x, z, 'hotel'), offer(3, x + 250, z), offer(4, x + 10, z)];
    const result = localApartmentOffers(offers, x, z, ({ id }) => id !== 1);
    expect(result.source).toBe('ipr-reference');
    if (result.source === 'default') throw new Error('Chybí místní nabídka');
    expect(result.apartments.map(({ p }) => p.id)).toEqual([4]);
  });

  it('označí výchozí režim pro ostatní druhy, místa a chybějící volný místní termín', () => {
    for (const kind of ['hotel', 'hostel', 'guest_house', 'botel', 'camp_site'] as const) {
      expect(lodgingSupplyAt(kind, ...CENTER)).toEqual({ source: 'default' });
    }
    expect(lodgingSupplyAt('apartment', 0, 0)).toEqual({ source: 'default' });
    expect(localApartmentOffers([], ...CENTER, () => true)).toEqual({ source: 'default' });
    expect(localApartmentOffers([offer(1, ...CENTER)], ...CENTER, () => false)).toEqual({ source: 'default' });
  });
});
