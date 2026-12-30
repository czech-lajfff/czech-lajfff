// Stránka „Podobné projekty“. Seznam cizích projektů je v data/podobne-projekty.json, další se přidá jen tam.
import { readFileSync } from 'node:fs';
import { esc, ram, zakazaneSlovo } from './sablona.mjs';

/** Druhy odkazů v pořadí, v jakém se ukazují. */
export const DRUHY = ['web', 'hrat', 'github', 'karta'];

/** Zkontroluje tvar dat: oba jazyky, jen https, žádný odkaz dvakrát. */
export function overPodobne(data) {
  const e = (co) => { throw new Error(`podobne-projekty.json: ${co}`); };
  const dvojjazycne = (x, kde) => { for (const j of ['cs', 'en']) if (typeof x?.[j] !== 'string' || !x[j].trim()) e(`${kde}: chybí ${j}`); };
  if (!Array.isArray(data?.skupiny) || !data.skupiny.length) e('chybí skupiny');
  const pouzite = new Set();
  for (const s of data.skupiny) {
    if (!/^[a-z-]+$/.test(s.id ?? '')) e('skupina bez id');
    dvojjazycne(s.nazev, s.id);
    if (!Array.isArray(s.projekty) || !s.projekty.length) e(`${s.id}: žádný projekt`);
    for (const p of s.projekty) {
      if (typeof p.nazev !== 'string' || !p.nazev.trim()) e(`${s.id}: projekt bez názvu`);
      dvojjazycne(p.popis, p.nazev);
      if (p.stitek !== undefined && !(typeof p.stitek === 'string' && /^\d{1,2}\+$/.test(p.stitek))) e(`${p.nazev}: štítek smí být jen věk, například 18+`);
      const odkazy = Object.entries(p.odkazy ?? {});
      if (!odkazy.length) e(`${p.nazev}: žádný odkaz`);
      for (const [druh, url] of odkazy) {
        if (!DRUHY.includes(druh)) e(`${p.nazev}: neznámý druh odkazu ${druh}`);
        if (!/^https:\/\/[^\s"<>]+$/.test(url)) e(`${p.nazev}: odkaz musí být https`);
        // bez sledovacích parametrů a bez osobních profilů; # jen jako cesta uvnitř stránky (#/nazev)
        if (/\?|#(?!\/[\w/-]+$)/.test(url)) e(`${p.nazev}: odkaz nesmí mít parametry`);
        if (/(^|\.)(x|twitter)\.com\.?$/.test(new URL(url).hostname)) e(`${p.nazev}: odkazy na X sem nepatří`);
        if (pouzite.has(url)) e(`${p.nazev}: odkaz ${url} je v seznamu dvakrát`);
        pouzite.add(url);
      }
    }
  }
  return data;
}

export const nactiPodobne = (soubor) => overPodobne(JSON.parse(readFileSync(soubor, 'utf8')));

const ven = (url, text, popis) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer"${popis ? ` aria-label="${esc(popis)}"` : ''}>${text}</a>`;

export function podobne({ data, s, texty, verze, zapis }) {
  const { cs, en } = texty;
  for (const [t, d] of [[cs, en], [en, cs]]) {
    const v = t.podobne, j = t.jazyk;
    const skupiny = data.skupiny.map((sk) => `<section><h2>${esc(sk.nazev[j])}</h2><ul class="projekty">${sk.projekty.map((p) => `<li><h3>${esc(p.nazev)}${p.stitek ? ` <span class="stitek">${esc(p.stitek)}</span>` : ''}</h3><p>${esc(p.popis[j])}</p><ul class="odkazy-projektu">${DRUHY.filter((k) => p.odkazy[k]).map((k) => `<li>${ven(p.odkazy[k], v.odkazy[k], `${v.odkazy[k]}: ${p.nazev}`)}</li>`).join('')}</ul></li>`).join('')}</ul></section>`).join('');
    const upozorneni = `<p class="upozorneni">${esc(v.upozorneni).replace('{email}', `<a href="mailto:${v.email}">${v.email}</a>`)}</p>`;
    const stranka = (obsah) => ram({ t, s, verze, titulek: `${v.titulek} · {{nazev}}`, popis: v.popis, cesta: t.podobneUrl, druha: d.podobneUrl, telo: `<main id="obsah" class="text" tabindex="-1"><h1>${v.titulek}</h1><p>${v.uvod}</p>${obsah}${upozorneni}<p><a href="${t.koren}">${v.zpet}</a></p></main>` });
    // Zakázaná slova se hlídají v našem textu. Názvy a popisy cizích projektů (a odkaz „Hrát“) je mít smějí.
    const nalez = zakazaneSlovo(stranka(''));
    if (nalez) throw new Error(`${t.podobneUrl}: zakázané slovo „${nalez}“`);
    zapis(t.podobneUrl, stranka(skupiny), j, false);
  }
  return { cs: cs.podobneUrl, en: en.podobneUrl };
}
