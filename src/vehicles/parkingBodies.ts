/** Průnik dvou obdélníků karoserií po čtyřech osách (SAT). fw/side jsou souřadnice druhé karoserie
 * v osách první, delta je rozdíl natočení, l/w poloviční délka/šířka. */
export function parkingBodiesOverlap(fw: number, side: number, delta: number, al: number, aw: number, bl: number, bw: number): boolean {
  const c = Math.cos(delta), s = Math.sin(delta), ac = Math.abs(c), as = Math.abs(s);
  // Pět centimetrů rezervy kolem styku v dané projekci, včetně kvantování polohy.
  const pad = 0.05;
  return Math.abs(fw) < al + bl * ac + bw * as + pad
    && Math.abs(side) < aw + bl * as + bw * ac + pad
    && Math.abs(fw * c + side * s) < bl + al * ac + aw * as + pad
    && Math.abs(side * c - fw * s) < bw + al * as + aw * ac + pad;
}
