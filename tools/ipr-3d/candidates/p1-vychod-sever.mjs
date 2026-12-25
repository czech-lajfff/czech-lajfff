// Offline výběr k revizi, nikoli registr. Podklady a vyloučení: docs/IPR-p1-vychod-sever.md.
// List 56-1, datový podklad © IPR Praha (CC BY 4.0); 57-1 sem nesahá.
export const source = {
  id: '70975fc2999e4af7a0584b23be2c8e4d',
  file: 'BD3_Prah_6-1_shp.zip',
  revision: '2020-07-17',
  date: '2023-11-20',
  bytes: 107525378,
  sha256: '7686a1be632e55b5da12366d3edbb12021483ce2e0ec761222edf2867d0df106',
  url: 'https://www.arcgis.com/sharing/rest/content/items/70975fc2999e4af7a0584b23be2c8e4d/data',
};

export const batch = { tile: [1, -1], bounds: [400, -600, 1100, 100], stem: 'BD3_Prah61' };

// Vazby © přispěvatelé OpenStreetMap (ODbL 1.0). Sloty přidělí až integrátor.
export const candidates = [
  { id: 179172304, iprId: 77319 }, // Truhlářská 1112/6
  { id: 2390722, iprId: 76806 }, // Truhlářská 1114/10
];

// Odděleně od návrhu: zamítnuté dvojice v bloku a výjimky pro vlastní model.
// U částí Obecního domu není doložený protějšek IPR.
export const excluded = [
  { id: 158483749, iprId: 76539, exclude: 'Střechu nelze osadit už v plné přesnosti.' },
  { id: 158484394, iprId: 76671, exclude: 'Ve třech bodech o více než 3 m pod DMP OK.' },
  { id: 158484395, iprId: 76094, exclude: 'IoU jen 0,0087.' },
  { id: 179172291, iprId: 77074, exclude: 'Styk široký 1,83 m a obrácené svislé výplně.' },
  { id: 179172311, iprId: 77400, exclude: 'Obrácený líc výplně v obou LOD.' },
  { id: 482524693, exclude: 'Vlastní model Obecního domu.' },
  { id: 482524694, exclude: 'Vlastní model Obecního domu.' },
  { id: 482524695, exclude: 'Vlastní model Obecního domu.' },
];
