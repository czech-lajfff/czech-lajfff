// Pouze offline zkouška, nikoli registr ke zveřejnění. Rozhodnutí a kontrolní body: docs/IPR-p1-vychod.md.
// Geometrie: datový podklad © IPR Praha, CC BY 4.0. Vazby: © přispěvatelé OpenStreetMap, ODbL 1.0.
export const source = {
  sheet: '56-1',
  stem: 'BD3_Prah61',
  id: '70975fc2999e4af7a0584b23be2c8e4d',
  file: 'BD3_Prah_6-1_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 107525378,
  sha256: '7686a1be632e55b5da12366d3edbb12021483ce2e0ec761222edf2867d0df106',
  url: 'https://www.arcgis.com/sharing/rest/content/items/70975fc2999e4af7a0584b23be2c8e4d/data',
};

export const batch = { tile: [1, 0], bounds: [400, -100, 1100, 600] };

// Po kontrole svislých styků není v bloku žádná vazba k vydání.
export const candidates = [];

// Vazba pro reprodukci vady po kvantování, bez slotu. Nepřidávat do registru.
export const probe = { id: 30751771, iprId: 83757 };

// Prvních sedm obrysů tvoří kontrolní blok. Poslední dva chrání stávající modely mimo něj.
export const rejected = [
  { id: 30751767, iprId: 83647, exclude: 'Styk po kvantování široký 2,12 m.' },
  { id: 30751768, exclude: 'Dvorní obrys bez překryvu.' },
  { id: 30751769, exclude: 'Dvorní obrys bez překryvu.' },
  { id: 30751770, iprId: 83193, exclude: 'Okap 2,82 m nad vrškem herního obrysu.' },
  { ...probe, exclude: 'Neuzavřený bok nižší desky u náměstí v obou LOD.' },
  { id: 30751772, exclude: 'IoU jen 0,007 se střechou souseda.' },
  { id: 30751773, iprId: 83363, exclude: 'Osazení selže po kvantování.' },
  { id: 30094075, iprId: 86565, exclude: 'Jubilejní synagoga má vlastní model.' },
  { id: 7351722, iprId: 86129, exclude: 'Kostel sv. Jindřicha a sv. Kunhuty, isChurchBuilding.' },
];

// Pouze strojový předvýběr mimo blok. Bez ruční kontroly a bez souhlasu s vydáním.
export const pending = [
  { id: 66553, iprId: 87224 },
  { id: 27627763, iprId: 85835 },
  { id: 30071972, iprId: 88553 },
  { id: 30073320, iprId: 86400 },
  { id: 30774522, iprId: 88311 },
  { id: 276671478, iprId: 87706 },
  { id: 276671706, iprId: 87835 },
];
