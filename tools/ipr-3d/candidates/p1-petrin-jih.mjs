// Jen k revizi, bez slotů. Doklady v docs/IPR-p1-petrin-jih.md.
// List 57-1: datový podklad © IPR Praha, CC BY 4.0.
// Vazby: © přispěvatelé OpenStreetMap, ODbL 1.0.
export const batch = { tile: [-4, 1], bounds: [-1650, 575, -1475, 800] };

export const candidates = [
  { id: 30029078, iprId: 87856 }, // Domek zahradníka, čp. 417. Prověřit výšku pod korunami stromů.
];

// Jen pro reprodukci překryvu. Do výběru převodníku nepřidávat.
export const probe = { id: 34687007, iprId: 88845 };

// Ruční kontrola ve východním bloku. U neshod je uveden nejlepší, nikoli schválený protějšek.
export const rejected = [
  { ...probe, exclude: 'Čp. 206: překryv krytiny a sporné vnitřní styky v obou LOD.' },
  { id: 30029080, iprId: 86385, exclude: 'IoU 0,633 a odstup těžišť 4,31 m.' },
  { id: 1132256443, iprId: 86891, exclude: 'IoU 0,363; obrys zasahuje pod tři střechy.' },
  { id: 506638099, iprId: 88358, exclude: 'IoU 0,620.' },
  { id: 1132256481, iprId: 88845, exclude: 'Hradební zeď, ne část střechy čp. 206.' },
];
