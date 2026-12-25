// Ověřený výběr P1B-01 podle inventury varianty B ze 17. 12. 2026.
export const P1B01_TILES = Object.freeze([[-5, 0], [1, 2]].map(tile => Object.freeze(tile)));
export const P1B01_SHEETS = Object.freeze({
  '-5/0': Object.freeze(['57-1', '58-1']),
  '1/2': Object.freeze(['56-1', '56-2', '57-1', '57-2']),
});
export const P1B01_PREFIX = Object.freeze({ '-5/0': 32, '1/2': 17 });
export const P1B01_ROOFS = Object.freeze([
  { tile: [-5, 0], slot: 23000, id: 34686460, iprId: 77191, lod0: 24, lod1: 26, benefitPerCost: 10826.469192496286 },
  { tile: [-5, 0], slot: 23001, id: 34686713, iprId: 79287, lod0: 25, lod1: 19, benefitPerCost: 7930.703906267881 },
  { tile: [-5, 0], slot: 23002, id: 159388515, iprId: 79128, lod0: 34, lod1: 35, benefitPerCost: 6930.2617710615905 },
  { tile: [-5, 0], slot: 23003, id: 34686724, iprId: 78589, lod0: 75, lod1: 70, benefitPerCost: 6515.327799469233 },
  { tile: [-5, 0], slot: 23004, id: 34686722, iprId: 78408, lod0: 34, lod1: 35, benefitPerCost: 5813.135916526828 },
  { tile: [-5, 0], slot: 23005, id: 34686720, iprId: 78247, lod0: 25, lod1: 21, benefitPerCost: 5394.799487292767 },
  { tile: [-5, 0], slot: 23006, id: 34686212, iprId: 76401, lod0: 14, lod1: 9, benefitPerCost: 3323.5895215272903 },
  { tile: [-5, 0], slot: 23007, id: 34686712, iprId: 76074, lod0: 6, lod1: 5, benefitPerCost: 2972.1432470679283 },
  { tile: [-5, 0], slot: 23008, id: 34686207, iprId: 76785, lod0: 27, lod1: 22, benefitPerCost: 2865.1536390599276 },
  { tile: [-5, 0], slot: 23009, id: 159388518, iprId: 82445, lod0: 29, lod1: 23, benefitPerCost: 2146.9396339922114 },
  { tile: [1, 2], slot: 23010, id: 585682862, iprId: 98578, lod0: 82, lod1: 59, benefitPerCost: 7996.2141381167785 },
].map(row => Object.freeze({ ...row, tile: Object.freeze(row.tile) })));
export const P1B01_TILE_DELTAS = Object.freeze({
  '-5/0': Object.freeze({ prefixLod0: 1466, prefixLod1: 1586, addedLod0: 293, addedLod1: 265,
    totalLod0: 1759, totalLod1: 1851 }),
  '1/2': Object.freeze({ prefixLod0: 992, prefixLod1: 992, addedLod0: 82, addedLod1: 59,
    totalLod0: 1074, totalLod1: 1051 }),
});
export const p1b01TileKey = tile => `${tile[0]}/${tile[1]}`;
