// Rozsah inventury doplnění P1 podle varianty B. Dlaždice jsou průnikem oficiální hranice
// MČ 500054 s herní mřížkou; uložený seznam umožňuje unit test bez externího GeoJSON.
export const P1_TILE_SCOPE = Object.freeze([
  [-5, -2], [-4, -2], [-3, -2], [-2, -2], [-1, -2], [0, -2], [1, -2], [2, -2],
  [-5, -1], [-4, -1], [-3, -1], [-2, -1], [-1, -1], [0, -1], [1, -1], [2, -1],
  [-6, 0], [-5, 0], [-4, 0], [-3, 0], [-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0],
  [-5, 1], [-4, 1], [-3, 1], [-2, 1], [-1, 1], [0, 1], [1, 1],
  [-2, 2], [-1, 2], [0, 2], [1, 2],
].map(tile => Object.freeze(tile)));

export const P1B_SLOT_FREE_RANGE = Object.freeze([22120, 59999]);
export const P1B_SLOT_BLOCK_SIZE = 256;
export const P1B_FIRST_SLOT = 23000;
export const P1B_LIMITS = Object.freeze({ objectsPerTile: 128, fragmentsPerTile: 8,
  binGzipBytes: 16 * 1024, sectionGzipBytes: 48 * 1024, lod0: 2000, lod1: 2000, lod1Margin: 64 });
