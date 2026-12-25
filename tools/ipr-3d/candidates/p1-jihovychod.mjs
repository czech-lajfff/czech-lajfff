// Návrh pro revizi, nikoli registr. Podklady a výjimky: docs/IPR-p1-jihovychod.md.
// datový podklad © IPR Praha (CC BY 4.0); vazby © přispěvatelé OpenStreetMap (ODbL 1.0).
export const batch = { tile: [1, 1], bounds: [710, 510, 840, 645], sheet: '56-1' };

// Zatím nic k převzetí. Samostatná výměna nároží by odhalila nepravdivě vysoké štíty.
export const candidates = [];

// Jen pro reprodukci v dočasné kopii, nikoli pro vydání. Washingtonova 1568/23.
export const probe = { id: 31777121, iprId: 90834 };

// Pro matchBuildings s výslovným zamítnutím všech osmi obrysů včetně sondy.
export const excluded = [
  { id: 31777120, iprId: 90486, exclude: 'Střechu nelze osadit už v plné přesnosti.' },
  { ...probe, exclude: 'Otevřený stupeň ve dvoře a nepodložené rozdíly výšek proti oběma sousedům.' },
  { id: 31777122, iprId: 91173, exclude: 'Obrácený líc v obou LOD, šířka doplnění až 3,31 m.' },
  { id: 31777123, iprId: 90722, exclude: 'Odstup těžišť 3,53 m.' },
  { id: 31777124, iprId: 90722, exclude: 'IoU 0,110; lepší shodu má 31777123.' },
  { id: 31777125, iprId: 90929, exclude: 'IoU 0,270; lepší shodu má 31777126.' },
  { id: 31777126, iprId: 90929, exclude: 'Odstup těžišť 4,47 m.' },
  { id: 31777129, iprId: 91589, exclude: 'Obrácené líce v obou LOD a výškový nesoulad.' },
];
