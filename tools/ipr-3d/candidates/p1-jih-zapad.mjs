// Vojtěšská, Praha 1. Podklad k revizi, nikoli registr. Měření: docs/IPR-p1-jih-zapad.md.
// List 57-1: datový podklad © IPR Praha (CC BY 4.0).
// Vazba: © přispěvatelé OpenStreetMap (ODbL 1.0).
export const batch = { tile: [-1, 2], bounds: [-550, 956, -405, 1085] };

// Jen pro společnou revizi s čp. 240 a 242, nikoli k samostatnému vydání:
// se současnými sousedy se obrací výškové pořadí. Slot doplní integrátor.
export const candidates = [
  { id: 28787688, iprId: 95100 }, // Vojtěšská 241/9
];

// Zbytek ručně kontrolovaného bloku. U Hlaholu jde jen o nejlepší dílčí překryv.
export const excluded = [
  { id: 28787685, iprId: 94623, exclude: 'Po ořezu zasahuje ještě do −1/1 a −2/1.' },
  { id: 28787686, iprId: 94720, exclude: 'Po ořezu zasahuje ještě do −1/1.' },
  { id: 28787687, iprId: 95093, exclude: 'Otevřený řez se sousedem 95420 v obou LOD.' },
  { id: 28787689, iprId: 95420, exclude: 'Otevřený řez se sousedem 95093 v obou LOD.' },
  { id: 28787690, iprId: 95427, exclude: 'Rozpor výšek DMP a nepřesné styky s oběma sousedy.' },
  { id: 28787691, iprId: 95710, exclude: 'Hlahol: dvě části s IoU jen 0,385 a 0,372.' },
];
