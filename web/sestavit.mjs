import { buildModels } from './knihovna/build.mjs';
import { gallery } from './knihovna/gallery.mjs';
// Sestaví web do web/vystup/. Spuštění z kořene: `npm ci && npm ci --prefix web` (modely potřebují i kořenové závislosti), potom
// node web/sestavit.mjs [nová nebo prázdná složka] [--repozitar=ano|ne]; přepínač má přednost před repozitarVerejny z nastavení.
// Je-li ve web/dokumentace/ rozcestník cs/index.md, převede se i dokumentace. Jinou složku s dokumentací lze předat v DOKUMENTACE=…
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import MarkdownIt from 'markdown-it';
import cs from './texty/cs.mjs';
import en from './texty/en.mjs';
import { esc, ram, zakazaneSlovo } from './sablona.mjs';
import { uvodni } from './uvodni.mjs';
import { nacti, novinky } from './novinky.mjs';
import { nactiStav, stav } from './stav.mjs';
import { grafika } from './grafika.mjs';
import { nactiPodobne, podobne } from './podobne.mjs';

const tady = dirname(fileURLToPath(import.meta.url));
const vystup = resolve(process.argv.slice(2).find((x) => !x.startsWith('--')) ?? join(tady, 'vystup'));
const s = JSON.parse(readFileSync(join(tady, 'nastaveni.json'), 'utf8'));
const repo = process.argv.find((x) => x.startsWith('--repozitar='))?.split('=')[1];
if (repo && !['ano', 'ne'].includes(repo)) throw new Error('--repozitar= čeká ano, nebo ne');
if (repo) s.repozitarVerejny = repo === 'ano';
// Správce a kontakt dodá nasazení z proměnných prostředí, do repozitáře nepatří; prázdná proměnná se nepočítá.
s.soukromi.spravce = process.env.PRIVACY_CONTROLLER?.trim() || s.soukromi.spravce;
s.soukromi.kontakt = process.env.PRIVACY_CONTACT?.trim() || s.soukromi.kontakt;
const texty = { cs, en }, zdroj = resolve(process.env.DOKUMENTACE ?? join(tady, 'dokumentace'));
s.dokumentaceHotova = existsSync(join(zdroj, 'cs/index.md'));
const dny = nacti(join(tady, 'novinky'));
s.novinkyHotove = dny.length > 0;
// STAV=… je jen pro zkoušku vzhledu se vzorkem; vydání bere skutečná čísla z data/
const cislaStavu = nactiStav(resolve(process.env.STAV ?? join(tady, 'data')));
s.podrobnaPlochaPrahyProcent = cislaStavu.plochaProcent;
const cti = (f) => readFileSync(join(tady, f), 'utf8');
const projekty = nactiPodobne(join(tady, 'data/podobne-projekty.json'));
const verze = createHash('sha256').update(cti('web.css') + cti('web.js') + cti('verejne/grafika.css') + cti('verejne/grafika.js')).digest('hex').slice(0, 8);
const verzeModelu = createHash("sha256").update(["gallery.css", "start.js", "viewer.js"].map(f => cti("knihovna/" + f)).join("")).digest("hex").slice(0, 8);

/** Doplní {{značky}}, neznámá značka sestavení zastaví. */
function dopln(html, jazyk) {
  const t = texty[jazyk], kod = s.repozitarVerejny && s.repozitar ? t.vznik.kod.replace('{{odkazKod}}', `<a href="${esc(s.repozitar)}">${t.vznik.kodOdkaz}</a>`) : t.vznik.kodBrzy;
  const pole = { zdrojovyKod: kod, nazev: s.nazev.join(' '), 'nazev.1': s.nazev[0], 'nazev.2': s.nazev[1], podtitul: s.podtitul[jazyk], autor: `<a href="${s.autor.web}">${s.autor.jmeno}</a>`, podrobnaPlochaPrahyProcent: s.podrobnaPlochaPrahyProcent };
  return html.replace(/\{\{([^}]+)\}\}/g, (m, k) => { if (!(k in pole)) throw new Error(`Neznámá značka ${m}`); return pole[k]; });
}
/** `hlidat: false` má dokumentace: cituje skutečné popisky tlačítek a vlastní text hlídá její kontrola.mjs. */
function zapis(cesta, html, jazyk, hlidat = true) {
  const h = dopln(html, jazyk), z = zakazaneSlovo(h);
  if (hlidat && z) throw new Error(`${cesta}: zakázané slovo „${z}“`);
  const f = join(vystup, cesta, cesta.endsWith('/') ? 'index.html' : '');
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, h);
}

/** Stránka o soukromí z texty/soukromi.<jazyk>.md. Správce a kontakt (e-mail nebo https) viz s.soukromi, jinak autor a jeho kontakt. */
function soukromi(t) {
  const cisty = (x) => x.replace(/[\\`*_[\]<>]/g, '\\$&'), cz = t.jazyk === 'cs';
  const odkaz = (k) => (k === s.kontakt.url ? `[${cz ? s.kontakt.popis : s.kontakt.popisEn}](${k})` : `[${cisty(k)}](${/^https:/.test(k) ? k : `mailto:${k}`})`);
  const hodnoty = { spravce: s.soukromi.spravce ? cisty(s.soukromi.spravce) : `[${s.autor.jmeno}](${s.autor.web})`, kontaktSoukromi: odkaz(s.soukromi.kontakt || s.kontakt.url), videoSoukromi: s.teaserYouTubeId ? t.soukromi.video : '' };
  const md = new MarkdownIt({ html: false });
  // Tabulka se třemi a více sloupci se na úzkém displeji složí pod sebe, každá hodnota proto nese popisek svého sloupce (web.css ho jinde skrývá).
  md.core.ruler.push('popisky', ({ tokens, Token }) => {
    let tabulka, sloupce, i;
    tokens.forEach((k, n) => {
      if (k.type === 'table_open') { tabulka = k; sloupce = []; }
      else if (k.type === 'tr_open') i = 0;
      else if (k.type === 'th_open') { sloupce.push(tokens[n + 1].content); if (sloupce.length === 3) tabulka.meta = { siroka: true }; }
      else if (k.type === 'td_open' && sloupce.length > 2) {
        const popisek = new Token('html_inline', '', 0);
        popisek.content = `<span class="popisek">${md.utils.escapeHtml(sloupce[i++])}</span> `;
        tokens[n + 1].children.unshift(popisek);
      }
    });
  });
  md.renderer.rules.table_open = (k, n) => `<div class="tabulka${k[n].meta?.siroka ? ' skladana' : ''}" tabindex="0"><table>\n`;
  md.renderer.rules.table_close = () => '</table></div>\n';
  const html = md.render(cti(`texty/soukromi.${t.jazyk}.md`).replace(/\{\{(\w+)\}\}/g, (m, k) => hodnoty[k] ?? m)), zbytek = html.replace(/<[^>]+>/g, '').match(/[[\]]|koncept|draft|advok|lawyer/i);
  if (zbytek) throw new Error(`Soukromí (${t.jazyk}): na web nepatří „${zbytek[0]}“`);
  return html;
}

// Maže se jen vlastní web/vystup. Jiná složka musí být nová nebo prázdná a mimo zdroje webu.
if (vystup === join(tady, 'vystup')) rmSync(vystup, { recursive: true, force: true });
else {
  if (vystup === tady || vystup.startsWith(tady + sep)) throw new Error(`Výstup ${vystup} leží ve zdrojích webu, použij web/vystup nebo složku jinde.`);
  if (existsSync(vystup) && (!statSync(vystup).isDirectory() || readdirSync(vystup).length)) throw new Error(`Výstup ${vystup} není prázdná složka, nic jsem nesmazal.`);
}
cpSync(join(tady, 'verejne'), vystup, { recursive: true });
for (const f of ['web.css', 'web.js']) cpSync(join(tady, f), join(vystup, f));

const stranky = [];
for (const [t, d] of [[cs, en], [en, cs]]) {
  zapis(t.koren, ram({ t, s, verze, titulek: t.titulek, popis: t.popis, cesta: t.koren, druha: d.koren, telo: uvodni(t, s), uvod: true }), t.jazyk);
  const p = t.soukromi, text = soukromi(t);
  zapis(t.soukromiUrl, ram({ t, s, verze, titulek: `${p.titulek} · {{nazev}}`, popis: p.popis, cesta: t.soukromiUrl, druha: d.soukromiUrl, telo: `<main id="obsah" class="text" tabindex="-1"><h1>${p.titulek}</h1>${text}<p><a href="${t.koren}">${p.zpet}</a></p></main>` }), t.jazyk);
}
// 404.html vrací hosting pro neexistující adresu, proto jsou na jedné stránce oba jazyky
zapis('404.html', ram({ t: cs, s, verze, titulek: `${cs.nenalezeno.titulek} · {{nazev}}`, popis: cs.nenalezeno.text, cesta: cs.koren, druha: en.koren, skryta: true, telo: `<main id="obsah" class="text" tabindex="-1"><h1>${cs.nenalezeno.titulek}</h1><p>${cs.nenalezeno.text} <a href="${cs.koren}">${cs.nenalezeno.odkaz}</a></p><div lang="en"><h2>${en.nenalezeno.titulek}</h2><p>${en.nenalezeno.text} <a href="${en.koren}">${en.nenalezeno.odkaz}</a></p></div></main>` }), 'cs');
stranky.push({ cs: cs.koren, en: en.koren }, { cs: cs.soukromiUrl, en: en.soukromiUrl });

if (s.novinkyHotove) stranky.push(novinky({ dny, md: new MarkdownIt({ html: false }), s, texty, verze, zapis, zapisSoubor: (f, text) => writeFileSync(join(vystup, f), text) }));
stranky.push(stav({ data: cislaStavu, s, texty, verze, zapis }));
stranky.push(grafika({ s, texty, verze, zapis }));
stranky.push(gallery({ s, texty, verze, verzeModelu, zapis, files: await buildModels(vystup) }));
stranky.push(podobne({ data: projekty, s, texty, verze, zapis }));
if (s.dokumentaceHotova) stranky.push(...(await import('./dokumentace-prevod.mjs')).dokumentace({ zdroj, koren: join(tady, '..'), s, texty: { cs, en }, verze, zapis }));

const alt = (d) => `<xhtml:link rel="alternate" hreflang="cs" href="${s.web}${d.cs}"/><xhtml:link rel="alternate" hreflang="en" href="${s.web}${d.en}"/>`;
writeFileSync(join(vystup, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${stranky.flatMap((d) => [d.cs, d.en].map((u) => `<url><loc>${s.web}${u}</loc>${alt(d)}</url>`)).join('\n')}\n</urlset>\n`);
writeFileSync(join(vystup, 'robots.txt'), s.zverejneno ? `User-agent: *\nAllow: /\nSitemap: ${s.web}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n');
if (!s.soukromi.spravce || !s.soukromi.kontakt) console.warn('POZOR: soukromi.spravce nebo soukromi.kontakt není vyplněné, stránka uvádí přezdívku a profil na X.');
console.log(`Sestaveno: ${stranky.length * 2} stránek, odkaz na repozitář ${s.repozitarVerejny ? 'zapnutý' : 'vypnutý'} → ${vystup}`);
