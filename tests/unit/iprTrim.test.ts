import { describe, expect, it } from 'vitest';
// @ts-expect-error testovací pomůcka bez deklarací
import { checkTrim } from '../lib/ipr-trim.mjs';

const before = [1, 2, 3, 4, 5, 6];

describe('ipr-trim: checkTrim', () => {
  it('bez pásů musí být pole přesně stejné', () => {
    expect(() => checkTrim(before, [...before], false)).not.toThrow();
    expect(() => checkTrim(before, [4, 5, 6, 1, 2, 3], false)).toThrow();
    expect(() => checkTrim(before, [...before], undefined)).not.toThrow();
  });

  it('v pásech smí přeskupit celé trojúhelníky', () => {
    expect(() => checkTrim(before, [4, 5, 6, 1, 2, 3], true)).not.toThrow();
    expect(() => checkTrim(before, [...before], true)).not.toThrow();
  });

  it('v pásech nesmí změnit pořadí vrcholů v trojúhelníku', () => {
    expect(() => checkTrim(before, [2, 1, 3, 4, 5, 6], true)).toThrow();
  });

  it('v pásech nesmí změnit souřadnice vrcholu', () => {
    expect(() => checkTrim(before, [1, 2, 3, 4, 5, 99], true)).toThrow();
  });

  it('v pásech nesmí změnit délku ani násobek tří', () => {
    expect(() => checkTrim(before, [1, 2, 3], true)).toThrow();
    expect(() => checkTrim([1, 2, 3, 4], [1, 2, 3, 4], true)).toThrow();
  });

  it('duplicitní trojúhelníky musí zůstat v počtu', () => {
    const dup = [1, 2, 3, 1, 2, 3];
    expect(() => checkTrim(dup, [1, 2, 3, 1, 2, 3], true)).not.toThrow();
    expect(() => checkTrim(dup, [1, 2, 3, 4, 5, 6], true)).toThrow();
  });
});
