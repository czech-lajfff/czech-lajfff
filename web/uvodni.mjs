// Úvodní stránka, varianta A (most). Bez spustitUrl ukáže místo tlačítka „Již brzy“.
import { esc, obr } from './sablona.mjs';
// `jednou`: záběr s jedoucí kamerou nejde navázat, přehraje se jednou a zůstane stát na posledním snímku
// `uzke`: menší kopie záběru na šířku pro úzký displej
const video = (sirka, vyska = '', jednou = false, uzke = '') => `<video muted${jednou ? '' : ' loop'} playsinline preload="none" tabindex="-1" aria-hidden="true" data-sirka="${sirka}"${vyska ? ` data-vyska="${vyska}"` : ''}${uzke ? ` data-uzke="${uzke}"` : ''}></video>`;
const odst = (a) => a.map((x) => `<p>${x}</p>`).join('');

export function uvodni(t, s) {
  const u = t.uvod, doba = (d, on) => `<div class="stav" data-doba="${d}">${obr(`${d}-sirka`, [1000, 1600], 1600, 900, on ? u.alt : '', { naVysku: `${d}-vyska`, sizes: 'max(100vw, 178vh)', lazy: !on, priorita: on ? 'high' : 'low' })}${video(`${d}-sirka`, `${d}-vyska`)}</div>`;
  const teaser = s.teaserYouTubeId ? `<section class="teaser kontejner" data-youtube="${esc(s.teaserYouTubeId)}"><div><h2>${t.video.nadpis}</h2><p>${t.video.text}</p></div><div class="ramecek">${obr('hrad-most', [720, 1200, 1920], 1920, 1080, '', { sizes: '(max-width: 1216px) 100vw, 1088px' })}<a href="https://www.youtube.com/watch?v=${encodeURIComponent(s.teaserYouTubeId)}"><span><svg viewBox="0 0 10 12" width="13" height="16" aria-hidden="true" focusable="false"><path d="M0 0 10 6 0 12z"/></svg>${t.video.tlacitko}</span></a></div></section>` : '';
  const obdobi = ['jaro', 'leto', 'podzim', 'zima'];
  return `<header class="uvod">
<div class="scena">${doba('soumrak', true)}${doba('den', false)}<h1><span>{{nazev.1}}</span> <span>{{nazev.2}}</span></h1></div>
<fieldset class="doba"><legend class="skryte">${u.prepinac}</legend><label><input type="radio" name="doba" value="den"><span>${u.den}</span></label><label><input type="radio" name="doba" value="soumrak" checked><span>${u.soumrak}</span></label></fieldset>
<!--jazyk-->
<div class="veta"><p>{{podtitul}}</p>${s.spustitUrl ? `<a class="spustit" href="${esc(s.spustitUrl)}">${u.alfa}</a><p class="zdarma">${u.zdarma} <span class="odkazy">${s.novinkyHotove ? `<a href="${t.novinkyUrl}">${u.novinky}</a> ` : ''}<a href="${t.stavUrl}">${u.stav}</a></span></p>` : `<p class="brzy">${u.brzy}</p>`}</div>
<button class="pohyb" type="button" hidden data-zastavit="${u.zastavit}" data-spustit="${u.spustit}">${u.zastavit}</button>
</header>
<main id="obsah" tabindex="-1">
${teaser}
${s.spustitUrl ? `<section class="start"><div class="kontejner"><div><h2>${t.start.nadpis}</h2><a href="${t.grafikaUrl}">${t.grafika}</a></div><ul>${t.start.body.map(([a, b]) => `<li><b>${a}</b> ${b}</li>`).join('')}</ul></div></section>` : ''}
<section class="praha"><div class="slova"><h2>${t.praha.nadpis}</h2>${odst(t.praha.text)}</div>${obr('strechy', [720, 1200, 1920], 1920, 1080, t.praha.alt, { sizes: '(max-width: 800px) 100vw, 66vw' })}</section>
<section class="mhd smycka">${obr('tramvaj', [720, 1280], 1280, 720, t.mhd.alt)}${video('tramvaj', '', true, 'tramvaj-uzka')}<div class="slova"><h2>${t.mhd.nadpis}</h2><p>${t.mhd.text}</p><p><small>${t.mhd.zaber}</small></p></div></section>
<section class="jizda kontejner"><div class="slova"><h2>${t.jizda.nadpis}</h2><p>${t.jizda.text}</p></div><div class="vltava smycka">${obr('vltava', [720, 1280], 1280, 720, t.jizda.altVltava, { sizes: '(max-width: 800px) 100vw, 70vw' })}${video('vltava', '', false, 'vltava-uzka')}</div>${obr('let', [720, 1200], 1200, 675, t.jizda.altLet, { sizes: '(max-width: 800px) 100vw, 34vw', trida: 'let' })}</section>
<section class="trojice kontejner"><article class="orloj">${obr('orloj', [600, 900], 900, 1080, t.pamatky.alt, { sizes: '(max-width: 800px) 100vw, 44vw' })}<h2>${t.pamatky.nadpis}</h2><p>${t.pamatky.text}</p></article><article>${obr('bourka', [720, 1200], 1200, 675, t.pocasi.alt, { sizes: '(max-width: 800px) 100vw, 50vw' })}<h2>${t.pocasi.nadpis}</h2><p>${t.pocasi.text}</p></article><article>${obr('auto', [720, 1200], 1200, 675, t.prace.alt, { sizes: '(max-width: 800px) 100vw, 50vw' })}<h2>${t.prace.nadpis}</h2><p>${t.prace.text}</p></article></section>
<section class="obdobi"><div class="kontejner"><h2>${t.obdobi.nadpis}</h2><p>${t.obdobi.text}</p><fieldset class="prepinac"><legend class="skryte">${t.obdobi.prepinac}</legend>${obdobi.map((o) => `<label><input type="radio" name="obdobi" value="${o}"${o === 'zima' ? ' checked' : ''}><span>${t.obdobi[o]}</span></label>`).join('')}</fieldset></div><div class="okno">${obdobi.map((o) => obr(o, [800, 1600], 1600, 900, `${t.obdobi.alt}: ${t.obdobi[o].toLowerCase()}`, { trida: o })).join('')}</div></section>
<section class="mapa"><div class="kontejner"><div class="slova"><h2>${t.mapa.nadpis}</h2><p class="cislo"><b>${t.mapa.cislo}</b> ${t.mapa.cisloText}</p>${odst(t.mapa.text)}<ul class="klic"><li class="podrobne">${t.mapa.podrobne}</li><li class="okoli">${t.mapa.okoli}</li></ul></div><figure><img src="/obrazky/pokryti.svg" width="1746" height="1330" alt="${esc(t.mapa.alt)}" loading="lazy" decoding="async"><figcaption>${t.mapa.zdroj}</figcaption></figure></div></section>
<section class="cesta kontejner"><h2>${t.cesta.nadpis}</h2><ol>${t.cesta.zastavky.map(([v, x], i) => `<li${i ? '' : ' aria-current="step"'}><h3>${v}${i ? '' : ` <small>${t.cesta.ted}</small>`}</h3><p>${x}</p></li>`).join('')}</ol><p>${t.cesta.pozn}</p></section>
<section class="vznik kontejner"><h2>${t.vznik.nadpis}</h2><div>${odst(t.vznik.text)}</div></section>
</main>`;
}
