// Část #550, podklad k revizi, nikoli registr. Původ, otisky a měření: docs/IPR-p1-sever.md.
// ID_BUD: datový podklad © IPR Praha (CC BY 4.0); vazby © přispěvatelé OpenStreetMap (ODbL 1.0).
// Výřez listu 57-1 pro PRAHA1_BUILDING_BATCHES. Sloty přidělí až integrátor.
export const batch = { tile: [0, -1], bounds: [40, -155, 250, 70] };

export const candidates = [
  { id: 173673268, iprId: 79830 }, // Petráčkovský dům, Týn čp. 640
];

// Samostatně pro kontrolu přes matchBuildings, nepatří do schválených vazeb.
export const excluded = [
  { id: 173672998, iprId: 80076, exclude: 'Obrácený líc u styku s fasádou v obou LOD.' },
  { id: 173673057, iprId: 79318, exclude: 'Obrácený líc u styku s fasádou v obou LOD.' },
  { id: 173673236, iprId: 79759, exclude: 'Obrácený líc u styku s fasádou v obou LOD.' },
  { id: 173673240, iprId: 79961, exclude: 'Obrácený líc u styku s fasádou v obou LOD.' },
  { id: 315625887, iprId: 79759, exclude: 'IoU 0,155; stejná střecha lépe odpovídá OSM 173673236.' },
];
