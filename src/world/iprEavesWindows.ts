/** Noční mřížka LOD1 je ukotvená ve světě. Souřadnice v metrech, bez posunu podle domu. */
export const LOD_ROW_HEIGHT = 3.4;
export const LOD_PANE_HALF = 0.29;
export const LOD_ROW_OFFSET = 128;
/** Samostatná noční mřížka paláce pod kódy Hradu (240+), mimo řady terénu Prahy. */
export const LOD_PALACE = 239;
/** Spojený pás fasády s výplní v přehledu nese v extra.z kótu okapu
 * posunutou o tuto hodnotu (vždy > 1). Na GPU ji LOD1 přenáší ve svislé
 * složce normály svislé stěny, vertex shader ji před osvětlením vrátí na 0.
 * Ve Float32 je krok kolem 122 m 7,6 µm. */
export const LOD_EAVE_BIAS = 64;

/** Kód jen pro zbytek okna do desetiny výšky skla pod vodorovným okapem.
 * Celá předchozí řada se musí vejít nad patu. Nula v extra.w ponechá
 * běžnou fasádu. V barvě jsou hodnoty 0 a 255 vyhrazeny pro zákaz a povolení. */
export function clippedIprRow(base: number, eave: number): number {
  const y = Math.fround(eave);
  const row = Math.floor(y / LOD_ROW_HEIGHT);
  const code = row + LOD_ROW_OFFSET;
  if (!(code > 0 && code < 255)) return 0;
  const bottom = (row + 0.5 - LOD_PANE_HALF) * LOD_ROW_HEIGHT;
  const fragment = y - bottom;
  return bottom - LOD_ROW_HEIGHT >= base && fragment > 0 && fragment <= 0.1 * 2 * LOD_PANE_HALF * LOD_ROW_HEIGHT
    ? code : 0;
}
