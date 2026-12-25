import { describe, expect, it } from 'vitest';
import { summerSurfaceAt } from '../../src/city/summerExposure';
import { toLocal } from '../../src/geo/proj';

const park = toLocal(50.0753, 14.41939);
const street = toLocal(50.075635, 14.42326);
const summer = {
  month: 6, elevation: 52, temp: 29, cloud: 0.08, fog: 0,
  rain: 0, snow: 0, wet: 0, snowCover: 0,
};

describe('srovnání letního povrchu', () => {
  it('rozliší obě místa a skončí vně pilotu', () => {
    expect(summerSurfaceAt(...park, summer)).toBe('park');
    expect(summerSurfaceAt(...street, summer)).toBe('street');
    expect(summerSurfaceAt(park[0] + 16, park[1], summer)).toBeNull();
    expect(summerSurfaceAt(0, 0, summer)).toBeNull();
  });

  it.each([5, 6, 7])('platí v letním měsíci %s', (month) => {
    expect(summerSurfaceAt(...street, { ...summer, month })).toBe('street');
  });

  it.each([
    { month: 0 }, { month: 11 }, { month: 4 }, { month: 8 },
    { elevation: 10 }, { temp: 21 }, { cloud: 0.8 }, { fog: 0.4 },
    { rain: 0.6 }, { snow: 0.7 }, { wet: 0.4 }, { snowCover: 0.5 },
  ])('skryje srovnání při %j', (conditions) => {
    expect(summerSurfaceAt(...park, { ...summer, ...conditions })).toBeNull();
    expect(summerSurfaceAt(...street, { ...summer, ...conditions })).toBeNull();
  });
});
