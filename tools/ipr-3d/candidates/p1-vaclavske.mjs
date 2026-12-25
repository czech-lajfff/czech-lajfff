// Pouze k revizi, bez registrace a bez slotů. Doklady: docs/IPR-p1-vaclavske.md.
// List 57-1, datový podklad © IPR Praha (CC BY 4.0).
// Vazba na OSM © přispěvatelé OpenStreetMap (ODbL 1.0).
export const batch = { tile: [0, 1], bounds: [90, 640, 240, 790] };

export const candidates = [
  { id: 27909620, iprId: 91878 }, // Palackého, uliční část čp. 718, nikoli dvorní křídlo.
];

// Zbytek ruční kontroly. Nepřidávat do výběru pro převodník.
export const rejected = [
  { id: 27909154, iprId: 89861, reason: 'Obrácený líc' },
  { id: 430432913, iprId: 89484, reason: 'Obrácený líc' },
  { id: 27909145, iprId: 90267, reason: 'Obrácený líc' },
  { id: 29375998, iprId: 90380, reason: 'Rozpor výšek DMP' },
  { id: 233218027, iprId: 90590, reason: 'Neshoda okapu a parteru' },
  { id: 430432911, iprId: 89993, reason: 'Neshoda okapu a parteru' },
];
