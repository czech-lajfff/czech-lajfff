// Část #550, jen k revizi. Otisky, měření a omezení styku: docs/IPR-p1-jih-1.md.
// Datový podklad © IPR Praha (CC BY 4.0); © přispěvatelé OpenStreetMap (ODbL 1.0).
// Vyžaduje samostatný vstup z inventory-snapshot.json, nikoli pilotní list 57-1.
export const batch = { tile: [1, 2], bounds: [540, 1060, 680, 1180], sheet: '56-2', stem: 'BD3_Prah62' };

export const candidates = [];

// Jen ke kontrole boku po #621 v obou LOD, nezapojovat do hry.
export const probe = { id: 31518935, iprId: 99401 }; // Žitná 1575/49 a Mezibranská 1575/2

// Kontrolovaný blok a výjimka pro vlastní model, nikoli návrhy do registru.
export const excluded = [
  { ...probe, exclude: 'Neověřený styk s 31518928 a rozdíl výšek v LOD1. Bok po #621 ověřen jen po kvantování.' },
  { id: 31518919, iprId: 99034, exclude: 'Dva trojúhelníky detailů mají po kvantování zápornou složku normály y.' },
  { id: 31518921, iprId: 99137, exclude: 'Všechny tři trojúhelníky detailu míří dolů.' },
  { id: 31518922, iprId: 99181, exclude: 'Neúplný detail nad plochou střechou, neověřený styk s čp. 1573.' },
  { id: 31518926, iprId: 99609, exclude: 'Po dekódování neprošlo osazení fitIprRoof.' },
  { id: 31518928, iprId: 99589, exclude: 'Dva trojúhelníky detailů mají po kvantování zápornou složku normály y.' },
  { id: 31518930, exclude: 'Dvorní obrys bez překryvu.' },
  { id: 31518932, exclude: 'IoU pod 0,001 s objektem 99034 sousedního domu.' },
  { id: 483435052, iprId: 95801, exclude: 'Vlastní model Národního muzea přes hranici 1/1 a 1/2.' },
];
