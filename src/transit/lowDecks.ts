/** krok po trati (m), nejdelší podjezd a nejvyšší deska nad terénem, na kterou by vůz ještě mohl vyskočit (m) */
const STEP = 1, LONGEST = 45, HIGHEST = 4.5;
/** o kolik úsek přesahuje desku, kde vedle žádná jiná není: vůz stojí na koleji stranou od trasy a hrana desky bývá šikmá (m) */
const MARGIN = 6;

/**
 * Úseky tramvajové trati (s od–do), kde kolej desku jen podjíždí: deska je nízká a krátká a kolej tu není mostní.
 * Hra takovou desku silnice klade i jen metr nad koleje; vůz na ni nesmí vyskočit, patří na výšku kolejí.
 * Na mostě (kolej z `bridgeRails`) vůz na desce zůstává.
 */
export function lowDecks(
  track: { length: number; sample(s: number): [number, number, number] },
  deckAt: (x: number, z: number) => number | null, heightAt: (x: number, z: number) => number,
  onBridge: (x: number, z: number) => boolean,
): [number, number][] {
  const out: [number, number][] = [];
  let from = -1, last = 0, keep = false;
  const close = () => {
    const free = (s: number) => { const [x, z] = track.sample(s); return deckAt(x, z) === null; };
    if (from >= 0 && !keep && last - from <= LONGEST) {
      let a = from, b = last;
      while (a > 0 && from - a < MARGIN && free(a - STEP)) a -= STEP;
      while (b < track.length && b - last < MARGIN && free(b + STEP)) b += STEP;
      out.push([a, b]);
    }
    from = -1; keep = false;
  };
  for (let s = 0; s <= track.length; s += STEP) {
    const [x, z] = track.sample(s), deck = deckAt(x, z);
    if (deck === null) { close(); continue; }
    if (from < 0) from = s;
    last = s;
    keep ||= deck - heightAt(x, z) > HIGHEST || onBridge(x, z);
  }
  close();
  return out;
}
