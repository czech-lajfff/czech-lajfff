import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { nactiPodobne, overPodobne, podobne } from '../../web/podobne.mjs';
import { readFileSync } from 'node:fs';
import cs from '../../web/texty/cs.mjs';
import en from '../../web/texty/en.mjs';

const cesta = (f) => fileURLToPath(new URL(`../../web/${f}`, import.meta.url));
const data = () => nactiPodobne(cesta('data/podobne-projekty.json'));
const nastaveni = JSON.parse(readFileSync(cesta('nastaveni.json'), 'utf8'));

describe('podobné projekty na webu', () => {
  it('data mají české projekty a katalogy', () => {
    expect(data().skupiny.map((s) => s.id)).toEqual(['cesko', 'katalogy']);
  });

  it.each([
    ['chybí jazyk', (d) => { delete d.skupiny[0].projekty[0].popis.en; }, /chybí en/],
    ['odkaz bez https', (d) => { d.skupiny[0].projekty[0].odkazy.web = 'http://example.org'; }, /https/],
    ['odkaz dvakrát', (d) => { d.skupiny[1].projekty[0].odkazy.web = d.skupiny[0].projekty[0].odkazy.web; }, /dvakrát/],
    ['sledovací parametr', (d) => { d.skupiny[0].projekty[0].odkazy.web += '?utm_source=x'; }, /parametry/],
    ['parametr za #', (d) => { d.skupiny[1].projekty[0].odkazy.karta += '?utm_source=x'; }, /parametry/],
    ['# mimo cestu', (d) => { d.skupiny[0].projekty[0].odkazy.web += '#utm_source=x'; }, /parametry/],
    ['štítek mimo věk', (d) => { d.skupiny[0].projekty[0].stitek = 'nové'; }, /štítek/],
    ['štítek jako pole', (d) => { d.skupiny[0].projekty[0].stitek = ['18+']; }, /štítek/],
    ['odkaz na X', (d) => { d.skupiny[0].projekty[0].odkazy.web = 'https://x.com/nekdo'; }, /na X/],
    ['odkaz na X s # místo cesty', (d) => { d.skupiny[0].projekty[0].odkazy.web = 'https://x.com#/nekdo'; }, /na X/],
    ['odkaz na Twitter', (d) => { d.skupiny[0].projekty[0].odkazy.web = 'https://twitter.com/nekdo'; }, /na X/],
    ['neznámý druh', (d) => { d.skupiny[0].projekty[0].odkazy.facebook = 'https://example.org'; }, /neznámý druh/],
  ])('schéma: %s', (_, pokaz, chyba) => {
    const d = structuredClone(data());
    pokaz(d);
    expect(() => overPodobne(d)).toThrow(chyba);
  });

  it('vygeneruje obě stránky a cizí odkazy otevírá bez odkazu zpět', () => {
    const stranky = new Map();
    const adresy = podobne({ data: data(), s: { ...nastaveni, repozitarVerejny: true }, texty: { cs, en }, verze: 'x', zapis: (f, html) => stranky.set(f, html) });
    expect([...stranky.keys()]).toEqual([adresy.cs, adresy.en]);
    const odkazy = data().skupiny.flatMap((s) => s.projekty.flatMap((p) => Object.values(p.odkazy)));
    for (const html of stranky.values()) {
      const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
      for (const url of odkazy) expect(main).toContain(`<a href="${url}" target="_blank" rel="noopener noreferrer"`);
      expect(main.match(/target="_blank"/g)).toHaveLength(main.match(/target="_blank" rel="noopener noreferrer"/g).length);
      expect(html).toContain(`hreflang="cs" href="${nastaveni.web}${adresy.cs}"`);
      expect(html).toContain(`hreflang="en" href="${nastaveni.web}${adresy.en}"`);
      expect(main.match(/<h3>[^<]*<span class="stitek">[^<]*/g)).toEqual(['<h3>Konec sezóny <span class="stitek">18+']);
      expect(main).not.toMatch(/<(img|script|iframe)/);
      expect(main).not.toMatch(/x\.com|twitter\.com|Rhiz3K/);
      expect(main).toContain('<a href="mailto:czech-lajfff@rhiz3k.dev">');
    }
  });
});
