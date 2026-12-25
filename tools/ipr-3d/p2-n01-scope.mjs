// N01 · Praha 2 · jedna dlaždice světa x = 1, z = 3 (soubor t_1_3.bin).
// Oddíl p2-01. Členství OSM určuje střed obálky půdorysu uvnitř MČ 500089.
export const P2_N01_TILES = Object.freeze([[1, 3]]);

export function isP2N01Tile(tx, tz) {
  return Number.isSafeInteger(tx) && Number.isSafeInteger(tz) &&
    P2_N01_TILES.some(([x, z]) => x === tx && z === tz);
}
