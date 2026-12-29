// Clam-Gallasův palác: rozměry a okna. Sdílí je model (clamGallas.ts) a síť budov (buildingGeometry.ts),
// která kreslí skla stejnou tabulí jako Wiehlův dům, takže v noci svítí bez dalšího draw callu.
// Rám: x podél Husovy od Mariánského náměstí ke Karlově, +z do ulice, líc křídel v z = `FRONT`.
import type { Color } from 'three';
import type { PortalMesh } from './portalParts';

export const CLAM_GALLAS = 2318358;
/** výška chodníku v Husově (DMR), na té stojí model i tabule */
export const CLAM_DATUM = 3.95;
export const CLAM_FRAME = { c: [-250.5, 124.75] as [number, number], a: 1.0646 };
/** šířka krajního rizalitu */
export const PAVILION_W = 7.6;
/** líc křídel a rizalitů; obrys OSM se od přímky odchyluje nejvýš o 0,6 m */
export const FRONT = 0.75, RISALIT = 1.5, DEPTH = 12;
export const HALF = 26, PAVILION = 18.4, CENTRE = 6.8, EAVES = 17.8, ATTIC = 21.2, APEX = 23.6;
export const PORTALS = [-22.2, 22.2];
const WINGS = [-16.2, -12.4, -8.6, 8.6, 12.4, 16.2], MIDDLE = [-4.1, 0, 4.1];

/** leží bod obrysu domu pod uličním křídlem modelu? */
export function clamCovers(x: number, z: number): boolean {
  const c = Math.cos(CLAM_FRAME.a), s = Math.sin(CLAM_FRAME.a), dx = x - CLAM_FRAME.c[0], dz = z - CLAM_FRAME.c[1];
  return Math.abs(dx * c + dz * s) < HALF + 1 && -dx * s + dz * c > -DEPTH;
}

/** okno: `u` podél stěny, `face` líc stěny; `side` = severní bok rizalitu k Mariánskému náměstí (u = z) */
export type ClamWindow = { u: number; y0: number; y1: number; w: number; face: number; side?: true };
const ROWS: [number, number][] = [[2, 4.6], [6.7, 9.7], [11.4, 15.3]], TOP: [number, number] = [ATTIC - 2.5, ATTIC - 1.2];
export const CLAM_WINDOWS: ClamWindow[] = [
  ...WINGS.flatMap((u) => ROWS.map(([y0, y1]) => ({ u, y0, y1, w: 1.7, face: FRONT }))),
  ...MIDDLE.flatMap((u) => [...ROWS, TOP].map(([y0, y1]) => ({ u, y0, y1, w: 1.7, face: RISALIT }))),
  ...PORTALS.flatMap((u) => ([[7, 10.2], [11.4, 15.8], TOP] as const).map(([y0, y1]) => ({ u, y0, y1, w: 2.6, face: RISALIT }))),
  { u: -2.2, y0: 6.7, y1: 9.4, w: 1.7, face: -HALF, side: true },
];

/** bod okna před lícem o `out`: [x, z] v rámu paláce */
export const clamPoint = (w: ClamWindow, du: number, out: number): [number, number] => (w.side ? [w.face - out, w.u + du] : [w.u + du, w.face + out]);

/** skla do sítě dlaždice (světové souřadnice); `code` = MODEL_PANE shaderu domů */
export function clamGallasPanes(gb: PortalMesh, glass: Color, code: number, tile?: [number, number]): void {
  const c = Math.cos(CLAM_FRAME.a), s = Math.sin(CLAM_FRAME.a), [cx, cz] = CLAM_FRAME.c;
  gb.setColor(glass);
  CLAM_WINDOWS.forEach((w, column) => {
    const [nx, nz] = w.side ? [-c, -s] : [-s, c], row = 2 + Math.round(w.y0 / 4);
    const v = (du: number, y: number): number => {
      const [x, z] = clamPoint(w, du, 0.15);
      const px = cx + x*c - z*s, pz = cz + x*s + z*c;
      // Po výměně dlaždice přebírá osvětlení běžná noční mřížka vzdálených domů.
      return tile ? gb.vert(px, CLAM_DATUM+y, pz, nx, 0, nz, tile[0], tile[1], 0)
        : gb.vert(px, CLAM_DATUM+y, pz, nx, 0, nz, column, -row, code, 10);
    };
    const l = v(-w.w / 2, w.y0), r = v(w.w / 2, w.y0), tr = v(w.w / 2, w.y1), tl = v(-w.w / 2, w.y1);
    gb.tri(l, r, tr); gb.tri(l, tr, tl);
  });
}
