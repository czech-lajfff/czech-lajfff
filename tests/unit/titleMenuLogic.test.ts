import { describe, expect, it } from 'vitest';
import { titleFooterLinks, titleGridIndex } from '../../src/ui/titleMenuLogic';

describe('odkazy úvodní nabídky', () => {
  const page = 'https://prague-lajfff.rhiz3k.dev/';

  it('zobrazí jen platné http(s) adresy v pořadí repozitář a stránky', () => {
    expect(titleFooterLinks({
      repo: 'https://github.com/czech-lajfff/czech-lajfff',
      site: 'https://prague-lajfff.rhiz3k.dev/',
    }, page)).toEqual([
      { key: 'repo', href: 'https://github.com/czech-lajfff/czech-lajfff' },
      { key: 'site', href: 'https://prague-lajfff.rhiz3k.dev/about' },
    ]);
    expect(titleFooterLinks({}, page)).toEqual([]);
    expect(titleFooterLinks({ repo: '', site: undefined }, page)).toEqual([]);
  });

  it('odkaz na vlastní web na stejné stránce vede na /about, jiná cesta zůstane', () => {
    expect(titleFooterLinks({ site: page }, page)).toEqual([{ key: 'site', href: 'https://prague-lajfff.rhiz3k.dev/about' }]);
    expect(titleFooterLinks({ site: 'https://prague-lajfff.rhiz3k.dev/hra/' }, page)).toEqual([
      { key: 'site', href: 'https://prague-lajfff.rhiz3k.dev/hra/' },
    ]);
    expect(titleFooterLinks({ site: page }, 'https://prague-lajfff.rhiz3k.dev/hra/')).toEqual([
      { key: 'site', href: page },
    ]);
  });

  it('nebezpečné nebo neplatné adresy vynechá, relativní doplní podle stránky', () => {
    expect(titleFooterLinks({
      repo: 'javascript:alert(1)', site: 'ftp://example.com/',
    }, page)).toEqual([]);
    expect(titleFooterLinks({ repo: 'http://[invalid' }, page)).toEqual([]);
    expect(titleFooterLinks({ repo: '/code' }, page)).toEqual([
      { key: 'repo', href: 'https://prague-lajfff.rhiz3k.dev/code' },
    ]);
  });
});

describe('pohyb fokusu v mřížce režimů', () => {
  it('šipky procházejí dvousloupcovou mřížku a přes okraj nezacyklí', () => {
    expect(titleGridIndex(0, 'ArrowRight', 8, 2)).toBe(1);
    expect(titleGridIndex(0, 'ArrowDown', 8, 2)).toBe(2);
    expect(titleGridIndex(2, 'ArrowUp', 8, 2)).toBe(0);
    expect(titleGridIndex(4, 'ArrowLeft', 8, 2)).toBe(3);
    expect(titleGridIndex(0, 'ArrowLeft', 8, 2)).toBe(0);
    expect(titleGridIndex(7, 'ArrowRight', 8, 2)).toBe(7);
    expect(titleGridIndex(7, 'ArrowDown', 8, 2)).toBe(7);
  });

  it('Home a End skočí na první a poslední kartu i v jednom sloupci', () => {
    expect(titleGridIndex(5, 'Home', 8, 2)).toBe(0);
    expect(titleGridIndex(2, 'End', 8, 2)).toBe(7);
    expect(titleGridIndex(1, 'ArrowDown', 8, 1)).toBe(2);
    expect(titleGridIndex(1, 'ArrowUp', 8, 1)).toBe(0);
    expect(titleGridIndex(99, 'ArrowLeft', 8, 2)).toBe(6);
  });

  it('neznámá klávesa a prázdný seznam nechají rozhodnutí na prohlížeči', () => {
    expect(titleGridIndex(0, 'Enter', 8, 2)).toBeNull();
    expect(titleGridIndex(0, 'a', 8, 2)).toBeNull();
    expect(titleGridIndex(0, 'ArrowDown', 0, 2)).toBeNull();
  });
});
