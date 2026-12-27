import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mezititulky, nacti, odkazIssues, rozdel } from '../../web/novinky.mjs';

const en = '# Early alpha – 27 December 2026\n\n**Fixes**\n- One.\n', cs = '# Raná alfa – 27. prosince 2026\n\n**Opravy**\n- Jedna.\n';

describe('novinky na webu', () => {
  it('všechna vydání v repozitáři mají oba jazyky a správné datum, nejnovější první', () => {
    const vydani = nacti(fileURLToPath(new URL('../../web/novinky', import.meta.url)));
    expect(vydani.length).toBeGreaterThan(0);
    for (const v of vydani) expect([v.cs.telo, v.en.telo].every(Boolean)).toBe(true);
  });

  it('řadí podle dne a pořadí čísla, ne podle abecedy názvů', () => {
    const slozka = mkdtempSync(join(tmpdir(), 'novinky-'));
    try {
      for (const id of ['2026-12-26', '2026-12-27', '2026-12-27-10', '2026-12-27-2']) {
        const [rok, , den, cislo] = id.split('-'), pripona = cislo ? ` (${cislo})` : '';
        writeFileSync(join(slozka, `${id}.md`), `# ${Number(den)} December ${rok}${pripona}\n\nText.\n\n---\n\n# ${Number(den)}. prosince ${rok}${pripona}\n\nText.\n`);
      }
      expect(nacti(slozka).map((v) => v.id)).toEqual(['2026-12-27-10', '2026-12-27-2', '2026-12-27', '2026-12-26']);
    } finally {
      rmSync(slozka, { recursive: true, force: true });
    }
  });

  it('další vydání dne má vlastní kotvu a pořadí v nadpisu', () => {
    const druhe = (t) => t.replace(/(2026)\n/, '$1 (2)\n');
    expect(rozdel('2026-12-27-2.md', `${druhe(en)}\n---\n${druhe(cs)}`)).toMatchObject({ id: '2026-12-27-2', den: '2026-12-27', poradi: 2 });
    expect(rozdel('2026-12-27.md', `${en}\n---\n${cs}`)).toMatchObject({ id: '2026-12-27', poradi: 1 });
    expect(() => rozdel('2026-12-27-2.md', `${en}\n---\n${cs}`)).toThrow(/má končit datem/);
    expect(() => rozdel('2026-12-27.md', `${druhe(en)}\n---\n${druhe(cs)}`)).toThrow(/má končit datem/);
    expect(() => rozdel('2026-12-27-1.md', `${en}\n---\n${cs}`)).toThrow(/RRRR-MM-DD/);
  });

  it('jazyk pozná podle data v nadpisu, na pořadí nezáleží', () => {
    const d = rozdel('2026-12-27.md', `${en}\n---\n\n${cs}`);
    expect(d).toEqual(rozdel('2026-12-27.md', `${cs}\n---\n\n${en}`));
    expect(d.cs).toEqual({ titulek: 'Raná alfa – 27. prosince 2026', telo: '**Opravy**\n- Jedna.' });
  });

  it('bez složky s texty vrátí prázdný seznam', () => expect(nacti('/neexistuje/novinky')).toEqual([]));

  it('Issues v textu odkáže na GitHub, hotový odkaz a kód nechá být', () => {
    class Token { constructor(type) { this.type = type; } }
    const t = (type, content) => Object.assign(new Token(type), { content });
    const hotovy = Object.assign(new Token('link_open'), { attrs: [['href', 'https://example.org/report']] });
    const ven = odkazIssues([hotovy, t('text', 'Issues'), t('link_close'), t('code_inline', 'Issues'), t('text', ' a v Issues.')], Token, 'https://g/issues');
    expect(ven.map((k) => k.attrs?.[0][1] ?? k.content ?? k.type)).toEqual(['https://example.org/report', 'Issues', 'link_close', 'Issues', ' a v ', 'https://g/issues', 'Issues', 'link_close', '.']);
  });

  // Tokeny jako z MarkdownIt, který je závislostí jen webu a v testech simulace chybí; „**“ otevírá nebo zavírá tučné písmo.
  it.each([
    ['celý tučný', ['**', 'Opravy', '**'], 'Opravy'],
    ['s odkazem na konci', ['', '**', 'Nové ', '<a>', 'odkazy', '</a>', '**', ''], 'Nové <a>odkazy</a>'],
    ['s kódem na začátku', ['**', '`npm test`', ' běží', '**'], '`npm test` běží'],
    ['se dvěma tučnými úseky', ['**', 'Nové', '**', ' a ', '**', 'staré', '**'], null],
    ['tučný jen zčásti', ['**', 'Nové', '**', ' odkazy'], null],
    ['tučný v těsném seznamu', ['**', 'Nové', '**'], null, 2, true],
    ['tučný v seznamu s prázdnými řádky', ['**', 'Nové', '**'], null, 2],
  ])('mezititulek, odstavec %s', (_, casti, vnitrek, level = 0, hidden = false) => {
    let tucne = false;
    const typ = (c) => (c === '**' ? ((tucne = !tucne) ? 'strong_open' : 'strong_close') : { '<a>': 'link_open', '</a>': 'link_close' }[c] ?? (c.startsWith('`') ? 'code_inline' : 'text'));
    const children = casti.map((content) => ({ type: typ(content), content })), tokens = [{ type: 'paragraph_open', tag: 'p', level, hidden }, { type: 'inline', children }, { type: 'paragraph_close', tag: 'p', level, hidden }];
    mezititulky(tokens);
    expect([tokens[0].tag, tokens[2].tag]).toEqual(vnitrek ? ['h3', 'h3'] : ['p', 'p']);
    expect(tokens[1].children.map((c) => c.content).join('')).toBe(vnitrek ?? casti.join(''));
  });

  it.each([['česky', 'cs', '26. prosince 2026'], ['anglicky', 'en', '26 December 2026']])('v souboru z 6. prosince neprojde nadpis z 26. prosince: %s', (_, jazyk, spatne) => {
    const dobre = { cs: '6. prosince 2026', en: '6 December 2026' }, soubor = (d) => `# ${d.cs}\n\nText.\n\n---\n\n# Alpha – ${d.en}\n\nText.\n`;
    expect(rozdel('2026-12-06.md', soubor(dobre)).cs.titulek).toBe('6. prosince 2026');
    expect(() => rozdel('2026-12-06.md', soubor({ ...dobre, [jazyk]: spatne }))).toThrow(/má končit datem/);
  });

  it.each([
    ['2026-12-28.md', `${en}\n---\n${cs}`, /má končit datem/],
    ['2026-12-27.md', en, /chybí česká část/],
    ['2026-12-27.md', `${cs}\n---\n${cs}`, /je dvakrát/],
    ['2026-02-30.md', `${en}\n---\n${cs}`, /RRRR-MM-DD/],
    ['zitra.md', `${en}\n---\n${cs}`, /RRRR-MM-DD/],
  ])('%s s chybou sestavení zastaví', (soubor, text, chyba) => expect(() => rozdel(soubor, text)).toThrow(chyba));
});
