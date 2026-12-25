// Návrh k revizi bez přidělených slotů. Doklady a výjimky: docs/IPR-p1-ostrovy.md.
// List 57-1: datový podklad © IPR Praha (CC BY 4.0).
// Vazby: © přispěvatelé OpenStreetMap (ODbL 1.0).
export const batch = { tile: [-2, 1], bounds: [-1040, 575, -920, 710] };

// Žádná bezpečná náhrada. Prázdnou dávku do registru nepřidávat.
export const candidates = [];

// Jen k reprodukci obrácených líců v dočasné kopii, nikoli k integraci.
export const rejected = [
  { id: 30092188, iprId: 88059 }, // Malostranské nábřeží 563/3 a Říční 563/1
  { id: 30092187, iprId: 88528 }, // Malostranské nábřeží 558/1 a Vítězná 558/2
];
