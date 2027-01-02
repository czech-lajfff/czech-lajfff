// Výška zastávky u mostu: stojí na ploše, po které tam jede její linka, ne na nejvyšší desce nad ní.
import { arrivalHeight } from './arrivalHeight';

/**
 * Hladina, po které linka přijede k zastávce (`s` na `track`). `undefined` = u zastávky ani u koleje
 * není žádná deska a platí obvyklá výška země.
 */
export function stopLevel(track: Parameters<typeof arrivalHeight>[0], s: number, x: number, z: number,
  deckAt: (x: number, z: number) => number | null, floorAt: (x: number, z: number, near: number) => number,
  tunnel?: (s: number) => boolean): number | undefined {
  const [tx, tz] = track.sample(s);
  if (deckAt(tx, tz) === null && deckAt(x, z) === null) return undefined;
  return arrivalHeight(track, s, deckAt, floorAt, tunnel);
}
