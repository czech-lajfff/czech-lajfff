import { ram } from './sablona.mjs';

const zabery = [
  ['most', 'Karlův most a Pražský hrad', 'Charles Bridge and Prague Castle'],
  ['lide', 'Lidé na lavičkách', 'People on benches'],
  ['auto', 'Auto zblízka', 'A car up close'],
  ['mikulas', 'Kostel svatého Mikuláše', 'St Nicholas Church'],
  ['noc', 'Karlova ulice v noci', 'Karlova Street at night'],
  ['dest', 'Václavské náměstí v dešti', 'Rain on Wenceslas Square'],
  ['vltava', 'U hladiny Vltavy', 'At the water’s edge on the Vltava'],
  ['park', 'Stromy na Karlově náměstí', 'Trees in Charles Square'],
  ['tramvaj', 'Moderní tramvaj u Staroměstské', 'A modern tram at Staroměstská'],
  ['staromestske', 'Staroměstské náměstí', 'Old Town Square'],
  ['snih', 'Zasněžená Praha', 'Prague under snow'],
  ['panorama', 'Praha z Letné', 'Prague from Letná'],
  ['let', 'Pohled z letadla', 'View from a plane'],
];
const kvality = ['low', 'medium', 'high', 'ultra'];

export function grafika({ s, texty, verze, zapis }) {
  const { cs, en } = texty;
  for (const [t, d] of [[cs, en], [en, cs]]) {
    const cz = t === cs;
    const nazvy = cz ? ['Nízká', 'Střední', 'Vysoká', 'Ultra'] : ['Low', 'Medium', 'High', 'Ultra'];
    const popis = cz ? 'Porovnej čtyři úrovně grafiky ze stejného místa ve stejnou chvíli. Režim Auto přepíná detaily za běhu, proto vlastní snímek nemá.' : 'Compare four graphics settings from the same spot at the same moment. Auto adjusts detail as you go, so it has no separate image.';
    const rady = cz ? [
      'Jednodušší střechy a méně stromů pro telefony a starší počítače.',
      'Stíny a hustší zeleň pro běžné notebooky.',
      'Podrobnější střechy a delší dohled pro samostatné grafické karty.',
      'Detailnější postavy a jemnější stíny pro výkonné grafické karty.',
    ] : [
      'Simpler roofs and fewer trees for phones and older computers.',
      'Shadows and denser foliage for everyday laptops.',
      'More detailed roofs and longer views for dedicated graphics cards.',
      'More detailed people and finer shadows for powerful graphics cards.',
    ];
    const volba = (nazev, index) => `<label>${nazev}<select>${nazvy.map((n, i) => `<option value="${i}"${i === index ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`;
    const sekce = zabery.map(([id, c, e]) => {
      const misto = cz ? c : e;
      const obrazky = kvality.map((q, i) => {
        const f = `/obrazky/grafika/${id}-${q}`;
        return `<figure><a href="${f}.webp" aria-label="${cz ? 'Zvětšit' : 'Enlarge'} · ${misto} · ${nazvy[i]}"><img src="${f}.webp" srcset="${f}-640.webp 640w, ${f}.webp 1280w" sizes="(max-width: 680px) 100vw, 1280px" width="1280" height="720" loading="lazy" alt="${misto} · ${nazvy[i]}"></a><figcaption>${nazvy[i]}</figcaption></figure>`;
      }).join('');
      const datumZaberu = id === 'tramvaj' ? `<p class="vydani">${cz ? 'Pořízeno 31. prosince 2026 ve vývojovém sestavení 0f1a2922f8.' : 'Captured on 31 December 2026 in development build 0f1a2922f8.'}</p>` : '';
      return `<section aria-labelledby="${id}"><h2 id="${id}">${misto}</h2>${datumZaberu}
<div class="volby" hidden>${volba(cz ? 'Vlevo' : 'Left', 0)}${volba(cz ? 'Vpravo' : 'Right', 3)}
<label><input type="checkbox"> ${cz ? 'Všechny čtyři' : 'All four'}</label></div>
<div class="zabery">${obrazky}<input hidden type="range" min="0" max="100" value="${id === 'most' ? 38 : 50}" aria-label="${cz ? 'Podíl levého snímku' : 'Left image share'}"></div></section>`;
    }).join('');
    const telo = `<main id="obsah" class="grafika kontejner" tabindex="-1">
<h1>${t.grafika}</h1><p>${popis}</p>
<details><summary>${cz ? 'Kterou úroveň zvolit?' : 'Which setting should I choose?'}</summary>
<ul>${rady.map((r, i) => `<li><strong>${nazvy[i]}</strong> ${r}</li>`).join('')}</ul></details>
<p class="vydani">${cz ? 'Ostatní snímky jsou z 29. prosince 2026, těsně před vydáním alpha-2026-12-29-2.' : 'The other scenes were captured on 29 December 2026, shortly before release alpha-2026-12-29-2.'}</p>
<details class="mista"><summary>${cz ? 'Vybrat záběr' : 'Choose a scene'}</summary><nav aria-label="${cz ? 'Záběry' : 'Scenes'}">${zabery.map(([id, c, e]) => `<a href="#${id}">${cz ? c : e}</a>`).join('')}</nav></details>
${sekce}
<dialog aria-labelledby="popisek"><form method="dialog"><strong id="popisek"></strong><button autofocus>${cz ? 'Zavřít' : 'Close'} ×</button></form><a aria-label="${cz ? 'Otevřít v plném rozlišení' : 'Open at full resolution'}"><img alt=""></a></dialog></main>`;
    zapis(t.grafikaUrl, ram({ t, s, verze, titulek: `${t.grafika} · {{nazev}}`, popis, cesta: t.grafikaUrl, druha: d.grafikaUrl, telo,
      hlava: `<link rel="stylesheet" href="/grafika.css?${verze}"><script src="/grafika.js?${verze}" defer></script>` }), t.jazyk);
  }
  return { cs: cs.grafikaUrl, en: en.grafikaUrl };
}
