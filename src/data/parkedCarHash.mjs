// Sdílí generátor stání a vykreslení: souřadnice v desetinách metru → výběr karoserie a barvy.
export function parkedCarHash(a, b) {
  let x = (Math.imul(a | 0, 0x2c1b3c6d) ^ Math.imul(b | 0, 0x297a2d39)) | 0;
  x = Math.imul((x >>> 16) ^ x, 0x45d9f3b); x = Math.imul((x >>> 16) ^ x, 0x45d9f3b);
  return (((x >>> 16) ^ x) >>> 0) / 4294967296;
}
