import { describe, expect, it } from 'vitest';
import { lodSteps, LOD_BAND } from '../../src/world/viewLod';

describe('pokrytí hrubšího LOD', () => {
  for (const width of Object.values(LOD_BAND)) it(`pásmo ${width} m má uzavřené kraje a 16 stupňů`, () => {
    const end = 700;
    expect(lodSteps(0, end, width)).toBe(0);
    for (let i = 0; i <= 16; i++) expect(lodSteps(end - width + width * i / 16, end, width)).toBe(i);
    expect(lodSteps(900, end, width)).toBe(16);
  });
});
