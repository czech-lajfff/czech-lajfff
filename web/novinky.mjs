// Novinky: /novinky/ a /en/news/, k tomu RSS. Nový den = nový soubor novinky/RRRR-MM-DD.md, v kódu se nic nemění.
// V souboru jsou oba jazyky oddělené řádkem `---`, každý začíná nadpisem `# … – 26. prosince 2026` nebo `# … – 26 December 2026`;
// podle data v nadpisu se pozná jazyk a ověří název souboru. Řádek `**Pražský hrad**` je mezititulek, slovo Issues odkáže na GitHub.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { esc, ram } from './sablona.mjs';

const V_RSS = 30;
const datum = (den, jazyk) => new Intl.DateTimeFormat(jazyk === 'cs' ? 'cs-CZ' : 'en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(den)).replace(/\s/g, ' ');

/** Rozdělí soubor jednoho dne na { den, cs: { titulek, telo }, en: … }; chyba v názvu, datu nebo chybějící jazyk sestavení zastaví. */
export function rozdel(soubor, text) {
  const den = /^(\d{4}-\d{2}-\d{2})\.md$/.exec(soubor)?.[1];
  if (!den || new Date(den).toJSON()?.slice(0, 10) !== den) throw new Error(`Novinky ${soubor}: název má být RRRR-MM-DD.md`);
  const ven = { den };
  for (const cast of text.replace(/\r/g, '').split(/^---\s*$/m)) {
    const [, titulek, telo] = /^\s*# (.+)\n([\s\S]*)$/.exec(cast) ?? [];
    const nadpis = titulek?.trim().replace(/\s/g, ' ') ?? '';
    // Před dnem nesmí být další číslice, jinak by 6. prosince přijalo i nadpis „26. prosince“.
    const jazyk = ['cs', 'en'].find((j) => nadpis.endsWith(datum(den, j)) && !/\d$/.test(nadpis.slice(0, -datum(den, j).length)));
    if (!jazyk) throw new Error(`Novinky ${soubor}: nadpis „${titulek ?? ''}“ má končit datem ${datum(den, 'cs')} nebo ${datum(den, 'en')}`);
    if (ven[jazyk] || !telo.trim()) throw new Error(`Novinky ${soubor}: jazyk ${jazyk} je dvakrát, nebo bez textu`);
    ven[jazyk] = { titulek: titulek.trim(), telo: telo.trim() };
  }
  if (!ven.cs || !ven.en) throw new Error(`Novinky ${soubor}: chybí ${ven.cs ? 'anglická' : 'česká'} část`);
  return ven;
}

/** Všechny dny, nejnovější první. Bez souborů (git prázdnou složku nedrží) se stránka ani odkazy nevytvoří. */
export const nacti = (slozka) => (existsSync(slozka) ? readdirSync(slozka) : []).sort().reverse().map((f) => rozdel(f, readFileSync(join(slozka, f), 'utf8')));

/** Slovo Issues v prostém textu odkáže na `url`; hotové odkazy a kód nechá být. `deti` jsou části řádku z MarkdownIt. */
export function odkazIssues(deti, Token, url) {
  let vOdkazu = 0;
  return deti.flatMap((k) => {
    if (k.type === 'link_open') vOdkazu++;
    if (k.type === 'link_close') vOdkazu--;
    if (k.type !== 'text' || vOdkazu) return [k];
    return k.content.split(/\b(Issues)\b/).filter(Boolean).flatMap((cast) => {
      const text = new Token('text', '', 0);
      text.content = cast;
      if (cast !== 'Issues') return [text];
      const zacatek = new Token('link_open', 'a', 1);
      zacatek.attrs = [['href', url]];
      return [zacatek, text, new Token('link_close', 'a', -1)];
    });
  });
}

/** Samostatný odstavec (ne v seznamu ani citaci), který je celý uvnitř jediné dvojice **…**, změní na mezititulek h3; odkazy i kód uvnitř nechá. `tokens` jsou z MarkdownIt. */
export function mezititulky(tokens) {
  tokens.forEach((k, i) => {
    if (k.type !== 'inline' || tokens[i - 1].type !== 'paragraph_open' || tokens[i - 1].level) return;
    const casti = k.children.filter((c) => c.type !== 'text' || c.content);
    let hloubka = 0;
    const konec = casti.findIndex((c) => { hloubka += (c.type === 'strong_open') - (c.type === 'strong_close'); return !hloubka; });
    if (casti.length < 3 || konec !== casti.length - 1) return;
    tokens[i - 1].tag = tokens[i + 1].tag = 'h3';
    k.children = casti.slice(1, -1);
  });
}

/** `md` je MarkdownIt bez HTML; `zapisSoubor(cesta, text)` uloží RSS. Vrací dvojici adres pro sitemap. */
export function novinky({ dny, md, s, texty, verze, zapis, zapisSoubor }) {
  md.core.ruler.push('mezititulky', ({ tokens }) => mezititulky(tokens));
  if (s.repozitarVerejny && s.repozitar) md.core.ruler.push('issues', ({ tokens, Token }) => {
    for (const k of tokens) if (k.type === 'inline') k.children = odkazIssues(k.children, Token, `${s.repozitar}/issues`);
  });
  const nazev = s.nazev.join(' ');
  for (const [t, druhy] of [[texty.cs, texty.en], [texty.en, texty.cs]]) {
    const n = t.novinky, url = t.novinkyUrl, zaznamy = dny.map((d) => ({ den: d.den, titulek: d[t.jazyk].titulek, html: md.render(d[t.jazyk].telo) }));
    const clanky = zaznamy.map((z) => `<article id="${z.den}"><h2><a href="#${z.den}"><time datetime="${z.den}">${esc(z.titulek)}</time></a></h2>${z.html}</article>`).join('\n');
    zapis(url, ram({ t, s, verze, titulek: `${n.titulek} · {{nazev}}`, popis: n.popis, cesta: url, druha: druhy.novinkyUrl,
      hlava: `<link rel="alternate" type="application/rss+xml" title="${esc(`${nazev}: ${n.titulek}`)}" href="${url}rss.xml">\n`,
      telo: `<main id="obsah" class="text novinky" tabindex="-1"><h1>${n.titulek}</h1><p>${n.uvod} <a href="${url}rss.xml">RSS</a>.</p>${clanky}<p class="zpet"><a href="${t.koren}">${n.zpet}</a></p></main>` }), t.jazyk);
    zapisSoubor(`${url}rss.xml`, `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
<title>${esc(`${nazev}: ${n.titulek}`)}</title><link>${s.web}${url}</link><description>${esc(n.popis)}</description><language>${t.jazyk}</language>
<atom:link href="${s.web}${url}rss.xml" rel="self" type="application/rss+xml"/>
${zaznamy.slice(0, V_RSS).map((z) => `<item><title>${esc(z.titulek)}</title><link>${s.web}${url}#${z.den}</link><guid>${s.web}${url}#${z.den}</guid><pubDate>${new Date(z.den).toUTCString()}</pubDate><description>${esc(z.html)}</description></item>`).join('\n')}
</channel></rss>
`);
  }
  return { cs: texty.cs.novinkyUrl, en: texty.en.novinkyUrl };
}
