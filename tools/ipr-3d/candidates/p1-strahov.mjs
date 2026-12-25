// Nezapojený návrh k revizi. Výšky, výluky a podmínky: docs/IPR-p1-strahov.md.
// Datový podklad © IPR Praha (CC BY 4.0); vazby © přispěvatelé OpenStreetMap (ODbL 1.0).
export const batch = { tile: [-5, 0], bounds: [-2600, -100, -1900, 600] };

// Pouze po opravě líců #603 a kontrole obou LOD. List 57-1, slot přidělí integrátor.
export const candidates = [
  { id: 34686714, iprId: 78123 }, // Samostatná valba u kláštera, RÚIAN 46663878
];

// Zbytek ručně kontrolovaného bloku, list 58-1. Nepřidávat do registru.
export const excluded = [
  { id: 6268801, iprId: 76724, exclude: 'Styk široký 5,48 m překračuje mez 5 m.' },
  { id: 34686724, iprId: 78589, exclude: 'Okap jen 2,31 m nad patou místo nejméně 4 m.' },
];
