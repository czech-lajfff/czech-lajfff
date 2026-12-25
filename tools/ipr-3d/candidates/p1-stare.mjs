// Rytířská / V Kotcích, Praha 1. Podklad k revizi, nikoli registr schválených střech.
// List 57-1 (datový podklad © IPR Praha, CC BY 4.0), vazby © přispěvatelé
// OpenStreetMap (ODbL 1.0). Otisky a kontrola šesti domů: docs/IPR-p1-stare.md.
export const batch = { tile: [-1, 0], bounds: [-600, -100, 100, 600] };

// Před integrací obou domů ověřit spáru na společném štítu (viz dokumentace).
// Pro matchBuildings doplní integrátor sloty až při sloučení dávek.
export const candidates = [
  { id: 30279218, iprId: 86148 }, // Rytířská 528/1
  { id: 30279217, iprId: 85996 }, // Rytířská 529/3
];
