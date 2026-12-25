// List 57-1: datový podklad © IPR Praha (CC BY 4.0).
// Vazby: © přispěvatelé OpenStreetMap (ODbL 1.0).
// Důvody a reprodukce: docs/IPR-p1-ujezd.md.
export const batch = { tile: [-3, 1], bounds: [-1240, 620, -1100, 750] };

// K integraci: žádná bezpečná náhrada v prověřeném bloku.
export const candidates = [];

// Jen pro offline zkoušku matchBuildings, nikoli do registru.
export const probes = [
  { id: 30092460, iprId: 88731 }, // Újezd 420/14: propad konce hřebene u čp. 534
  { id: 30092459, iprId: 88717 }, // Vítězná 534/16: obrácený líc na společném štítu
  { id: 30092464, iprId: 88252 }, // Újezd 422/18: nedoložené napojení parteru a dvora
];
