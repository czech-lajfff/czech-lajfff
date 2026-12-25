import { describe, expect, it } from 'vitest';
// @ts-expect-error testovací pomůcka bez deklarací
import { catalogs, parts, roofFile } from '../lib/ipr-catalog.mjs';

describe('ipr-catalog: roofFile', () => {
  it('dlaždice schváleného mostu mají příponu .roofs.bin', () => {
    expect(roofFile('t_2_-2.bin')).toBe('t_2_-2.roofs.bin');
    expect(roofFile('t_2_-3.bin')).toBe('t_2_-3.roofs.bin');
  });

  it('běžné dlaždice zůstávají beze změny', () => {
    expect(roofFile('t_0_0.bin')).toBe('t_0_0.bin');
    expect(roofFile('t_-2_0.bin')).toBe('t_-2_0.bin');
    expect(roofFile('t_10_20.bin')).toBe('t_10_20.bin');
  });

  it('neplatné jméno souboru vyhazuje chybu', () => {
    expect(() => roofFile('foo.bin')).toThrow();
    expect(() => roofFile('t_0_0.roofs.bin')).toThrow();
  });
});

describe('ipr-catalog: katalogové oddíly', () => {
  it('catalogs začíná implicitním oddílem a dál obsahuje unikátní hodnoty parts', () => {
    expect(catalogs[0]).toBeUndefined();
    expect(catalogs.length).toBe(new Set(Object.values(parts)).size + 1);
    expect(new Set(catalogs.slice(1)).size).toBe(catalogs.length - 1);
  });

  it('parts se načítají z JSON registru jako neprázdný objekt', () => {
    expect(typeof parts).toBe('object');
    expect(Object.keys(parts).length).toBeGreaterThan(0);
  });
});
