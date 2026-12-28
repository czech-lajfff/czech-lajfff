// Převod web/dokumentace/{cs,en}/**/*.md na stránky /dokumentace/<adresa>/ a /en/docs/<adresa>/.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import MarkdownIt from 'markdown-it';
import { esc, ram } from './sablona.mjs';

const POPISKY = {
  cs: { obsah: 'Dokumentace', stranky: 'Stránky dokumentace', overeno: 'Naposledy porovnáno se simulací', brzy: 'již brzy', kodBrzy: 'Zdrojový kód teprve otevřeme na GitHubu. Do té doby příspěvky nepřijímáme.', kod: (u) => `Zdrojový kód je na [GitHubu](${u}). Chybu nebo nápad popiš v issue, pull request pošli až po domluvě.`, skupiny: { zaciname: 'Začínáme', postupy: 'Postupy', prehledy: 'Přehledy', data: 'Data a technika', prispevatele: 'Pro přispěvatele' } },
  en: { obsah: 'Documentation', stranky: 'Documentation pages', overeno: 'Last checked against the simulation', brzy: 'coming soon', kodBrzy: 'We have yet to open the source code on GitHub. Until then, we are not accepting contributions.', kod: (u) => `The source code is on [GitHub](${u}). Describe a bug or an idea in an issue, and send a pull request only once we have agreed on it.`, skupiny: { zaciname: 'Getting started', postupy: 'How to', prehledy: 'Reference', data: 'Data and technology', prispevatele: 'For contributors' } },
};
/** Stejné pravidlo jako anchor() v web/dokumentace/kontrola.mjs. */
const kotva = (x) => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
const projdi = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? projdi(join(d, e.name)) : e.name.endsWith('.md') ? [join(d, e.name)] : []));

/** Texty rozhraní ze src/i18n/strings/*.ts: v každém souboru je nejdřív cs, potom en. */
function rozhrani(koren) {
  const ven = { cs: new Map(), en: new Map() }, slozka = join(koren, 'src/i18n/strings');
  for (const f of readdirSync(slozka).filter((x) => x.endsWith('.ts'))) {
    const text = readFileSync(join(slozka, f), 'utf8'), pul = text.indexOf('export const en');
    if (pul < 0) continue;
    for (const [j, cast] of [['cs', text.slice(0, pul)], ['en', text.slice(pul)]]) {
      for (const m of cast.matchAll(/'([\w.-]+)':\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g)) ven[j].set(m[1], (m[2] ?? m[3]).replace(/\\(.)/g, '$1'));
    }
  }
  return ven;
}

export function dokumentace({ zdroj, koren, s, texty, verze, zapis }) {
  const ui = rozhrani(koren), verzeSim = JSON.parse(readFileSync(join(koren, 'package.json'), 'utf8')).version, dvojice = new Map();
  // rozměry obrázků, aby stránka při načítání neposkakovala; soubor hlídá a přepisuje web/dokumentace/kontrola.mjs --zapsat
  const rozmery = JSON.parse(readFileSync(join(zdroj, 'obrazky.json'), 'utf8'));
  for (const j of ['cs', 'en']) {
    const t = texty[j], P = POPISKY[j], zaklad = t.dokumentaceUrl, stranky = new Map();
    const url = (a) => (a === '/' ? zaklad : `${zaklad}${a}/`);
    for (const f of projdi(join(zdroj, j))) {
      const md = readFileSync(f, 'utf8'), h = /^---\n([\s\S]*?)\n---\n/.exec(md);
      if (!h) throw new Error(`${f}: chybí hlavička`);
      const meta = Object.fromEntries(h[1].split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]));
      const hodnoty = { nazev: s.nazev.join(' '), repozitar: s.repozitarVerejny && s.repozitar ? s.repozitar : P.brzy, stavRepozitare: s.repozitarVerejny && s.repozitar ? P.kod(s.repozitar) : P.kodBrzy, spustitUrl: s.spustitUrl ? `<${s.spustitUrl}>` : P.brzy, podrobnaPlochaPrahyProcent: s.podrobnaPlochaPrahyProcent, verze: verzeSim };
      const znacky = (x) => x.replace(/\{\{([^}]*)\}\}/g, (m, k) => {
        const v = k.startsWith('ui:') ? ui[j].get(k.slice(3)) : hodnoty[k];
        if (v === undefined) throw new Error(`${f}: neznámá značka ${m}`);
        return v;
      });
      const klic = relative(join(zdroj, j), f);
      stranky.set(f, { klic, skupina: dirname(klic), url: url(meta.adresa), titulek: znacky(meta.titulek), popis: znacky(meta.popis), overeno: meta.overeno, telo: znacky(md.slice(h[0].length).replace(/^<!-- \/?tabulka[^>]*-->\n?/gm, '')) });
      dvojice.set(klic, { ...dvojice.get(klic), [j]: url(meta.adresa) });
    }
    for (const [f, p] of stranky) {
      const md = new MarkdownIt({ html: false, typographer: false });
      md.core.ruler.push('web', (st) => {
        st.tokens.forEach((tok, i) => {
          if (tok.type === 'heading_open') tok.attrSet('id', kotva(st.tokens[i + 1].children.filter((c) => c.type === 'text' || c.type === 'code_inline').map((c) => c.content).join('')));
          for (const c of tok.children ?? []) if (c.type === 'image') {
            const src = c.attrGet('src'), r = Object.hasOwn(rozmery, src) ? rozmery[src] : null;
            if (!(r?.width > 0 && r?.height > 0)) throw new Error(`${f}: obrázek ${src} nemá rozměry v obrazky.json (doplní je node web/dokumentace/kontrola.mjs --zapsat)`);
            c.attrSet('width', String(r.width));
            c.attrSet('height', String(r.height));
            c.attrSet('loading', 'lazy');
            c.attrSet('decoding', 'async');
          } else if (c.type === 'link_open') {
            const [cesta, hash] = c.attrGet('href').split('#');
            if (!cesta.endsWith('.md') || /^https?:/.test(cesta)) continue;
            const cil = stranky.get(resolve(dirname(f), cesta));
            if (!cil) throw new Error(`${f}: odkaz ${cesta} nikam nevede`);
            c.attrSet('href', cil.url + (hash ? `#${hash}` : ''));
          }
        });
      });
      md.renderer.rules.table_open = () => '<div class="tabulka" tabindex="0"><table>\n';
      md.renderer.rules.table_close = () => '</table></div>\n';
      // Dlouhý příkaz se na úzkém displeji posouvá uvnitř bloku; musí jít posunout i klávesnicí
      const blok = md.renderer.rules.fence;
      md.renderer.rules.fence = (...args) => blok(...args).replace(/^<pre/, '<pre tabindex="0"');
      p.html = md.render(p.telo);
    }
    POPISKY[j].hotove = stranky;
  }
  for (const [klic, d] of dvojice) if (!d.cs || !d.en) throw new Error(`Dokumentace ${klic}: chybí jazyk`);
  for (const j of ['cs', 'en']) {
    const t = texty[j], P = POPISKY[j], vse = [...P.hotove.values()];
    const odkaz = (x, p) => `<li><a href="${x.url}"${x === p ? ' aria-current="page"' : ''}>${esc(x.titulek)}</a></li>`;
    for (const p of vse) {
      if (!(p.skupina in P.skupiny) && p.skupina !== '.') throw new Error(`Dokumentace: složka ${p.skupina} nemá název v nabídce`);
      const nabidka = `<ul>${vse.filter((x) => x.skupina === '.').map((x) => odkaz(x, p)).join('')}</ul>${Object.entries(P.skupiny).map(([k, n]) => { const c = vse.filter((x) => x.skupina === k); return c.length ? `<p class="skupina" id="skupina-${k}">${n}</p><ul aria-labelledby="skupina-${k}">${c.map((x) => odkaz(x, p)).join('')}</ul>` : ''; }).join('')}`;
      const datum = new Intl.DateTimeFormat(j === 'cs' ? 'cs-CZ' : 'en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(p.overeno));
      const telo = `<div class="dokumentace"><nav aria-label="${P.stranky}"><details><summary>${P.obsah}</summary>${nabidka}</details></nav><main id="obsah" class="text" tabindex="-1">${p.html}<p class="overeno">${P.overeno}: <time datetime="${p.overeno}">${datum}</time></p></main></div>`;
      zapis(p.url, ram({ t, s, verze, titulek: p.url === t.dokumentaceUrl ? `${p.titulek} · {{nazev}}` : `${p.titulek} · ${P.obsah} {{nazev}}`, popis: p.popis, cesta: p.url, druha: dvojice.get(p.klic)[j === 'cs' ? 'en' : 'cs'], telo }), j, false);
    }
  }
  return [...dvojice.values()];
}
