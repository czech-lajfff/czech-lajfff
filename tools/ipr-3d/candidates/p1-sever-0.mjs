// Část #550. Podklad k revizi bez slotů; původ a měření: docs/IPR-p1-sever-0.md.
// ID_BUD: datový podklad © IPR Praha (CC BY 4.0); vazby © přispěvatelé OpenStreetMap (ODbL 1.0).
export const batch = { tile: [0, -2], bounds: [55, -680, 300, -400] };

export const candidates = [
  { id: 142216485, iprId: 71038 }, // Dvoukřídlé stavení v severozápadním nároží Anežského kláštera.
];

// Nejlepší překryvy ostatních obrysů v ručním výřezu. Nejsou součástí výběru pro převod.
export const excluded = [
  { id: 2390824, iprId: 70905, exclude: 'Odstup těžišť 4,88 m.' },
  { id: 179178951, iprId: 72180, exclude: 'Přesah střechy do 0/−1.' },
  { id: 179178959, iprId: 71981, exclude: 'Okap o 9,1 m níž než původní horní kóta; ověřit výšku.' },
  { id: 179178960, iprId: 72062, exclude: 'IoU 0,172; lepší překryv má 498019993.' },
  { id: 446648677, iprId: 70938, exclude: 'Po ořezu zbyly jen 3 ze 14 trojúhelníků detailu, spoj k 446648678 neověřen.' },
  { id: 446648678, iprId: 70957, exclude: 'IoU 0,477; spojovací část ponechána beze změny.' },
  { id: 498019993, iprId: 72062, exclude: 'Okap o 14,8 m níž než původní horní kóta; ověřit výšku.' },
  { id: 498019994, iprId: 72158, exclude: 'IoU 0,199 a odstup těžišť 8,33 m.' },
];
