// Klimentská / Samcova · část #550. Offline výběr bez registrace a slotů.
// Datový podklad © IPR Praha (CC BY 4.0), vazby © přispěvatelé OpenStreetMap
// (ODbL 1.0). Otisky, měření a neověřené styky: docs/IPR-p1-sever-1.md.
export const sheet = '56-1'; // BD3_Prah61, nikoli výchozí BD3_Prah71
export const batch = { tile: [1, -2], bounds: [725, -630, 940, -410] };

// Bezpečný výběr pro integraci je prázdný. Dvojice níže pouze pro reprodukci
// schodu 2,943 m v obou LOD; okapy jsou přes 4 m nad horní mezí kolizí.
export const candidates = [];
export const probes = [
  { id: 179173624, iprId: 73429 }, // čp. 1183
  { id: 179173629, iprId: 73454 }, // čp. 1900
];

export const excluded = [
  { id: 179173601, iprId: 73483, exclude: 'Čp. 1214: po ořezu a kvantování zasahuje i do 1/−1.' },
];

// Strojový tip mimo ruční blok i výřez batch; samostatně ověřit při další revizi.
export const pending = [{ id: 179176508, iprId: 72532 }];
