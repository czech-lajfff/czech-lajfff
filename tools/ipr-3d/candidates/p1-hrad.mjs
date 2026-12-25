// Zlatá ulička a Daliborka. Rozhodnutí a měření: docs/IPR-p1-hrad.md.
// List 57-1: datový podklad © IPR Praha (CC BY 4.0).
// Vazby: © přispěvatelé OpenStreetMap (ODbL 1.0).
export const batch = { tile: [-3, -2], bounds: [-1270, -560, -1140, -465] };

// K integraci nic: ani po #603 není doložený souvislý profil v obou LOD.
export const candidates = [];

// Jen pro reprodukci A/B v dočasné kopii. matchBuildings respektuje exclude.
export const deferred = [
  { id: 1568419083, iprId: 68893, exclude: 'Izolovaný štít mezi částmi bez LOD1, skok až 3,68 m.' },
  { id: 1568419128, iprId: 68864, exclude: 'Přerušení hřebene, skok až 4,20 m a obrácený líc před #603.' },
  { id: 1568419072, iprId: 68634, exclude: 'Neověřené napojení přístavku na Daliborku.' },
  { id: 1568419075, iprId: 68414, exclude: 'Sporný výběžek u přístavku, výškový stupeň až 4,41 m v obou LOD.' },
];

// Zbytek ruční kontroly a automatická výjimka pro stávající model.
export const excluded = [
  ...deferred,
  { id: 26426910, iprId: 68895, exclude: 'Chybí v LOD1, okap o 5,40 m nad současným vrcholem.' },
  { id: 1568419080, iprId: 68923, exclude: 'Neověřené pokrytí po kvantování a přerušený hřeben.' },
  { id: 1568419081, iprId: 68962, exclude: 'Chybí v LOD1.' },
  { id: 1568419085, iprId: 69019, exclude: 'Chybí v LOD1.' },
  { id: 1568419086, iprId: 69000, exclude: 'Chybí v LOD1.' },
  { id: 1568419089, iprId: 68981, exclude: 'Chybí v LOD1.' },
  { id: 251243578, iprId: 65396, exclude: 'Vlastní model Letohrádku královny Anny.' },
  { id: 455283563, iprId: 65396, exclude: 'Část vlastního modelu letohrádku.' },
  { id: 1138679705, iprId: 65396, exclude: 'Část vlastního modelu letohrádku.' },
];
