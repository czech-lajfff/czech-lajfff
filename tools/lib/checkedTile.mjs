import { encodeTile, FURN_KINDS } from '../../src/data/worldCodec.mjs';

// DataView zužuje čísla potichu. Kontrola je jen ve stavbě, ne ve čtečce hry.
export function checkedTile(tile) {
  const check = (field, n, lo, hi) => {
    if (!Number.isInteger(n) || n < lo || n > hi)
      throw new Error(`${field}: ${n} mimo celočíselný rozsah ${lo}…${hi}`);
  };
  try {
    check('tx', tile.tx, -32768, 32767);
    check('tz', tile.tz, -32768, 32767);
    let coords = 0;
    for (const field of ['buildings', 'areas', 'rails', 'roads']) {
      for (const rec of tile[field]) {
        const rings = [rec.p, ...(rec.holes ?? [])];
        check(`${field} #${rec.id}: počet prstenců`, rings.length, 1, 255);
        for (const ring of rings) {
          // writeLine převádí délku na i32 před posunem o bit.
          check(`${field} #${rec.id}: počet bodů`, ring.length / 2, 0, 0x3fffffff);
          coords += ring.length;
        }
      }
    }
    check('počet souřadnic', coords, 0, 0xffffffff);
    for (const [field, stride] of [['trees', 2], ['hedges', 6], ['furn', 4], ['cars', 3]])
      check(`${field}: počet záznamů`, (tile[field]?.length ?? 0) / stride, 0, field === 'trees' ? 0x3fffffff : 0xffffffff);
    for (let i = 2; i < (tile.furn?.length ?? 0); i += 4)
      check('index druhu mobiliáře', tile.furn[i], 0, FURN_KINDS.length - 1);
    for (let i = 5; i < (tile.hedges?.length ?? 0); i += 6)
      check('index druhu plotu', tile.hedges[i], 0, 255);
    if (tile.treeInfo) {
      check('délka popisu stromů', tile.treeInfo.length, tile.trees.length, tile.trees.length);
      for (let i = 0; i < tile.treeInfo.length; i += 2) check('index druhu stromu', tile.treeInfo[i], 0, 255);
    }
    // encodeTile samo hlídá indexy řetězců (0xffff = žádný).
    return encodeTile(tile);
  } catch (e) {
    throw new Error(`Dlaždice [${tile.tx}, ${tile.tz}]: ${e.message}`, { cause: e });
  }
}
