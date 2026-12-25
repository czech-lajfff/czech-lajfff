// Část #550, jen offline. Doklady: docs/IPR-p1-severovychod.md.
// Datový podklad © IPR Praha, CC BY 4.0; vazby © přispěvatelé OpenStreetMap, ODbL 1.0.
export { source } from './p1-vychod.mjs'; // Tentýž list 56-1, nikoli výběr sousední dávky.
export const batch = { tile: [2, -2], bounds: [900, -1100, 1600, -400] };

// Nezapisovat do registru. V souboru 2/-2 už je Hlávkův most.
export const candidates = [];

// Jen ke zkoušce v odděleném souboru: bez střechy čp. 1743 vznikají nepravé štíty.
export const probes = [
  { id: 158483014, iprId: 73826 }, // Těšnov, čp. 1744
  { id: 520045816, iprId: 73719 }, // Stárkova, čp. 1745
];

export const rejected = [
  { ...probes[0], exclude: 'U čp. 1743 rozdíl profilů až 13,61 m v LOD0.' },
  { ...probes[1], exclude: 'Přebytek průmětů 0,322 m² v obou LOD, u čp. 1743 rozdíl až 11,71 m v LOD0.' },
  { id: 520045812, iprId: 74265, exclude: 'Čp. 1743 přesahuje do 2/-1, osazení selže už před kvantováním.' },
  { id: 2122812, iprId: 73920, exclude: 'Přesah do 2/-1, samotný fragment se neosadí.' },
  { id: 179173605, iprId: 73504, exclude: 'Přesah do 1/-2, nepřebírat jen část střechy.' },
];

// Pouze strojová inventura mimo ruční výřez. iprId označuje nejlepší překryv, ne vazbu.
export const outsideBlock = [
  ...[131091, 490134982, 490134988].map(id => ({ id, iprId: 71453, exclude: 'IoU pod 0,65.' })),
  { id: 490848389, iprId: 71359, exclude: 'Odstup těžišť 5,75 m.' },
  ...[490848388, 490848390, 490848391, 490848392, 490848393, 490848394, 490848395, 490850162, 490850163]
    .map(id => ({ id, iprId: 71359, exclude: 'IoU pod 0,65.' })),
];
