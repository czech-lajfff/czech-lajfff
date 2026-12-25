// Pouze offline podklad; rozhodnutí a otisky: docs/IPR-p1-josefov-sever.md.
// List 57-1: datový podklad © IPR Praha (CC BY 4.0).
// Obrysy a vazby: © přispěvatelé OpenStreetMap (ODbL 1.0).
export const batch = { tile: [-1, -2], bounds: [-600, -1100, 100, -400] };

// Žádná vazba není vhodná k integraci. Nepřidávat ani prázdnou dávku.
export const candidates = [];

// Blok Na Františku. iprId je nejlepší překryv, nikoli souhlas s převzetím.
export const rejected = [
  { id: 6837895, iprId: 71290, exclude: 'Střecha ve čtyřech dlaždicích, druhý obrys stejného ID v 0/−2.' },
  { id: 30825428, iprId: 70545, exclude: 'Jen malá část severního křídla, IoU 0,0595.' },
  { id: 1132256513, iprId: 70748, exclude: 'IoU 0,4671; téměř stejný překryv s 70637.' },
  { id: 498020001, iprId: 71290, exclude: 'Zeď u západní fasády, nikoli samostatná střecha.' },
];

// Automatická výluka mimo blok. Kaple není vlastní model, ale fitIprRoof ji nepřijme.
export const excludedChapel = { id: 32211982, iprId: 67983, exclude: 'Typ chapel (isChurchBuilding).' };

// Ostatní bez ruční revize, podle pořadí v souboru. Obě části 19436465 se počítají zvlášť.
export const pending = [
  19436465, 19436465, 485987435, 1429205619, 108091309,
  509261736, 509261737, 509261738, 509261740, 509261741,
];
