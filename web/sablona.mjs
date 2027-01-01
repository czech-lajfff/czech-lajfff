// Společný rám stránek (hlavička, patička, <head>). Používá ho web i dokumentace.
/** Navenek jde o simulaci, viz PLAN.md. Sestavení i test novinek berou seznam odsud. */
const zakazane = /(?<![\p{L}\p{N}])(hra|hry|hru|hrou|hře|her|hráč\p{L}*|hern\p{L}+|hrát|game\w*|player\w*|play|plays|playing)(?![\p{L}\p{N}])/iu;
/** První zakázané slovo ve viditelném textu stránky (bez značek, atributy jen u meta a img), jinak null. */
export const zakazaneSlovo = (html) => {
  // Části: blok skriptu nebo stylu (přeskočí se), značka (hledá se jen v meta a img) a text.
  for (const [, , znacka, text] of html.matchAll(/<(script|style)[\s\S]*?<\/\1>|(<[^>]+>)|([^<]+|<)/g)) {
    const cast = text ?? (/^<(meta|img)/.test(znacka ?? '') ? znacka : '');
    const nalez = cast.match(zakazane);
    if (nalez) return nalez[0];
  }
  return null;
};

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Obrázek AVIF + WebP. `sirky` jsou šířky souborů obrazky/<nazev>-<šířka>. */
export function obr(nazev, sirky, w, h, alt, { sizes = '100vw', lazy = true, trida = '', naVysku = null, data = '', priorita = '' } = {}) {
  const set = (n, s, t) => s.map((x) => `/obrazky/${n}-${x}.${t} ${x}w`).join(', ');
  const v = naVysku ? ['avif', 'webp'].map((t) => `<source media="(orientation: portrait)" type="image/${t}" srcset="${set(naVysku, [810], t)}" sizes="100vw" width="810" height="1440">`).join('') : '';
  return `<picture${trida ? ` class="${trida}"` : ''}${data}>${v}<source type="image/avif" srcset="${set(nazev, sirky, 'avif')}" sizes="${sizes}"><img src="/obrazky/${nazev}-${sirky[0]}.webp" srcset="${set(nazev, sirky, 'webp')}" sizes="${sizes}" width="${w}" height="${h}" alt="${esc(alt)}"${lazy ? ' loading="lazy"' : ''}${priorita ? ` fetchpriority="${priorita}"` : ''} decoding="async"></picture>`;
}

const odkaz = (url, text) => `<a href="${esc(url)}">${text}</a>`;
/** Povinné doložky v angličtině čte odečítač anglicky i na české stránce. */
const cizi = (kdo) => (/^(produced using|© ESA WorldCover)/.test(kdo) ? `<span lang="en">${esc(kdo)}</span>` : esc(kdo));

/** Celá stránka. `druha` je adresa téže stránky v druhém jazyce, `uvod` vynechá hlavičku (úvodní stránka má vlastní). */
export function ram({ t, s, verze, titulek, popis, cesta, druha, telo, uvod = false, hlava = '', skryta = false }) {
  const cs = t.jazyk === 'cs' ? cesta : druha, en = t.jazyk === 'cs' ? druha : cesta;
  const p = t.paticka, kontakt = odkaz(s.kontakt.url, esc(t.jazyk === 'cs' ? s.kontakt.popis : s.kontakt.popisEn));
  const jazyk = `<a class="jazyk" href="${druha}" lang="${t.jazyk === 'cs' ? 'en' : 'cs'}" hreflang="${t.jazyk === 'cs' ? 'en' : 'cs'}">${t.druhyJazyk}</a>`;
  return `<!doctype html>
<html lang="${t.jazyk}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulek)}</title>
<meta name="description" content="${esc(popis)}">
${s.zverejneno && !skryta ? '' : '<meta name="robots" content="noindex">\n'}${skryta ? '' : `<link rel="canonical" href="${s.web}${cesta}">
<link rel="alternate" hreflang="cs" href="${s.web}${cs}">
<link rel="alternate" hreflang="en" href="${s.web}${en}">
<link rel="alternate" hreflang="x-default" href="${s.web}${en}">
`}<meta property="og:type" content="website">
<meta property="og:site_name" content="{{nazev}}">
<meta property="og:title" content="${esc(titulek)}">
<meta property="og:description" content="${esc(popis)}">
<meta property="og:url" content="${s.web}${cesta}">
<meta property="og:image" content="${s.web}/obrazky/sdileni-${t.jazyk}.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(t.sdileni)}">
<meta property="og:locale" content="${t.locale}">
<meta property="og:locale:alternate" content="${t.jazyk === 'cs' ? 'en_GB' : 'cs_CZ'}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#1c2547">
<link rel="icon" href="/favicon.ico" sizes="32x32">
<link rel="icon" href="/ikona.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/ikona-180.png">
<link rel="preload" href="/pisma/signika.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/web.css?${verze}">
${hlava}</head>
<body${uvod ? ' class="domu"' : ''}>
<a class="preskocit" href="#obsah">${t.preskocit}</a>
${uvod ? '' : `<header class="lista"><a class="znacka" href="${t.koren}">{{nazev}}</a>${jazyk}</header>\n`}${telo.replace('<!--jazyk-->', jazyk)}
<footer class="paticka">
<div class="kontejner">
<div class="podpis"><p class="znacka">{{nazev}}</p><p>${p.autor}</p><p>${p.kontakt} ${kontakt}</p>
<nav aria-label="${p.nabidka}"><ul>${s.dokumentaceHotova ? `<li>${odkaz(t.dokumentaceUrl, p.dokumentace)}</li>` : ''}${s.novinkyHotove ? `<li>${odkaz(t.novinkyUrl, p.novinky)}</li>` : ''}<li>${odkaz(t.grafikaUrl, t.grafika)}</li><li>${t.jazyk === "cs" ? odkaz("/modely-prahy/", "Praha ve 3D") : odkaz("/en/prague-models/", "Prague in 3D")}</li><li>${odkaz(t.stavUrl, p.stav)}</li><li>${odkaz(t.podobneUrl, p.podobne)}</li><li>${odkaz(t.soukromiUrl, p.soukromi)}</li>${s.repozitarVerejny && s.repozitar ? `<li>${odkaz(s.repozitar, p.kod)}</li>` : ''}</ul></nav></div>
<section id="zdroje"><h2>${p.zdroje}</h2>
<ul class="zdroje">${p.seznam.map(([co, kdo, url, lic, licUrl]) => `<li><b>${co}:</b> ${url ? odkaz(url, cizi(kdo)) : cizi(kdo)}${lic ? `, ${odkaz(licUrl, lic)}` : ''}</li>`).join('')}</ul>
<p>${p.copernicus}</p><p>${p.upraveno}</p><p>${p.databaze} ${kontakt}.</p></section>
</div>
</footer>
<script src="/web.js?${verze}" defer></script>
</body>
</html>
`;
}
