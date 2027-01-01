import { catalog } from './catalog.mjs';
import { ram, esc } from '../sablona.mjs';

export const routes = { cs: '/modely-prahy/', en: '/en/prague-models/' };
const models = {
  oldTownBridge: [
    ['Staroměstská mostecká věž', 'Staré Město · východní konec Karlova mostu'],
    ['Old Town Bridge Tower', 'Old Town · east end of Charles Bridge'],
  ],
  sitkovWater: [
    ['Šítkovská vodárenská věž', 'Nové Město · severně od Jiráskova mostu u pravého břehu Vltavy'],
    ['Šítkov Water Tower', 'New Town · north of Jirásek Bridge by the east bank of the Vltava'],
  ],
  powder: [
    ['Prašná brána', 'Staré Město · mezi Celetnou ulicí a náměstím Republiky'],
    ['Powder Gate', 'Old Town · between Celetná Street and Republic Square'],
  ],
  tynNorth: [
    ['Průčelí Týnského chrámu', 'Staré Město · východní strana Staroměstského náměstí. Průčelí s oběma věžemi, bez lodi. Spodní část je zjednodušená, ve skutečnosti ji zakrývají domy.'],
    ['Façade of the Church of Our Lady before Týn', 'Old Town · east side of Old Town Square. Façade with both towers, without the nave. The lower part is simplified. In reality it is hidden behind houses.'],
  ],
  mikulasOldTown: [
    ['Kostel sv. Mikuláše na Starém Městě', 'Staré Město · severozápadní roh Staroměstského náměstí, u ústí Pařížské ulice.'],
    ['Church of St Nicholas in the Old Town', 'Old Town · north-west corner of Old Town Square, at the end of Pařížská Street.'],
  ],
};

const authors = {
  oldTownBridge: 'Petr Parléř †1399, Josef Mocker †1899',
  sitkovWater: 'Karel Mělnický · 1588–1591',
  powder: 'Václav, Matěj Rejsek †1506, Josef Mocker †1899',
  tynNorth: 'Petr Parléř †1399',
  mikulasOldTown: 'Kilián Ignác Dientzenhofer †1751, Rudolf Kříženecký †1939',
};
const featured = [
  'hradKatedrala', 'charlesBridge', 'townHall', 'tynNorth', 'powder',
  'oldTownBridge', 'mikulas', 'municipalHouse', 'rudolfinum', 'loreta',
];
const districts = {
  'Staré Město': 'Old Town', 'Nové Město': 'New Town', 'Malá Strana': 'Lesser Town',
  'Hradčany': 'Hradčany', 'Josefov': 'Josefov', 'Břevnov': 'Břevnov', 'Vyšehrad': 'Vyšehrad',
  'Vltava': 'Vltava',
};

export function gallery({ s, texty, verze, verzeModelu, zapis, files }) {
  for (const t of Object.values(texty)) {
    const en = t.jazyk === 'en';
    const title = en ? 'Prague in 3D' : 'Praha ve 3D';
    const intro = en ? 'Explore Prague landmarks from our virtual simulation of Czechia. Rotate them right here or download the models.'
      : 'Prohlédni si pražské památky z naší virtuální simulace Česka. Můžeš je otáčet přímo na stránce, nebo si je stáhnout.';
    const terms = en ? 'You may use and adapt the models, including commercially. Credit the sources listed in Sources and licences. Keep the licence notices and indicate changes.'
      : 'Modely smíš používat i upravovat, i komerčně. Uveď zdroje ze souboru Zdroje a licence. Zachovej licenční doložky a označ změny.';
    const help = en ? 'Drag or use the arrow keys to rotate. Pinch, scroll or use + and − to zoom. Home resets the view.'
      : 'Otáčej tažením nebo šipkami. Přibližuj dvěma prsty, kolečkem nebo klávesami + a −. Home vrátí původní pohled.';
    const error = en ? '3D unavailable. You can still download both versions.' : '3D se nepodařilo zobrazit. Obě verze si můžeš stáhnout.';
    const index = Number(en);
    const entries = Object.keys(files).filter(p => p.endsWith('/near.glb')).map(p => {
      const key = p.split('/')[0], model = catalog[key];
      if (!model) {
        const [name, place] = models[key][index];
        return { key, name, place, author: authors[key], district: models[key][0][1].split(' · ')[0] };
      }
      const { names, district } = model;
      const author = en && model.authorEn ? model.authorEn : model.author;
      const location = model.place.split('/')[index] ?? model.place;
      const place = (en ? districts[district] : district) + ' · ' + location;
      return { key, name: names[index], district, place, author, note: model[t.jazyk] };
    });
    const sort = new Intl.Collator(t.jazyk).compare;
    const rank = key => featured.includes(key) ? featured.indexOf(key) : featured.length;
    entries.sort((a, b) => rank(a.key) - rank(b.key) || sort(a.name, b.name));
    const areas = [...new Set(entries.map(e => e.district))].sort(sort);
    const card = ({ key, name, place, author, district, note }) => {
      const statue = key.startsWith('charles-');
      const path = '/modely/' + key;
      const levels = [['near', en ? 'Detailed' : 'Podrobná'], ['far', en ? 'Light' : 'Lehká']];
      const links = levels.map(([level, label]) => {
        const { bytes } = files[key + '/' + level + '.glb'];
        const size = (bytes / 1e6).toLocaleString(t.locale.replace('_', '-'), { maximumFractionDigits: 2 });
        return `<a href="${path}/${level}.glb" download="${key}-${level}.glb">${label} · ${size} MB</a>`;
      });
      return `<article data-area="${esc(district)}" aria-labelledby="${key}" data-model="${key}" data-help="${help}" data-loading="${en ? 'Loading…' : 'Načítám…'}" data-error="${error}">
        <figure data-label="${name}. ${help}"><img loading="lazy" decoding="async" width="720" height="840" src="${path}/preview.webp" alt="${name}"></figure>
        <h2 id="${key}">${name}</h2><div><p>${esc(place)}</p><small>${esc(author)}</small>${note && !statue ? '<small>' + esc(note) + '</small>' : ''}</div>
        <div class="volba" role="group" aria-label="${en ? 'Open in 3D' : 'Zobrazit ve 3D'}">${levels.map(([level, label]) => `<button aria-pressed="false" data-src="${path}/${level}.glb">${label} 3D</button>`).join('')}</div>
        <p role="status"></p>
        <h3>${en ? 'Download GLB' : 'Stáhnout GLB'}</h3>
        ${links.join('')}<a href="${path}/LICENSE.txt">${en ? 'Sources and licences' : 'Zdroje a licence'}</a>
      </article>`;
    };
    const buildings = entries.filter(e => !e.key.startsWith('charles-'));
    const statues = entries.filter(e => e.key.startsWith('charles-'));
    const map = en ? 'Open Map on the in-simulation phone or press M. Zoom in with two fingers or the mouse wheel and select the spot described under the model to set your destination.'
      : 'V telefonu v simulaci otevři Mapu nebo stiskni M. Přibliž si mapu dvěma prsty nebo kolečkem a klepnutím na místo popsané u modelu nastav cíl.';
    const telo = `<main id="obsah" class="kontejner knihovna" tabindex="-1"><h1>${title}</h1><p>${intro}</p>
      <p class="pocty">${entries.length} ${en ? 'models' : 'modelů'} · ${buildings.length} ${en ? 'landmarks and' : 'památek a'} <a href="#sochy">${statues.length} ${en ? 'Charles Bridge statues' : 'soch z Karlova mostu'}</a></p>
      <details><summary>${en ? 'Format and licences' : 'Formát a licence'}</summary>
        <small>${en ? 'GLB format, dimensions in metres, Y axis up. The models are not prepared for 3D printing.' : 'Formát GLB, rozměry v metrech, osa Y nahoru. Modely nejsou připravené pro 3D tisk.'}</small>
        <p>${en ? 'Most models use a more compact encoding (KHR_mesh_quantization). If your program cannot open a file, use Blender to convert it first.' : 'Většina modelů používá úspornější zápis (KHR_mesh_quantization). Pokud tvůj program soubor neotevře, můžeš ho nejprve převést v Blenderu.'}</p>
        <p>${terms}</p>
      </details>
      <label hidden id="oblasti">${en ? 'Area' : 'Oblast'}
        <select><option value="">${en ? 'All' : 'Vše'} (${buildings.length})</option>
          ${areas.map(area => '<option value="' + esc(area) + '">' + esc(en ? districts[area] : area) + '</option>').join('')}
        </select>
      </label>
      <div class="veze">${buildings.map(card).join('')}</div>
      <details class="sochy" id="sochy" data-area="Vltava">
        <summary>${en ? 'Statues of Charles Bridge' : 'Sochy Karlova mostu'} (${statues.length})</summary>
        <p>${esc(catalog[statues[0].key][t.jazyk])} ${en ? 'The plain block below each statue represents part of the bridge pier and can be cut off before printing.' : 'Hladký kvádr pod sochou představuje část mostního pilíře a před tiskem ho můžeš odříznout.'}</p>
        <div class="veze">${statues.map(card).join('')}</div>
      </details><section><h2>${en ? 'Find the landmarks' : 'Jak památky najít'}</h2><p>${map}</p>
      ${s.spustitUrl ? `<a href="${esc(s.spustitUrl)}">${en ? 'Open the simulation' : 'Otevřít simulaci'}</a>` : ''}</section></main>`;
    const footprint = en ? 'Simplified footprints and locations'
      : 'Zjednodušené půdorysy a polohy památek';
    const seznam = t.paticka.seznam.map(([label, credit, ...links]) =>
      [credit.includes('OpenStreetMap') ? label + ' · ' + footprint : label, credit, ...links]);
    const paticka = { ...t.paticka, seznam };
    zapis(routes[t.jazyk], ram({ t: { ...t, paticka }, s, verze, titulek: title + ' · {{nazev}}', popis: intro,
      cesta: routes[t.jazyk], druha: en ? routes.cs : routes.en, telo,
      hlava: `<link rel="stylesheet" href="/modely/gallery.css?${verzeModelu}"><script type="module" src="/modely/start.js?${verzeModelu}"></script>` }), t.jazyk);
  }
  return routes;
}
