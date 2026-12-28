// Stav projektu: /stav/ a /en/status/ z data/stav-budovy.json, data/stav-tokeny.json a data/stav-pamet.json. Nová čísla = nové soubory, v kódu se nic nemění.
// Chybějící soubor (kromě paměti: bez ní se jen nezobrazí oddíl) nebo součet, který nesedí, sestavení zastaví. Grafy jsou SVG bez vložených stylů (CSP); každé číslo je i textem.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { esc, ram } from './sablona.mjs';

const CASTI = [...Array.from({ length: 22 }, (_, i) => `Praha ${i + 1}`), ...'Běchovice,Benice,Březiněves,Čakovice,Ďáblice,Dolní Chabry,Dolní Měcholupy,Dolní Počernice,Dubeč,Klánovice,Koloděje,Kolovraty,Královice,Křeslice,Kunratice,Libuš,Lipence,Lochkov,Lysolaje,Nebušice,Nedvězí,Petrovice,Přední Kopanina,Řeporyje,Satalice,Slivenec,Suchdol,Šeberov,Štěrboholy,Troja,Újezd,Velká Chuchle,Vinoř,Zbraslav,Zličín'.split(',').map((x) => `Praha-${x}`)];
const OSTATNI = 'Ostatní', DEN = 864e5;
const POLE = ['budovy', 'postavene', 'seStrechou'];
const soucet = (a, k) => a.reduce((s, x) => s + x[k], 0);

/** Zkontroluje čísla o budovách a vrátí je. */
export function overBudovy(d) {
  const e = (co) => { throw new Error(`stav-budovy.json: ${co}`); };
  const den = (x) => new Date(x ?? '').toJSON?.()?.slice(0, 10) === x;
  if (!/^\d{4}-\d\d-\d\d$/.test(d.platiK) || !den(d.platiK)) e('platiK není datum');
  for (const x of [{ nazev: 'praha', ...d.praha }, ...d.casti]) {
    if (!POLE.every((k) => Number.isInteger(x[k]) && x[k] >= 0)) e(`${x.nazev}: chybí celé číslo`);
    if (x.seStrechou > x.postavene || x.postavene > x.budovy) e(`${x.nazev}: část je větší než celek`);
  }
  const mam = d.casti.map((x) => x.nazev), chybi = CASTI.filter((x) => !mam.includes(x));
  if (chybi.length || mam.length !== CASTI.length) e(`má být ${CASTI.length} různých městských částí, je ${mam.length}, chybí ${chybi.join(', ') || 'žádná'}`);
  for (const k of POLE) if (soucet(d.casti, k) !== d.praha[k]) e(`součet částí ${k} je ${soucet(d.casti, k)}, celek ${d.praha[k]}`);
  if (!d.praha.budovy) e('Praha nemá žádnou budovu');
  if (!(d.praha.podrobnaPlochaKm2 > 0 && d.praha.podrobnaPlochaKm2 <= d.praha.plochaKm2)) e('plocha nesedí');
  if (!d.svet?.length) e('chybí svet');
  for (const x of d.svet) if (!(x.hodnota >= 0) || !x.cs || !x.en || (!x.jednotka && !Number.isInteger(x.hodnota)) || (x.zCelku !== undefined && !(x.zCelku >= x.hodnota))) e(`svet ${x.id}: neúplná nebo chybná položka`);
  return d;
}

/** Zkontroluje čísla o tokenech a vrátí je. */
export function overTokeny(d) {
  const e = (co) => { throw new Error(`stav-tokeny.json: ${co}`); };
  const cele = (x) => Number.isInteger(x) && x >= 0, { celkem, zMezipameti } = d.tokeny;
  if (!cele(celkem) || !celkem || !cele(zMezipameti) || zMezipameti > celkem) e('chybné tokeny');
  for (const k of ['poskytovatele', 'modely', 'dny']) {
    if (!d[k].length || !d[k].every((x) => cele(x.tokeny))) e(`${k}: chybí celé číslo`);
    if (soucet(d[k], 'tokeny') !== celkem) e(`součet ${k} je ${soucet(d[k], 'tokeny')}, celek ${celkem}`);
  }
  for (const p of d.poskytovatele) if (soucet(d.modely.filter((m) => m.poskytovatel === p.nazev), 'tokeny') !== p.tokeny) e(`modely ${p.nazev} nedávají jeho součet`);
  const klice = [...d.poskytovatele.map((p) => p.nazev), ...d.modely.map((m) => `${m.poskytovatel}/${m.nazev}`)];
  if (new Set(klice).size !== klice.length) e('poskytovatel nebo model je dvakrát');
  d.dny.forEach((x, i) => { if (new Date(new Date(d.dny[0].den).getTime() + i * DEN).toJSON().slice(0, 10) !== x.den) e(`dny nejdou po sobě: ${x.den}`); });
  if (d.dny.at(-1).den !== d.platiK) e('poslední den není platiK');
  if (!['sloucenePR', 'radkyKodu', 'testy'].every((k) => cele(d.projekt?.[k]))) e('chybí čísla o projektu');
  return d;
}

/** Zkontroluje měření paměti v Ultra a vrátí je. */
export function overPamet(d) {
  const e = (co) => { throw new Error(`stav-pamet.json: ${co}`); };
  const den = (x) => /^\d{4}-\d\d-\d\d$/.test(x ?? '') && new Date(x).toJSON?.()?.slice(0, 10) === x;
  for (const k of ['puvodni', 'dnes']) {
    const m = d[k] ?? {};
    if (!/^[0-9a-f]{7,40}$/.test(m.sha ?? '')) e(`${k}: chybí sha`);
    if (!den(m.datum)) e(`${k}: datum není datum`);
    if (![m.ramMB, m.vramMB].every((x) => Number.isFinite(x) && x > 0)) e(`${k}: paměť musí být kladné číslo`);
  }
  if (!den(d.platiK)) e('platiK není datum');
  if (d.puvodni.datum > d.dnes.datum || d.dnes.datum > d.platiK) e('data nejdou po sobě');
  return d;
}

export function nactiStav(slozka) {
  const cti = (f) => {
    if (!existsSync(join(slozka, f))) throw new Error(`Stav projektu: chybí ${join(slozka, f)}`);
    return JSON.parse(readFileSync(join(slozka, f), 'utf8'));
  };
  const budovy = overBudovy(cti('stav-budovy.json')), tokeny = overTokeny(cti('stav-tokeny.json'));
  const pamet = existsSync(join(slozka, 'stav-pamet.json')) ? overPamet(cti('stav-pamet.json')) : null;
  return { budovy, tokeny, pamet, plochaProcent: Math.round((100 * budovy.praha.podrobnaPlochaKm2) / budovy.praha.plochaKm2) };
}

/** Čísla v jazyce stránky. Podíl na desetinu dolů, aby 99,97 % nevypadalo jako celek; nepatrný nenulový podíl je „< 0,1 %“. */
export function cisla(jazyk) {
  const cs = jazyk === 'cs', n = (x, max = 0, min = 0) => x.toLocaleString(cs ? 'cs-CZ' : 'en-GB', { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: 'always' });
  return {
    n,
    podil(a, z) {
      if (!z) return '–';
      const p = Math.floor((1000 * a) / z) / 10, m = cs ? '\u00a0%' : '%';
      return a && !p ? `<\u00a0${n(0.1, 1)}${m}` : `${n(p, 1, p % 100 ? 1 : 0)}${m}`;
    },
    velke(x) {
      for (const [r, c, e] of [[1e9, 'mld.', 'billion'], [1e6, 'mil.', 'million']]) if (x >= r) return `${n(x / r, x / r < 100 ? 1 : 0)}\u00a0${cs ? c : e}`;
      return n(x);
    },
    datum: (d) => new Intl.DateTimeFormat(cs ? 'cs-CZ' : 'en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(d)),
  };
}

/** Vodorovný pruh; části jsou podíly 0–1 od nejširší. */
const pruh = (...casti) => `<svg class="pruh" viewBox="0 0 1000 10" preserveAspectRatio="none" aria-hidden="true" focusable="false">${casti.map((x) => `<rect width="${(1000 * x).toFixed(1)}" height="10"/>`).join('')}</svg>`;

/** Oddíl o paměti v Ultra. Rozdíly a procenta se počítají z naměřených čísel, nárůst se ukáže jako nárůst. */
function pametUltra(p, v, c, stavK) {
  const mb = (x) => `${c.n(x, 1)}\u00a0MB`;
  // na desetiny MB, ať rozdíl sedí s vypsanými čísly
  const mereni = (a, b) => { const x = Math.round(10 * a), y = Math.round(10 * b); return { bylo: x / 10, je: y / 10, rozdil: (y - x) / 10 }; };
  const znamenko = (r) => (r.rozdil ? (r.rozdil < 0 ? '\u2212' : '+') : '');
  const procenta = (r) => `${znamenko(r)}${c.podil(Math.abs(r.rozdil), r.bylo)}`;
  const slovy = (r) => (r.rozdil ? (r.rozdil < 0 ? v.ubrano : v.pribylo)(mb(Math.abs(r.rozdil))) : v.beze);
  const radky = [['ramMB', v.ram], ['vramMB', v.vram]].map(([k, nazev]) => [nazev, mereni(p.puvodni[k], p.dnes[k])]);
  // „dnes“ bez data by po další změně simulace neplatilo
  const kdy = ` (${c.datum(p.dnes.datum).replace(/\s+\d{4}$/, '').replace(/ /g, '\u00a0')})`;
  const spolu = mereni(...['puvodni', 'dnes'].map((k) => p[k].ramMB + p[k].vramMB));
  return `<section><h2>${v.titulek}</h2>${stavK(p.platiK)}
<div class="hlavni"><p><b>${mb(Math.abs(spolu.rozdil))}</b> ${(spolu.rozdil > 0 ? v.celkemVic : spolu.rozdil < 0 ? v.celkemMene : v.celkemStejne)(c.podil(Math.abs(spolu.rozdil), spolu.bylo), mb(spolu.bylo), mb(spolu.je))}</p></div>
<ul class="legenda"><li class="strecha">${v.legendaDnes}${kdy}</li>${radky.some(([, r]) => r.rozdil < 0) ? `<li class="zbyva">${v.legendaUbrano}</li>` : ''}</ul>
${tabulka(v.tabulka, [v.pamet, v.zmena, { nazev: v.puvodne, za: '\u2192' }, { nazev: `${v.dnes}${kdy}`, za: '\u00b7' }, v.rozdil], radky.map(([nazev, r]) => [nazev, `${pruh(Math.min(1, r.je / r.bylo))} <b>${procenta(r)}</b>`, mb(r.bylo), mb(r.je), slovy(r)]))}
<p class="platnost">${v.mereno(c.datum(p.puvodni.datum), c.datum(p.dnes.datum))} ${v.pozn}</p></section>
`;
}

/** Tabulka, která se na úzkém displeji složí: jméno a podíl, pruh a pod ním jeden řádek s čísly.
 * Sloupec je název, nebo { nazev, za, jenSiroka }: „za“ jsou slova za číslem jen pro oči, čtečka má místo nich název sloupce. */
function tabulka(popis, zadani, radky) {
  const sl = zadani.map((x) => (typeof x === 'string' ? { nazev: x } : x)), sloupce = sl.map((x) => x.nazev);
  return `<table role="table" class="pruhy"><caption>${popis}</caption><thead role="rowgroup"><tr role="row">${sloupce.map((x) => `<th role="columnheader" scope="col">${x}</th>`).join('')}</tr></thead><tbody role="rowgroup">
${radky.map(([prvni, ...dalsi]) => `<tr role="row"><th role="rowheader" scope="row">${prvni}</th>${dalsi.map((x, i) => `<td role="cell"${sl[i + 1].jenSiroka ? ' class="siroka"' : ''}><span class="popisek">${sloupce[i + 1]}</span> ${x}${sl[i + 1].za ? `<span class="za" aria-hidden="true"> ${sl[i + 1].za}</span>` : ''}</td>`).join('')}</tr>`).join('\n')}
</tbody></table>`;
}

export function stav({ data, s, texty, verze, zapis }) {
  const { budovy: { praha, casti, svet, platiK }, tokeny: k, pamet } = data;
  for (const [t, druhy] of [[texty.cs, texty.en], [texty.en, texty.cs]]) {
    const v = t.stav, c = cisla(t.jazyk), jmeno = (x) => (x === OSTATNI ? v.ostatni : esc(x)), poradi = (a) => [...a].sort((x, y) => (x.nazev === OSTATNI) - (y.nazev === OSTATNI) || y.tokeny - x.tokeny);
    const stavK = (den) => `<p class="platnost">${v.platiK} <time datetime="${den}">${c.datum(den)}</time></p>`;
    const dlazdice = (a) => `<ul class="dlazdice">${a.map(([cislo, popis, x = '']) => `<li><b>${cislo}</b> ${popis}${x}</li>`).join('')}</ul>`;
    const zacate = casti.filter((x) => x.postavene).sort((a, b) => b.postavene / b.budovy - a.postavene / a.budovy || a.nazev.localeCompare(b.nazev, 'cs', { numeric: true }));
    const nezacate = casti.filter((x) => !x.postavene).sort((a, b) => a.nazev.localeCompare(b.nazev, 'cs', { numeric: true }));
    const celkem = k.tokeny.celkem, rekord = k.dny.reduce((a, b) => (b.tokeny > a.tokeny ? b : a)), modelu = k.modely.reduce((n, m) => n + (m.pocetModelu ?? 1), 0); // „Ostatní“ slučuje víc modelů
    const podily = (nazev, sloupec, a, popis) => tabulka(nazev, [sloupec, v.podil, { nazev: v.tokenu, za: v.zaTokeny }], poradi(a).map((x) => [popis(x), `${pruh(x.tokeny / celkem)} <b>${c.podil(x.tokeny, celkem)}</b>`, c.velke(x.tokeny)]));
    const graf = `<figure class="dny"><p class="osa">${v.nejvic}: ${c.velke(rekord.tokeny)}</p><svg viewBox="0 0 ${k.dny.length * 10} 100" preserveAspectRatio="none" role="img" aria-label="${esc(v.grafPopis(c.datum(k.dny[0].den), c.datum(platiDen(k)), c.datum(rekord.den), c.velke(rekord.tokeny)))}">${k.dny.map((x, i) => { const h = Math.max((100 * x.tokeny) / rekord.tokeny, x.tokeny ? 0.6 : 0); return `<rect${x === rekord ? ' class="rekord"' : ''} x="${i * 10 + 1}" y="${(100 - h).toFixed(2)}" width="8" height="${h.toFixed(2)}"><title>${c.datum(x.den)}: ${c.velke(x.tokeny)}</title></rect>`; }).join('')}</svg><p class="osa"><span>${c.datum(k.dny[0].den)}</span> <span>${c.datum(platiDen(k))}${k.posledniDenNeuplny ? ` (${v.neuplny})` : ''}</span></p></figure>
<details><summary>${v.dnyTabulka}</summary>${tabulka(v.dny, [v.den, { nazev: v.tokenu, za: v.zaTokeny }], k.dny.map((x, i) => [`<time datetime="${x.den}">${c.datum(x.den)}</time>${k.posledniDenNeuplny && i === k.dny.length - 1 ? ` (${v.neuplny})` : ''}`, c.velke(x.tokeny)]).reverse())}</details><p class="platnost">${v.utc}</p>`;
    const telo = `<main id="obsah" class="text prehled" tabindex="-1"><h1>${v.titulek}</h1><p>${v.uvod}</p>
<section><h2>${v.praha}</h2>${stavK(platiK)}
<div class="hlavni"><p><b>${c.podil(praha.postavene, praha.budovy)}</b> ${v.postaveno(c.n(praha.postavene), c.n(praha.budovy))}</p>${pruh(praha.postavene / praha.budovy, praha.seStrechou / praha.budovy)}${legenda(v)}<p>${v.coPostavena}</p></div>
<dl><div><dt>${c.n(praha.seStrechou)}</dt><dd>${v.strechy(c.podil(praha.seStrechou, praha.postavene))}</dd></div><div><dt>${c.n(praha.podrobnaPlochaKm2, 1)}\u00a0km²</dt><dd>${v.plocha(c.n(praha.plochaKm2, 1), c.podil(praha.podrobnaPlochaKm2, praha.plochaKm2))}</dd></div></dl></section>
<section><h2>${v.casti}</h2>${stavK(platiK)}<p>${v.castiText}</p>${legenda(v)}
${tabulka(v.castiTabulka, [v.cast, v.postavenoPodil, { nazev: v.postavenych, za: v.zaPostavene }, { nazev: v.vsech, za: v.zaVsech }, { nazev: v.seStrechou, za: v.zaStrechy }, { nazev: v.zPostavenych, jenSiroka: true }], zacate.map((x) => [esc(x.nazev), `${pruh(x.postavene / x.budovy, x.seStrechou / x.budovy)} <b>${c.podil(x.postavene, x.budovy)}</b>`, c.n(x.postavene), c.n(x.budovy), c.n(x.seStrechou), c.podil(x.seStrechou, x.postavene)]))}
<p class="platnost">${v.pocitani}</p>
${nezacate.length ? `<details><summary>${v.nezacate} (${nezacate.length})</summary><p>${v.nezacateText}</p><ul class="nezacate">${nezacate.map((x) => `<li>${esc(x.nazev)}: ${v.zatimNe(c.n(x.budovy))}</li>`).join('')}</ul></details>` : ''}</section>
<section><h2>${v.svet}</h2>${stavK(platiK)}${dlazdice([[v.stupen, v.stupenText], ...svet.map((x) => [`${c.n(x.hodnota, 1)}${x.jednotka ? `\u00a0${esc(x.jednotka)}` : ''}`, esc(x[t.jazyk]), x.zCelku ? pruh(x.hodnota / x.zCelku) : ''])])}${svet.some((x) => x.zCelku) ? `<p class="platnost">${v.vlastniSeznam}</p>` : ''}</section>
${pamet ? pametUltra(pamet, v.pametUltra, c, stavK) : ''}<section><h2>${v.vznik}</h2>${stavK(k.platiK)}<p>${v.vznikText}</p>
${dlazdice([[c.velke(celkem), v.tokenuCelkem(c.podil(k.tokeny.zMezipameti, celkem))], ...(k.tokeny.vystup ? [[c.velke(k.tokeny.vystup), v.vystup]] : []), [c.n(k.dny.length), v.dnu], [c.velke(rekord.tokeny), `${v.rekord} ${c.datum(rekord.den)}`], [c.n(modelu), v.modelu], [c.n(k.projekt.sloucenePR), v.pr], [c.n(k.projekt.radkyKodu), v.radky], [c.n(k.projekt.testy), v.testy]])}
${k.nezmereno?.length ? `<p>${v.nezmereno(esc(k.nezmereno.join(', ')))}</p>` : ''}
<h3>${v.poskytovatele}</h3>${podily(v.poskytovateleTabulka, v.poskytovatel, k.poskytovatele, (x) => jmeno(x.nazev))}
<h3>${v.modely}</h3>${podily(v.modelyTabulka, v.model, k.modely, (x) => `${jmeno(x.nazev)}${x.nazev === OSTATNI && x.poskytovatel !== OSTATNI ? ` (${esc(x.poskytovatel)})` : ''}`)}
<h3>${v.dny}</h3>${graf}</section>
<p class="zpet"><a href="${t.koren}">${v.zpet}</a></p></main>`;
    zapis(t.stavUrl, ram({ t, s, verze, titulek: `${v.titulek} · {{nazev}}`, popis: v.popis, cesta: t.stavUrl, druha: druhy.stavUrl, telo }), t.jazyk);
  }
  return { cs: texty.cs.stavUrl, en: texty.en.stavUrl };
}
const platiDen = (k) => k.dny.at(-1).den;
const legenda = (v) => `<ul class="legenda"><li class="strecha">${v.legendaStrecha}</li><li class="postavena">${v.legendaPostavena}</li><li class="zbyva">${v.legendaZbyva}</li></ul>`;
