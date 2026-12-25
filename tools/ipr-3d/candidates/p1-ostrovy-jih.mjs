// Pouze offline podklad k #550. Rozhodnutí, otisky a výšky: docs/IPR-p1-ostrovy-jih.md.
// Listy 57-1 a 57-2: datový podklad © IPR Praha (CC BY 4.0).
// Vazby: © přispěvatelé OpenStreetMap (ODbL 1.0).
export const batch = { tile: [-2, 2], bounds: [-1200, 800, -300, 1700] };

// Žádná vazba nesplňuje současně podmínku jedné dlaždice a přednost vlastního modelu.
export const candidates = [];

// Jen pro reprodukci přesahu, nikoli do registru.
export const probe = { id: 1270978284, iprId: 94591 };

export const rejected = [
  { ...probe, exclude: 'Střecha altánu se dělí mezi -2/1 a -2/2.' },
  { id: 7649964, iprId: 96392, exclude: 'Západní terasa Mánesa, jen část společného objektu.' },
  { id: 489860990, iprId: 96392, exclude: 'Vnitřní obrys Mánesa, nikoli celá střecha.' },
  { id: 489860997, iprId: 96392, exclude: 'Hlavní část Mánesa: IoU 0,634 a odstup 9,47 m.' },
  { id: 489861000, iprId: 96392, exclude: 'Jižní pás Mánesa, jen okrajový překryv.' },
  { id: 574421394, iprId: 97037, exclude: 'Horní část Šítkovské věže má vlastní model.' },
  { id: 574697893, iprId: 97037, exclude: 'Jádro Šítkovské věže má vlastní model.' },
];

// Mimo kontrolní blok, strojová evidence bez kladného překryvu na obou listech.
export const unmatched = [
  { id: 256258066, exclude: 'Plovoucí dům bez protějšku IPR.' },
  { id: 256258067, exclude: 'Plovoucí dům bez protějšku IPR.' },
];
