// Žitná, Nové Město. List 57-2: datový podklad © IPR Praha (CC BY 4.0).
// Vazby © přispěvatelé OpenStreetMap (ODbL 1.0). Doklady: docs/IPR-p1-jih.md.
export const sheet = '57-2';
export const batch = { tile: [0, 2], bounds: [150, 1030, 290, 1170] };

// Nezařazovat do registru. Ani oprava líců #603 nespojí rozdílné obrysy.
export const candidates = [];

// Jen pro reprodukci společného štítu v dočasné kopii s listem 57-2.
export const probes = [
  { id: 31719683, iprId: 98087 }, // Žitná 1561/19
  { id: 31719682, iprId: 98249 }, // Žitná 653/21
];

// Zbytek ručního výběru. iprId označuje první skóre, nikoli schválenou vazbu.
export const excluded = [
  { id: 12535545, iprId: 97681, exclude: 'Společný obrys dvou domů, IoU 0,618 a odstup 3,38 m.' },
  { id: 31719675, iprId: 97511, exclude: 'Neověřené napojení na společný obrys čp. 649 a 650.' },
  { id: 31719676, iprId: 97739, exclude: 'Hrana u čp. 1311 se rozchází až o 3,68 cm.' },
  { id: 31719677, iprId: 97901, exclude: 'Nejasné dělení dvorní části u čp. 652, odstup hran až 1,71 cm.' },
  { id: 31719678, iprId: 98100, exclude: 'Odstup těžišť OSM a RÚIAN 3,45 m.' },
  { id: 31719680, iprId: 97955, exclude: 'Neověřený styk s čp. 1561, překrytí až 1,39 cm.' },
];
