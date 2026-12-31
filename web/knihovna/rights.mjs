import { catalog } from './catalog.mjs';
import { readFileSync } from 'node:fs';

const records = {
  mikulasOldTown: {
    title: 'Kostel sv. Mikuláše na Starém Městě / Church of St Nicholas in the Old Town',
    cs: 'Barokní kostel Kiliána Ignáce Dientzenhofera. Po zboření Krenovského domu roku 1901 se průčelí otevřelo do náměstí. Úpravy Rudolfa Kříženeckého z roku 1904 zahrnovaly schodiště věže. Interiér ani přilehlý dům nejsou součástí modelu. Postavy na římsách jsou vlastní a schematické.',
    en: 'Baroque church by Kilián Ignác Dientzenhofer. Demolition of the Krenovský House in 1901 opened the view from the square. Changes by Rudolf Kříženecký in 1904 included a tower staircase. The interior and neighbouring building are excluded. The cornice figures are original stylisations.',
    history: 'https://virtualni.praha.eu/veze/kostel-sv-mikulase-na-staromestskem-nam\nhttps://prague.eu/cs/objevujte/chram-sv-mikulase-stare-mesto/',
    figures: 'svati', osm: 27859115, footprint: true,
  },
  tynNorth: {
    title: 'Průčelí Týnského chrámu / Façade of the Church of Our Lady before Týn',
    cs: 'Obě věže a průčelí bez lodi. Na gotickou stavbu měla vliv huť Petra Parléře. Výzdoba štítu byla změněna roku 1626. Model používá vlastní figury a nepřebírá nové detaily obnovy zahájené v roce 1973.',
    en: 'Both towers and the façade, excluding the nave. The Gothic design reflects the influence of Petr Parléř’s workshop. The gable decoration changed in 1626. The figures are original to the model. New details from the restoration begun in 1973 are excluded.',
    history: 'https://prague.eu/cs/objevujte/chram-matky-bozi-pred-tynem/\nhttps://is.jabok.cz/el/JA10/leto2015/T575/um/Tynsky_chram.pdf#page=3',
    figures: 'svati', osm: [455314030, 455314031], footprint: true,
  },
  oldTownBridge: {
    title: 'Staroměstská mostecká věž / Old Town Bridge Tower',
    cs: 'Gotická věž Petra Parléře, po obléhání opravena v letech 1650–1653. V 19. století ji obnovoval Josef Mocker. Novodobé kopie soch z let 1978 a 2006 ani nástěnné malby model nepřebírá.',
    en: 'Gothic tower by Petr Parléř, repaired after the siege in 1650–1653 and restored by Josef Mocker in the nineteenth century. The model omits the 1978 and 2006 sculpture replicas and the murals.',
    history: 'https://prague.eu/cs/objevujte/staromestska-mostecka-vez/\nhttps://www.archiweb.cz/en/josef-mocker',
    data: 'Praha 7-1, 81184', ipr: ['bd7430489e404729b49b1f549fc3a323'], osm: 93479848,
  },
  sitkovWater: {
    title: 'Šítkovská vodárenská věž / Šítkov Water Tower',
    cs: 'Výstavbu vedl Karel Mělnický (1588–1591). Po sanaci základů následovala rekonstrukce v letech 2005–2008. Kresba zdiva je vlastní, sousední budova ani moderní prvky oprav nejsou součástí modelu.',
    en: 'Karel Mělnický supervised construction in 1588–1591. Restoration in 2005–2008 followed foundation repairs. The masonry pattern is original to the model. The adjacent building and modern additions are excluded.',
    history: 'https://www.praha1.cz/mestska-cast/o-mestske-casti/ulicnik/\nhttps://virtualni.praha.eu/veze/sitkovska-vodarenska-vez',
    data: 'Praha 7-2, absolutní výšky budov / absolute building heights',
    ipr: ['3e50ef0f460e4ee7a0e86b62af303875', 'b5db29c4f156475086de2d25e430d290'], osm: 574697893,
  },
  powder: {
    title: 'Prašná brána / Powder Gate',
    cs: 'Stavitel Václav a Matěj Rejsek, od roku 1475. Novogotická dostavba Josefa Mockera z let 1875–1886. Součástí je zjednodušený spojovací most k Obecnímu domu (Antonín Balšánek a Osvald Polívka). Model nereprodukuje nové detaily oprav z let 1961–1963 ani obnovy sochařské výzdoby z roku 1992.',
    en: 'Construction began in 1475 under master Václav, followed by Matěj Rejsek. Josef Mocker completed the Gothic Revival restoration in 1875–1886. Includes a simplified link to the Municipal House (Antonín Balšánek and Osvald Polívka). No new details from the 1961–1963 repairs or the 1992 sculpture restoration are reproduced.',
    history: 'https://prague.eu/cs/objevujte/prasna-brana/\nhttps://www.archiweb.cz/en/josef-mocker\nhttps://www.archiweb.cz/antonin-balsanek\nhttps://www.obecnidum.cz/obecni-dum/interier-obecniho-domu/',
    data: 'Praha 6-1, 66019–66028', ipr: ['70975fc2999e4af7a0584b23be2c8e4d'], osm: 482524681,
  },
};


const datasets = {
  71: ['Praha 7-1', 'bd7430489e404729b49b1f549fc3a323'],
  72: ['Praha 7-2', '3e50ef0f460e4ee7a0e86b62af303875'],
  61: ['Praha 6-1', '70975fc2999e4af7a0584b23be2c8e4d'],
  81: ['Praha 8-1', '14d6e8bc7bde460bb7b96bf8c9b35e93'],
  91: ['Praha 9-1', '5116ea18845b4c9dbcb2d6a40d620d00'],
  abs: ['Absolutní výšky / Absolute heights', 'b5db29c4f156475086de2d25e430d290'],
  rel: ['Relativní výšky / Relative heights', 'ad9aca20e9c042d2b52eb31ff18961b6'],
  bridge: ['Mosty / Bridges 3D', '622e66a29f3d459a8dbc57939954db8c'],
};
for (const [key, r] of Object.entries(catalog)) {
  const sources = r.map.split(' ').filter(Boolean).map(id => datasets[id]);
  records[key] = {
    ...r, title: r.names.join(' / '), footprint: !key.startsWith('charles-') && key !== 'hus',
    history: r.history.join('\n'), data: sources.map(([label]) => label).join(', '),
    ipr: sources.length ? sources.map(([, id]) => id) : undefined,
    terrain: ['bridge', 'abs', 'rel'].includes(r.map),
  };
}

export function credits(key) {
  const r = records[key];
  return (r?.ipr ? '© IPR Praha CC BY 4.0, ' : '') + (r?.terrain ? '© ČÚZK CC BY 4.0, ' : '')
    + '© OpenStreetMap contributors ODbL 1.0, Czech LajFFF MIT';
}

export function rights(key) {
  const r = records[key];
  const set = r.figures ?? 'brana';
  const figures = !set || key === 'sitkovWater' ? '' : `
Vlastní schematické sochy ze sady ${set} / Original stylised figures from the ${set} set
MakeHuman CC0 https://github.com/makehumancommunity/makehuman
https://creativecommons.org/publicdomain/zero/1.0/
`;
  return `\uFEFF${r.title} — near.glb, far.glb
Czech LajFFF · 31. 12. 2026

${r.author ? r.author + '\n' : ''}${r.cs}
${r.authorEn && r.authorEn !== r.author ? r.authorEn + '\n' : ''}${r.en}
${r.history}
${key === 'hradKatedrala' ? 'cathedralPlan · IPR Praha 7-1 + OpenStreetMap' : ''}
${catalog[key] ? 'Obě verze vyžadují / Both versions require KHR_mesh_quantization (normals).' : ''}

${r.ipr ? `Datový podklad © IPR Praha, CC BY 4.0 — ${r.data}
Zjednodušené rozměry a výšky v metrech / Simplified dimensions and heights in metres
https://creativecommons.org/licenses/by/4.0/
${r.ipr.map(id => 'https://www.arcgis.com/home/item.html?id=' + id).join('\n')}` : ''}

${r.terrain ? 'Výšky / Heights © ČÚZK ' + (r.map === 'bridge' ? 'DMR 5G' : 'DMR 5G, DMP 1G') + ', CC BY 4.0 https://geoportal.cuzk.cz/' : ''}
Poloha a orientace / Location and orientation
${r.footprint ? 'Zjednodušený půdorys / Simplified footprint (OSM)\nUpravená databáze zdarma na vyžádání, viz zápatí webu. / Modified database available free on request via the site footer.' : ''}
© přispěvatelé OpenStreetMap / © OpenStreetMap contributors, ODbL 1.0
${[r.osm].flat().map(id => 'https://www.openstreetmap.org/' + (String(id).startsWith('node/') ? id : 'way/' + id)).join('\n')}
https://www.openstreetmap.org/copyright
https://opendatacommons.org/licenses/odbl/1-0/
${figures}
Vlastní geometrie a barvy / Original geometry and colours
Licence MIT se vztahuje pouze na vlastní práci. Zachovejte i uvedené atribuce dat.
MIT applies only to original contributions. Retain the data credits above.
${readFileSync('LICENSE', 'utf8')}`;
}
