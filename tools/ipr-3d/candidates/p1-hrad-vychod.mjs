// Hradčany, podklad pro revizi, nikoli registr. Měření: docs/IPR-p1-hrad-vychod.md.
// List 57-1: datový podklad © IPR Praha, CC BY 4.0.
// Vazby: © přispěvatelé OpenStreetMap, ODbL 1.0.
export const batch = { tile: [-2, -2], bounds: [-860, -900, -710, -780] };

// Žádný z devíti obrysů bloku zatím není vhodný k vydání.
export const candidates = [];

// Jen pro reprodukci v dočasné kopii. Ani oprava orientace neřeší jižní výstupek.
export const probe = { id: 28701242, iprId: 63496 }; // Na baště sv. Tomáše 232/3

export const rejected = [
  { id: 28701196, iprId: 63576, exclude: 'Čp. 228/229: po osazení klesá jedna strana hřebene o více než 3 m.' },
  { id: 28701197, iprId: 63338, exclude: 'Ověřit společně s čp. 228 proti profilu DMP.' },
  { id: 28701198, iprId: 63408, exclude: 'Čp. 230/231: neprokázané uzavření štítu, rozdíl 4,79 m.' },
  { id: 28701201, iprId: 63435, exclude: 'Hrana se rozchází s čp. 230 až o 8 mm.' },
  { ...probe, exclude: 'Doplnění až 2,06 m na jihu zasahuje nad nižší povrch.' },
  { id: 28701243, iprId: 64325, exclude: 'Nízké křídlo, okap 7,58 m pod dosavadní horní kótou.' },
  { id: 535969869, iprId: 64008, exclude: 'Gogolova: okap o 7,27 m níže, schod na společné zdi.' },
  { id: 535969871, iprId: 64102, exclude: 'Gogolova: okap o 10,26 m níže, schod na společné zdi.' },
  { id: 382203882, exclude: 'Garáž bez překryvu se střechou IPR.' },
];

// Mimo blok a mimo MČ. I při geometrické shodě má přednost vlastní model.
export const protectedModels = [
  { id: 28701169, iprId: 67054, exclude: 'Hanavský pavilon (hanauPavilion).' },
];
