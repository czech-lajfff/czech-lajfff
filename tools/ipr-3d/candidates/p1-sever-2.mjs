// Část #550, jen k revizi. Původ, otisky a měření: docs/IPR-p1-sever-2.md.
// ID_BUD: datový podklad © IPR Praha (CC BY 4.0); OSM © přispěvatelé OpenStreetMap (ODbL 1.0).
export const sheet = '56-1';
export const stem = 'BD3_Prah61';
export const batch = { tile: [2, -1], bounds: [900, -470, 1200, -200] };

// Oba domy: před integrací sladit kolize s ověřenou výškou (dnes h = 4,3 m).
export const candidates = [
  { id: 433226393, iprId: 77169 }, // čp. 1061 – prověřit neúplný svislý detail u čp. 1060.
  { id: 176619072, iprId: 77288 }, // čp. 1062 – podmínka: vyřešit slepou výplň do ulice.
];

// Odmítnutí pro tuto dávku, nikoli vazby k registraci. IPR ID je nejlepší překryv.
export const excluded = [
  { id: 2360967, iprId: 77367, exclude: 'Střecha zasahuje i do 1/−1.' },
  { id: 176619056, iprId: 76877, exclude: 'U dvorního křídla rozdíl proti DMP OK 4,74 m.' },
  { id: 176619057, iprId: 76994, exclude: 'Po kvantování se střecha neosadí na OSM.' },
  { id: 176619058, iprId: 76808, exclude: 'Na vrcholu nároží rozdíl proti DMP OK 3,36 m.' },
  { id: 176619062, iprId: 77288, exclude: 'Zanedbatelný překryv, střecha patří k 176619072.' },
  { id: 176619065, iprId: 76917, exclude: 'Na východě rozdíl proti DMP OK 2,44 m, dosazení až 1,88 m.' },
  { id: 176619071, iprId: 76923, exclude: 'Střecha zasahuje i do 1/−1.' },
];
