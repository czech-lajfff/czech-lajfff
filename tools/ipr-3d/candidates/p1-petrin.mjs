// Petřín, Malá Strana. Offline podklad k revizi, nikoli registr schválených střech.
// List 57-1, datový podklad © IPR Praha (CC BY 4.0); vazby © přispěvatelé
// OpenStreetMap (ODbL 1.0). Kontroly a výluky: docs/IPR-p1-petrin.md.
export const batch = { tile: [-4, 0], bounds: [-2100, -100, -1400, 600] };

// Žádná dvojice dosud neprošla všemi kontrolami. Prázdnou dávku neregistrovat.
export const candidates = [];

// Čp. 393, jižní objekt s valbou. Po #603 oba líce ověřeny, zbývá nové A/B.
export const probe = { id: 27580898, iprId: 82892 };

// Pro kontrolu přes matchBuildings, nikoli do schválených vazeb.
export const excluded = [
  { ...probe, exclude: 'Po opravě líce v #603 zbývá ověřit obraz a rozpočet v obou prohlížečích.' },
  { id: 278037144, iprId: 82647, exclude: 'I nejvyšší bod je pod minimální kótou okapu.' },
  { id: 25920526, iprId: 82982, exclude: 'Bludiště: mezera na východní straně zvýšené části.' },
  { id: 30170355, iprId: 82586, exclude: 'Nelze potvrdit pokrytí celého půdorysu.' },
  { id: 699273694, iprId: 82441, exclude: 'Čp. 326: změna střechy po zaměření IPR.' },
  { id: 27337091, iprId: 82876, exclude: 'Patní obrys rozhledny, nízký překryv.' },
  { id: 453258654, iprId: 82876, exclude: 'Vlastní model rozhledny.' },
  { id: 456174848, iprId: 82876, exclude: 'Vlastní model rozhledny, dvojí nárok.' },
  { id: 467431208, iprId: 82876, exclude: 'Vlastní model rozhledny.' },
  { id: 467431211, iprId: 82876, exclude: 'Vlastní model rozhledny, dvojí nárok.' },
];
