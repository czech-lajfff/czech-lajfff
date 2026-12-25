import { describe, it, expect } from 'vitest';
import { poiName, sourceName } from '../../src/data/placeNames.mjs';

describe('vlastní jména míst', () => {
  it.each([{ brand: 'X' }, { 'brand:wikidata': 'Q1' }, { shop: 'books' }, { amenity: 'ice_cream' },
    { tourism: 'hotel' }, { craft: 'bakery' }, { office: 'company' }, { landuse: 'retail' }, { building: 'retail' }, { 'building:part': 'supermarket' }])(
    'nepřebírá jméno provozovny ani při smíšených tazích %o', tags => {
      expect(sourceName({ name: 'Podnik', ...tags, 'operator:type': 'public' }, 'museum')).toBeUndefined();
    });
  it.each([
    ['Divadlo (test)', { building: 'yes', amenity: 'theatre' }],
    ['Kostel (test)', { building: 'church', amenity: 'place_of_worship' }],
    ['Muzeum (test)', { building: 'yes', tourism: 'museum' }],
    ['Radnice (test)', { building: 'civic', amenity: 'townhall' }],
  ])('vyváží jméno nekomerční stavby %s i bez tagu provozovatele', (name, tags) => {
    expect(sourceName({ name, ...tags })).toBe(name);
  });
  it.each([{ shop: 'books' }, { amenity: 'restaurant' }])(
    'nevyváží jméno značkové provozovny ani v záznamu budovy %o', tags => {
      expect(sourceName({ building: 'yes', name: 'Podnik', brand: 'Značka', ...tags })).toBeUndefined();
    });
  it('nedůvěřuje jménu obchodní kategorie ani u staré dlaždice', () => {
    expect(poiName('cafe', 'Podnik')).toBeUndefined();
  });
  it('u kulturních míst rozlišuje instituci a neověřenou provozovnu', () => {
    expect(poiName('museum', 'Podnik')).toBeUndefined();
    expect(sourceName({ name: 'Podnik', tourism: 'museum' }, 'museum')).toBeUndefined();
    expect(poiName('theatre', 'Národní divadlo')).toBe('Národní divadlo');
    const publicName = sourceName({ name: 'Městská galerie', 'operator:type': 'municipal' }, 'museum');
    expect(publicName).toBe('Městská galerie');
    expect(poiName('museum', publicName)).toBeUndefined(); // bez surových tagů nelze ověřit původ jména
    expect(sourceName({ name: 'Radnice', amenity: 'townhall' })).toBe('Radnice');
  });
});
