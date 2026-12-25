// Bolzanova, Praha 1. Pouze k revizi, bez slotů; viz docs/IPR-p1-vychod-2.md.
// Datový podklad © IPR Praha (CC BY 4.0), vazba © přispěvatelé OpenStreetMap (ODbL 1.0).
// List podle inventory-snapshot.json, nikoli výchozí list 57-1 převodníku.
export { source } from './p1-vychod.mjs';
export const batch = { tile: [2, 0], bounds: [900, -100, 1600, 600] };
export const candidates = [
  { id: 30761520, iprId: 84471 }, // Bolzanova 1678/5
];

// Zbytek ruční kontroly a automatická ochrana vlastní Fantovy budovy.
// iprId u výjimky označuje nejlepší překryv, nikoli schválenou vazbu.
export const rejected = [
  { id: 30761519, iprId: 84400, exclude: 'Otevřený konec západního štítu v obou LOD.' },
  { id: 30761513, iprId: 84196, exclude: 'Po ořezu dvě dlaždice.' },
  { id: 30761515, iprId: 83772, exclude: 'Po ořezu dvě dlaždice.' },
  { id: 30761518, iprId: 84232, exclude: 'Malý překryv i velký odstup.' },
  { id: 30761521, iprId: 83431, exclude: 'Kolej Jednota, malý překryv i velký odstup.' },
  { id: 30761531, iprId: 83869, exclude: 'Okap o 15,92 m nad herním vrškem.' },
  { id: 30761534, iprId: 84354, exclude: 'Rozpor paty s DMR o 6,26 m.' },
  { id: 30761535, iprId: 84530, exclude: 'Dvojí pokrytí v obou LOD, nesouhlas hran.' },
  { id: 30761536, iprId: 85037, exclude: 'Okap o 15,31 m nad herním vrškem.' },
  { id: 30761537, iprId: 85037, exclude: 'Dvorní obrys bez samostatné shody.' },
  { id: 30761538, exclude: 'Bez překryvu.' },
  ...[456119699, 456119700, 456119703, 458091993].map(id =>
    ({ id, iprId: 88777, exclude: 'Fantova budova, vlastní model mimo MČ.' })),
];
