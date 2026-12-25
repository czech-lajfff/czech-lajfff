// Pouze offline pro #550, bez slotů. Doklady: docs/IPR-p1-hrad-zapad.md.
// List 57-1, datový podklad © IPR Praha (CC BY 4.0); © přispěvatelé OpenStreetMap (ODbL 1.0).
export const batch = { tile: [-4, -2], bounds: [-1750, -690, -1540, -465] };
export const candidates = [];

// Jen pro reprodukci překryvu u čp. 54 v dočasné kopii, nikoli do registru.
export const probe = { id: 30027307, iprId: 66351 };

// Dvanáct ručně prověřených obrysů. ID nejlepšího překryvu není schválená vazba.
export const rejected = [
  { ...probe, exclude: 'Dvojí krytí 0,156 m² u zvýšeného sedla v obou LOD.' },
  { id: 15317900, iprId: 65971, exclude: 'IoU 0,545, odstup těžišť 4,56 m.' },
  { id: 1335185020, exclude: 'Bez překryvu.' },
  { id: 27124145, iprId: 67305, exclude: 'Odstup těžišť 8,32 m.' },
  { id: 1568419042, iprId: 66894, exclude: 'Nepotvrzený styk s 27124145 v LOD1.' },
  { id: 476896573, iprId: 67017, exclude: 'Mezikřídlo, IoU 0,420.' },
  { id: 476896574, iprId: 67047, exclude: 'IoU 0,012, lepší nárok 476896578.' },
  { id: 476896575, iprId: 67190, exclude: 'IoU 0,018, lepší nárok 476896579.' },
  { id: 476896576, exclude: 'Bez překryvu.' },
  { id: 476896577, iprId: 66935, exclude: 'Nepřesný styk s mezikřídlem 476896573.' },
  { id: 476896578, iprId: 67047, exclude: 'Nepřesný styk s mezikřídlem 476896573.' },
  { id: 476896579, iprId: 67190, exclude: 'Po kvantování se neosadí.' },
];
