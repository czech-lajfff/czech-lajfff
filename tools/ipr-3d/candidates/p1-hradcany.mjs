// Nový Svět, Praha 1. Návrh k revizi, nikoli registr. Viz docs/IPR-p1-hradcany.md.
// List 57-1: datový podklad © IPR Praha (CC BY 4.0).
// Vazby: © přispěvatelé OpenStreetMap (ODbL 1.0).
export const batch = { tile: [-5, -1], bounds: [-2190, -420, -2070, -335] };

// Jen společně po #603. Před vydáním ověřit okna na styku s čp. 81 a 84.
// Sloty přidělí až integrátor.
export const candidates = [
  { id: 42743899, iprId: 69052 }, // Nový Svět 82/13
  { id: 42743900, iprId: 68976 }, // Nový Svět 83/15
];

// Zbytek kontrolované řady pro samostatnou diagnostiku, ne pro registr.
export const excluded = [
  { id: 42743897, iprId: 69173, exclude: 'Rozpor s DMP z obrazové korelace o 5,36 m.' },
  { id: 42743898, iprId: 69109, exclude: 'Odchylka DMP přes 1,6 m, neověřený styk s čp. 80.' },
  { id: 42743901, iprId: 68950, exclude: 'Pata o 1,91 m pod DMR, odchylka od DMP až 1,46 m.' },
];
