// Kdy překreslit podrobnou texturu země kolem hráče (Game.updateDetail).

/** z větší výšky kamery stačí přehledová textura, podrobná se už neposouvá za hráčem */
export const DETAIL_MAX_HEIGHT = 220;
/** nejkratší doba mezi dvěma malováními kvůli nově načteným dlaždicím (ms) */
const REPAINT_AFTER = 1500;

/** delší posun mezi dvěma snímky je přesun, ne let (m) */
const JUMP = 200;

/**
 * Dluží se u hráče první malování? Vznikne u země, když se hráč vzdálí od středu textury, a po přesunu kamkoli. Splatí
 * se dalším malováním. Za letu ve výšce nevzniká, takže se tam textura za hráčem dál neposouvá.
 */
export function detailOwed({ owed, far, height, moved }: { owed: boolean; far: boolean; height: number; moved: number }): boolean {
  return owed || (far && (height <= DETAIL_MAX_HEIGHT || moved > JUMP));
}

/**
 * `far`: hráč se vzdálil od středu textury. `owed`: detailOwed. `dirty`: od posledního malování se v ní načetla dlaždice.
 * `loaded`: jsou načtené všechny dlaždice, které by nová textura pokryla? Volá se jen, když na odpovědi záleží.
 */
export function detailDue({ height, far, owed, dirty, sinceLast, loaded }: { height: number; far: boolean; owed: boolean; dirty: boolean; sinceLast: number; loaded: () => boolean }): boolean {
  const fresh = dirty && sinceLast > REPAINT_AFTER;
  // Po dlouhém přesunu se textura maluje dřív, než dorazí dlaždice, nebo ji zdrží nahrávání té předchozí. Po rychlém
  // vzletu by dole zůstala díra bez ulic a zeleně, případně jen hrubý přehled. Z výšky se proto namaluje jednou a až
  // z úplných podkladů. Za stálého letu neplatí `owed` ani `dirty`.
  if (height > DETAIL_MAX_HEIGHT) return (owed || fresh) && loaded();
  return far || fresh;
}
