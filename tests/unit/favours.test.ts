import { describe, expect, it } from 'vitest';
import { escortStatus, followStep, guideAvailable, lightClothes, recipient } from '../../src/city/favourLogic';

describe('Služby chodcům', () => {
  it('nabízí smysluplnou pěší vzdálenost jen některým chodcům', () => {
    expect([24,25,250,251].map(d => guideAvailable(8,d))).toEqual([false,true,true,false]);
    expect(guideAvailable(7,60)).toBe(false);
  });
  it('doprovod uspěje až po příchodu obou a končí při ztrátě kontaktu', () => {
    expect(escortStatus(8,10,2)).toBe('walking');
    expect(escortStatus(8,2,10)).toBe('walking');
    expect(escortStatus(3,4,7)).toBe('arrived');
    expect(escortStatus(36,8,44)).toBe('lost');
  });
  it('nepředbíhá a postupuje v metrech za sekundu', () => {
    expect(followStep(1,1.4,1)).toBe(0);
    expect(followStep(8,1.4,.5)).toBe(.7);
    expect(followStep(2,1.4,1)).toBeCloseTo(.4);
  });
  it('nález nelze odevzdat přes stěnu ani ze střechy služebny', () => {
    expect(recipient(2, false, 50, 0)).toBeNull();
    expect(recipient(Infinity, false, 8, 15)).toBeNull();
    expect(recipient(2, true, 50, 0)).toBe('owner');
    expect(recipient(Infinity, false, 8, 0)).toBe('police');
  });
  it('popis vychází z viditelné barvy oděvu', () => {
    expect(lightClothes(0x282838)).toBe(false);
    expect(lightClothes(0xe4dab9)).toBe(true);
  });
});
